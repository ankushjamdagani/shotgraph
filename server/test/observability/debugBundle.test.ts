import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { context } from '@opentelemetry/api';
import {
  DEBUG_BUNDLE_NOTE,
  LINEAGE_KEEP_KEYS,
  buildDebugBundle,
  type DebugBundle,
} from '../../src/observability/debugBundle.js';
import { buildLineageSnapshot, saveLineageSnapshot, type LineageRef } from '../../src/observability/lineageSnapshot.js';
import { stampTrace } from '../../src/observability/lineage.js';
import { treatmentFieldsSchema } from '../../src/domain/treatment.js';
import { initTracing } from '../../src/observability/otel.js';
import { recordRating } from '../../src/observability/ratings.js';
import { ATTR, recordEvent, recordInput, recordOutput, recordPrompt, withScope, withSpan } from '../../src/observability/trace.js';
import { ProjectService, type FilmProject } from '../../src/services/projectService.js';

let tracing: ReturnType<typeof initTracing>;
const tempDirs: string[] = [];

beforeAll(() => {
  tracing = initTracing({ env: { STUDIO_TRACE_LOCAL: 'on' } as NodeJS.ProcessEnv });
});

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

afterAll(async () => {
  await tracing.shutdown();
});

const traceMissing = (bundle: DebugBundle) => bundle.missing.filter((entry) => 'traceId' in entry);
const bytesOf = (bundle: DebugBundle) => Buffer.byteLength(JSON.stringify(bundle), 'utf8');
const SHA = /^sha256:[0-9a-f]{64}$/;

async function makeProject(name = 'Bundle Test') {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'debug-bundle-'));
  tempDirs.push(root);
  const project = await ProjectService.initProject(root, name, { initGit: false, basePresetId: 'naturalist_doc' });
  return { root, project };
}

describe('buildDebugBundle', () => {
  it('gathers chain traces with inlined blobs, ignores shared store, lists missing traces, redacts secrets, and honors hashes mode', async () => {
    const { root, project } = await makeProject('Noir Short');
    const sharedDir = await fs.mkdtemp(path.join(os.tmpdir(), 'shared-bundle-'));
    tempDirs.push(sharedDir);
    const prevGlobal = process.env.STUDIO_GLOBAL_RUNS_DIR;
    process.env.STUDIO_GLOBAL_RUNS_DIR = sharedDir;

    try {
      let ideaTrace = '';
      let storyOldTrace = '';
      let storyTrace = '';
      let sbTrace = '';
      let frameTrace = '';
      let sharedTrace = '';

      const largePrompt = 'A'.repeat(40 * 1024) + ' sk-secret-value-1234567890abcd end';

      await context.with(withScope({ projectId: project.id, projectRoot: root, action: 'skill.skill-idea-sharpen' }), () =>
        withSpan('request idea', 'request', { [ATTR.nodeId]: 'node_idea_01' }, (s) => {
          ideaTrace = s.spanContext().traceId;
          recordInput({ pitch: 'Rainy alley sk-secret-value-1234567890abcd' }, s);
        }),
      );
      await context.with(withScope({ projectId: project.id, projectRoot: root, action: 'skill.skill-story-arc' }), () =>
        withSpan('request story old', 'request', { [ATTR.nodeId]: 'node_story_01' }, (s) => {
          storyOldTrace = s.spanContext().traceId;
        }),
      );
      await context.with(withScope({ projectId: project.id, projectRoot: root, action: 'skill.skill-story-arc' }), () =>
        withSpan('request story', 'request', { [ATTR.nodeId]: 'node_story_01' }, (s) => {
          storyTrace = s.spanContext().traceId;
          recordOutput({ synopsis: 'STORY_SECRET_PAYLOAD_TEXT' }, s);
        }),
      );
      const sb = Object.values(project.nodes).find((n) => n.stage === 'scene')!;
      await context.with(withScope({ projectId: project.id, projectRoot: root, action: 'skill.shotListPlanner' }), () =>
        withSpan('request sb', 'request', { [ATTR.nodeId]: sb.id }, (s) => {
          sbTrace = s.spanContext().traceId;
        }),
      );
      await context.with(withScope({ projectId: project.id, projectRoot: root, action: 'storyboard.frame.generate' }), () =>
        withSpan('request frame', 'request', { [ATTR.nodeId]: sb.id, [ATTR.planId]: 'panel_1' }, (s) => {
          frameTrace = s.spanContext().traceId;
          recordPrompt({ prompt: largePrompt }, s);
          recordEvent('frame.debug', { [ATTR.rawResponse]: 'RAW_MODEL_EVENT_PAYLOAD' }, s);
        }),
      );
      // Shared store trace (no projectRoot): must NEVER be included in project bundle.
      await context.with(withScope({ action: 'skill.skill-idea-sharpen' }), () =>
        withSpan('shared draft', 'request', {}, (s) => {
          sharedTrace = s.spanContext().traceId;
        }),
      );
      await tracing.flush();

      const expiredTrace = 'f'.repeat(32);
      stampTrace(project.nodes.node_idea_01, ideaTrace, { action: 'skill.skill-idea-sharpen' });
      stampTrace(project.nodes.node_story_01, sharedTrace, { action: 'skill.skill-story-arc' });
      stampTrace(project.nodes.node_story_01, storyOldTrace, { action: 'skill.skill-story-arc' });
      stampTrace(project.nodes.node_story_01, storyTrace, { action: 'skill.skill-story-arc' });
      stampTrace(sb, expiredTrace, { action: 'skill.shotListPlanner' });
      stampTrace(sb, sbTrace, { action: 'skill.shotListPlanner' });
      sb.shotList = [{
        id: 'panel_1',
        action: 'Neon puddle',
        notes: '',
        frame: { id: 'frame_1', mediaUrl: 'assets/f1.png', source: 'generated', traceId: frameTrace, prompt: 'FRAME_PROMPT_PAYLOAD', createdAt: new Date().toISOString() },
      }];

      await recordRating(project, {
        output: { kind: 'frame', id: 'frame_1', traceId: frameTrace },
        value: 'down',
        note: 'FRAME_NOTE_PAYLOAD sk-secret-value-1234567890abcd',
      });

      const { bundle, filename } = await buildDebugBundle(project, 'frame:frame_1', { env: {} });
      expect(filename).toBe('debug-bundle-frame-frame_1.json');
      expect(bundle.note).toBe(DEBUG_BUNDLE_NOTE);
      expect(bundle.project).toEqual({ id: project.id, name: 'Noir Short' });
      expect(bundle.output).toEqual({ kind: 'frame', id: 'frame_1', traceId: frameTrace });
      expect(Object.keys(bundle.traces).sort()).toEqual([frameTrace, ideaTrace, sbTrace, storyOldTrace, storyTrace].sort());
      expect(bundle.missing).toHaveLength(3);
      expect(bundle.missing).toEqual(expect.arrayContaining([
        { traceId: sharedTrace, reason: 'missing' },
        { traceId: expiredTrace, reason: 'missing' },
        { kind: 'lineageAtGeneration', reason: 'not_recorded' },
      ]));
      expect(bundle.lineageAtGeneration).toBeNull();
      // Blob inlined and secrets scrubbed
      const frameSpan = bundle.traces[frameTrace].tree[0];
      expect(String(frameSpan.attributes[ATTR.prompt])).toHaveLength(largePrompt.length - 'sk-secret-value-1234567890abcd'.length + '[REDACTED]'.length);
      expect(JSON.stringify(bundle)).not.toContain('sk-secret-value-1234567890abcd');
      expect(bundle.ratings['frame:frame_1']?.note).toBe('FRAME_NOTE_PAYLOAD [REDACTED]');

      // Hashes mode replaces payload attributes on spans/events and rating note with hashes
      const { bundle: hashedBundle } = await buildDebugBundle(project, 'frame:frame_1', {
        env: { STUDIO_TRACE_PAYLOADS: 'hashes' } as NodeJS.ProcessEnv,
      });
      const hashedJson = JSON.stringify(hashedBundle);
      expect(hashedJson).not.toContain('STORY_SECRET_PAYLOAD_TEXT');
      expect(hashedJson).not.toContain('RAW_MODEL_EVENT_PAYLOAD');
      expect(hashedJson).not.toContain('FRAME_NOTE_PAYLOAD');
      expect(hashedJson).not.toContain('FRAME_PROMPT_PAYLOAD');
      expect(JSON.stringify(bundle)).toContain('FRAME_PROMPT_PAYLOAD');
      expect(String(hashedBundle.traces[frameTrace].tree[0].attributes[ATTR.prompt])).toMatch(/^sha256:[0-9a-f]{64}$/);
      expect(String(hashedBundle.traces[frameTrace].tree[0].events[0].attributes[ATTR.rawResponse])).toMatch(/^sha256:[0-9a-f]{64}$/);
      expect(hashedBundle.ratings['frame:frame_1']?.note).toMatch(/^sha256:[0-9a-f]{64}$/);
      // Lineage summaries: frame prompt and error messages are payload too.
      const hashedPanel = hashedBundle.lineage?.steps.find(step => step.panel)?.panel;
      if (hashedPanel?.prompt) expect(hashedPanel.prompt).toMatch(/^sha256:[0-9a-f]{64}$/);
      for (const step of hashedBundle.lineage?.steps ?? []) {
        for (const error of [...(step.trace?.errors ?? []), ...(step.panel?.frameTrace?.errors ?? [])]) {
          if (error.message) expect(error.message).toMatch(/^sha256:[0-9a-f]{64}$/);
        }
      }
      for (const field of hashedBundle.lineage?.direction.fields ?? []) {
        if (field.value !== undefined && field.value !== null) expect(String(field.value)).toMatch(/^sha256:[0-9a-f]{64}$/);
      }
    } finally {
      if (prevGlobal === undefined) delete process.env.STUDIO_GLOBAL_RUNS_DIR;
      else process.env.STUDIO_GLOBAL_RUNS_DIR = prevGlobal;
    }
  });

  it('scrubs absolute paths from traces in hashes mode: summary file, project root attribute, error text', async () => {
    const { root, project } = await makeProject('Path Scrub');
    let traceId = '';
    await context.with(withScope({ projectId: project.id, projectRoot: root, action: 'skill.skill-idea-sharpen' }), () =>
      withSpan('request idea', 'request', { [ATTR.nodeId]: 'node_idea_01', 'studio.output.file': path.join(root, 'assets', 'out.png') }, (s) => {
        traceId = s.spanContext().traceId;
        throw new Error(`could not read ${path.join(root, 'secret.txt')}`);
      }).catch(() => undefined),
    );
    await tracing.flush();
    stampTrace(project.nodes.node_idea_01, traceId, { action: 'skill.skill-idea-sharpen' });

    const { bundle: full } = await buildDebugBundle(project, 'node:node_idea_01', { env: {} });
    expect(full.traces[traceId].summary.file).toContain(root);
    expect(full.traces[traceId].tree[0].attributes[ATTR.projectRoot]).toBe(root);

    const { bundle: hashed } = await buildDebugBundle(project, 'node:node_idea_01', { env: { STUDIO_TRACE_PAYLOADS: 'hashes' } as NodeJS.ProcessEnv });
    const trace = hashed.traces[traceId];
    expect(trace.summary.file).toBe('[PATH]');
    expect(trace.tree[0].attributes[ATTR.projectRoot]).toBe('[PATH]');
    expect(trace.tree[0].attributes['studio.output.file']).toBe('[PATH]');
    expect(trace.summary.errors.length).toBeGreaterThan(0);
    for (const error of trace.summary.errors) expect(error.message).toMatch(SHA);
    const json = JSON.stringify(hashed.traces);
    expect(json).not.toContain(root);
    expect(json).not.toContain(os.homedir());
  });

  it('rejects cross-project or unknown outputs and invalid output formats', async () => {
    const { project: projA } = await makeProject('Proj A');
    const { project: projB } = await makeProject('Proj B');
    projB.nodes.node_b_only = { ...projB.nodes.node_idea_01, id: 'node_b_only' };

    await expect(buildDebugBundle(projA, 'node:node_b_only')).rejects.toMatchObject({ statusCode: 404 });
    await expect(buildDebugBundle(projA, 'frame:missing_frame')).rejects.toMatchObject({ statusCode: 404 });
    await expect(buildDebugBundle(projA, 'badformat')).rejects.toMatchObject({ statusCode: 400 });
    await expect(buildDebugBundle(projA, 'bogus:id')).rejects.toMatchObject({ statusCode: 400 });
  });

  it('caps included trace count and total byte size, listing dropped traces with reason limit', async () => {
    const { root, project } = await makeProject('Limit Test');
    const traces: string[] = [];
    for (let i = 0; i < 4; i += 1) {
      let tid = '';
      await context.with(withScope({ projectId: project.id, projectRoot: root, action: 'skill.skill-idea-sharpen' }), () =>
        withSpan(`run ${i}`, 'request', { [ATTR.nodeId]: 'node_idea_01' }, (s) => {
          tid = s.spanContext().traceId;
          recordInput({ filler: 'x'.repeat(2500), i }, s);
        }),
      );
      traces.push(tid);
      stampTrace(project.nodes.node_idea_01, tid, { action: 'skill.skill-idea-sharpen' });
    }
    await tracing.flush();

    const countLimited = await buildDebugBundle(project, 'node:node_idea_01', { maxTraces: 2 });
    expect(Object.keys(countLimited.bundle.traces)).toHaveLength(2);
    expect(traceMissing(countLimited.bundle)).toHaveLength(2);
    expect(traceMissing(countLimited.bundle).every((m) => m.reason === 'limit')).toBe(true);

    // Byte limit sized to fit 1 full trace but reject subsequent traces
    const oneTrace = await buildDebugBundle(project, 'node:node_idea_01', { maxTraces: 1 });
    const exactOneTraceBytes = Buffer.byteLength(JSON.stringify(oneTrace.bundle), 'utf8');
    const byteLimited = await buildDebugBundle(project, 'node:node_idea_01', { maxBytes: exactOneTraceBytes + 200 });
    expect(Object.keys(byteLimited.bundle.traces)).toHaveLength(1);
    expect(traceMissing(byteLimited.bundle)).toHaveLength(3);
    expect(traceMissing(byteLimited.bundle).every((m) => m.reason === 'limit')).toBe(true);
  });

  it('omits a trace file symlinked outside the project runs root and blobs outside it', async () => {
    const { root, project } = await makeProject('Symlink Test');
    let tid = '';
    await context.with(withScope({ projectId: project.id, projectRoot: root, action: 'skill.skill-idea-sharpen' }), () =>
      withSpan('run', 'request', { [ATTR.nodeId]: 'node_idea_01' }, (s) => {
        tid = s.spanContext().traceId;
        recordInput({ pitch: 'LOCAL_TRACE_PAYLOAD' }, s);
      }),
    );
    await tracing.flush();
    stampTrace(project.nodes.node_idea_01, tid, { action: 'skill.skill-idea-sharpen' });

    const runs = path.join(root, '.studio', 'runs');
    const [day] = (await fs.readdir(runs)).filter((name) => /^\d{4}-/.test(name));
    const traceFile = path.join(runs, day!, `${tid}.jsonl`);
    const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'bundle-outside-'));
    tempDirs.push(outside);
    await fs.rename(traceFile, path.join(outside, 'moved.jsonl'));
    await fs.symlink(path.join(outside, 'moved.jsonl'), traceFile);

    const { bundle } = await buildDebugBundle(project, 'node:node_idea_01');
    expect(bundle.traces[tid]).toBeUndefined();
    expect(bundle.missing).toContainEqual({ traceId: tid, reason: 'missing' });
    expect(JSON.stringify(bundle)).not.toContain('LOCAL_TRACE_PAYLOAD');
  });

  it('never keeps a direction field by name: LINEAGE_KEEP_KEYS matches keys at any depth', () => {
    const directionKeys = Object.keys(treatmentFieldsSchema.shape);
    expect(directionKeys.length).toBeGreaterThan(0);
    expect(directionKeys.filter((key) => LINEAGE_KEEP_KEYS.has(key))).toEqual([]);
  });

  describe('lineage at generation', () => {
    async function capture(project: FilmProject, nodeId: string, planId?: string): Promise<LineageRef> {
      const snapshot = await saveLineageSnapshot(project.projectRoot, buildLineageSnapshot(project, nodeId, planId)!);
      return { snapshot, capturedAt: '2026-12-02T00:00:00.000Z' };
    }

    async function frameProject(filler = 0) {
      const { root, project } = await makeProject('Context Test');
      const sb = Object.values(project.nodes).find((n) => n.stage === 'scene')!;
      project.nodes.node_story_01.artifacts.textContent = 'STORY_CREATIVE_TEXT ' + 'y'.repeat(filler);
      project.nodes.node_treatment_01.treatment = { lookWords: 'LOOK_CREATIVE_TEXT' };
      sb.shotList = [{ id: 'panel_1', action: 'PANEL_BEAT_TEXT', notes: 'PANEL_NOTES_TEXT', shotType: 'MCU' }] as any;
      const ref = await capture(project, sb.id, 'panel_1');
      let frameTrace = '';
      await context.with(withScope({ projectId: project.id, projectRoot: root, action: 'storyboard.frame.generate' }), () =>
        withSpan('request frame', 'request', { [ATTR.nodeId]: sb.id, [ATTR.planId]: 'panel_1' }, (s) => {
          frameTrace = s.spanContext().traceId;
          recordInput({ filler: 'z'.repeat(3000) }, s);
        }),
      );
      await tracing.flush();
      sb.shotList![0]!.frame = { id: 'frame_1', mediaUrl: 'assets/f1.png', source: 'generated', traceId: frameTrace, prompt: 'FRAME_PROMPT_PAYLOAD', createdAt: new Date().toISOString(), lineage: ref };
      return { root, project, sb, ref, frameTrace };
    }

    it('includes the snapshot and hashes creative text in both lineage fields in hashes mode', async () => {
      const { project, sb, ref } = await frameProject();
      const { bundle } = await buildDebugBundle(project, 'frame:frame_1', { env: {} });
      expect(bundle.lineageAtGeneration?.ref).toEqual(ref);
      expect(bundle.lineageAtGeneration?.snapshot.panel).toMatchObject({ action: 'PANEL_BEAT_TEXT', shotType: 'MCU' });
      expect(bundle.missing.some((entry) => 'kind' in entry)).toBe(false);
      expect(JSON.stringify(bundle.lineageAtGeneration)).toContain('STORY_CREATIVE_TEXT');

      const { bundle: hashed } = await buildDebugBundle(project, 'frame:frame_1', { env: { STUDIO_TRACE_PAYLOADS: 'hashes' } as NodeJS.ProcessEnv });
      const json = JSON.stringify(hashed);
      for (const text of ['STORY_CREATIVE_TEXT', 'LOOK_CREATIVE_TEXT', 'PANEL_BEAT_TEXT', 'PANEL_NOTES_TEXT', 'FRAME_PROMPT_PAYLOAD']) expect(json).not.toContain(text);
      const atGen = hashed.lineageAtGeneration!;
      // Structure, node ids, field names and sources are kept.
      expect(atGen.ref).toEqual(ref);
      expect(atGen.snapshot.targetNodeId).toBe(sb.id);
      expect(atGen.snapshot.planId).toBe('panel_1');
      expect(atGen.snapshot.panel?.shotType).toBe('MCU');
      expect(atGen.snapshot.panel?.action).toMatch(SHA);
      const story = atGen.snapshot.chain.find((node) => node.nodeId === 'node_story_01')!;
      expect(story.stage).toBe('story');
      expect(story.inputs.textContent).toMatch(SHA);
      const treatmentNode = atGen.snapshot.directionNodes.find((node) => node.nodeId === 'node_treatment_01')!;
      expect((treatmentNode.inputs.treatment as any).lookWords).toMatch(SHA);
      const look = atGen.snapshot.direction.fields.find((field) => field.field === 'lookWords')!;
      expect(look).toMatchObject({ field: 'lookWords', nodeId: 'node_treatment_01' });
      expect(look.via).toBe(bundle.lineageAtGeneration!.snapshot.direction.fields.find((field) => field.field === 'lookWords')!.via);
      expect(String(look.value)).toMatch(SHA);
      expect(String(atGen.snapshot.direction.treatment.lookWords)).toMatch(SHA);
      // The current-graph lineage uses the same projection.
      const lookNow = hashed.lineage!.direction.fields.find((field) => field.field === 'lookWords')!;
      expect(lookNow).toMatchObject({ field: 'lookWords', nodeId: 'node_treatment_01' });
      expect(String(lookNow.value)).toMatch(SHA);
      expect(hashed.lineage!.steps.find((step) => step.panel)!.panel!.prompt).toMatch(SHA);
      expect(hashed.lineage!.steps.map((step) => step.nodeId)).toEqual(bundle.lineage!.steps.map((step) => step.nodeId));
      // Node titles are hashed; a trace summary's file path is kept as structure but scrubbed to [PATH].
      const titled = bundle.lineage!.steps.filter((step) => step.title);
      expect(titled.length).toBeGreaterThan(0);
      for (const step of hashed.lineage!.steps.filter((s) => s.title)) expect(step.title).toMatch(SHA);
      const lineageJson = JSON.stringify(hashed.lineage);
      expect(lineageJson).not.toContain(titled[0]!.title!);
      const frameTrace = hashed.lineage!.steps.find((step) => step.panel)!.panel!.frameTrace!;
      expect(frameTrace.file).toBe('[PATH]');
      expect(lineageJson).not.toContain(project.projectRoot);
    });

    it('omits a valid snapshot that does not fit the remaining budget with over_budget', async () => {
      const { project, frameTrace } = await frameProject(60_000);
      const { bundle: full } = await buildDebugBundle(project, 'frame:frame_1', { env: {} });
      expect(full.lineageAtGeneration).not.toBeNull();
      expect(full.traces[frameTrace]).toBeDefined();
      const limit = bytesOf(full) - 1;
      const { bundle } = await buildDebugBundle(project, 'frame:frame_1', { env: {}, maxBytes: limit });
      expect(bundle.lineageAtGeneration).toBeNull();
      expect(bundle.missing).toContainEqual({ kind: 'lineageAtGeneration', reason: 'over_budget' });
      expect(Object.keys(bundle.traces)).toEqual(Object.keys(full.traces));
      expect(bytesOf(bundle)).toBeLessThanOrEqual(limit);
      // Exactly at the full size it is admitted.
      const { bundle: exact } = await buildDebugBundle(project, 'frame:frame_1', { env: {}, maxBytes: bytesOf(full) });
      expect(exact.lineageAtGeneration).not.toBeNull();
    });

    it('stays within the byte limit with a snapshot and several missing traces at every limit', async () => {
      const { project, sb } = await frameProject(4_000);
      for (const fake of ['1', '2', '3', '4', '5']) stampTrace(sb, fake.repeat(32), { action: 'skill.shotListPlanner' });
      const { bundle: full } = await buildDebugBundle(project, 'frame:frame_1', { env: {} });
      expect(full.lineageAtGeneration).not.toBeNull();
      expect(traceMissing(full).length).toBeGreaterThanOrEqual(5);
      const fullBytes = bytesOf(full);
      let admittedWithMissing = false;
      for (let limit = fullBytes + 64; limit > fullBytes - 12_000; limit -= 97) {
        try {
          const { bundle } = await buildDebugBundle(project, 'frame:frame_1', { env: {}, maxBytes: limit });
          expect(bytesOf(bundle)).toBeLessThanOrEqual(limit);
          if (bundle.lineageAtGeneration && traceMissing(bundle).length >= 5) admittedWithMissing = true;
        } catch (error) {
          // Only when even the base payload and manifest cannot fit.
          expect(error).toMatchObject({ statusCode: 413 });
        }
      }
      expect(admittedWithMissing).toBe(true);
    });

    it('selects a node generation by traceId and records not_recorded or unreadable', async () => {
      const { project } = await makeProject('Node Select');
      const story = project.nodes.node_story_01;
      const oldRef = await capture(project, 'node_story_01');
      story.artifacts.textContent = 'NEWER TEXT';
      stampTrace(story, 'b'.repeat(32), { action: 'skill.skill-story-arc', lineage: oldRef });
      stampTrace(story, 'a'.repeat(32), { action: 'skill.skill-story-arc' });

      const newest = await buildDebugBundle(project, 'node:node_story_01', { env: {} });
      expect(newest.bundle.output.traceId).toBe('a'.repeat(32));
      expect(newest.bundle.lineageAtGeneration).toBeNull();
      expect(newest.bundle.missing).toContainEqual({ kind: 'lineageAtGeneration', reason: 'not_recorded' });

      const older = await buildDebugBundle(project, 'node:node_story_01', { env: {}, traceId: 'b'.repeat(32) });
      expect(older.bundle.output.traceId).toBe('b'.repeat(32));
      expect(older.bundle.lineageAtGeneration?.ref).toEqual(oldRef);

      await expect(buildDebugBundle(project, 'node:node_story_01', { traceId: 'c'.repeat(32) })).rejects.toMatchObject({ statusCode: 422 });

      await fs.rm(path.join(project.projectRoot, '.studio', 'lineage', `${oldRef.snapshot}.json`));
      const unreadable = await buildDebugBundle(project, 'node:node_story_01', { env: {}, traceId: 'b'.repeat(32) });
      expect(unreadable.bundle.lineageAtGeneration).toBeNull();
      expect(unreadable.bundle.missing).toContainEqual({ kind: 'lineageAtGeneration', reason: 'unreadable' });
    });
  });
});
