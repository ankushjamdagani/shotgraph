import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { context } from '@opentelemetry/api';
import {
  DEBUG_BUNDLE_NOTE,
  buildDebugBundle,
} from '../../src/observability/debugBundle.js';
import { stampTrace } from '../../src/observability/lineage.js';
import { initTracing } from '../../src/observability/otel.js';
import { recordRating } from '../../src/observability/ratings.js';
import { ATTR, recordEvent, recordInput, recordOutput, recordPrompt, withScope, withSpan } from '../../src/observability/trace.js';
import { ProjectService } from '../../src/services/projectService.js';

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

async function makeProject(name = 'Bundle Test') {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'debug-bundle-'));
  tempDirs.push(root);
  const project = await ProjectService.initProject(root, name, { initGit: false });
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
      const sb = Object.values(project.nodes).find((n) => n.stage === 'storyboard')!;
      await context.with(withScope({ projectId: project.id, projectRoot: root, action: 'skill.skill-storyboard-planner' }), () =>
        withSpan('request sb', 'request', { [ATTR.nodeId]: sb.id }, (s) => {
          sbTrace = s.spanContext().traceId;
        }),
      );
      await context.with(withScope({ projectId: project.id, projectRoot: root, action: 'storyboard.frame.generate' }), () =>
        withSpan('request frame', 'request', { [ATTR.nodeId]: sb.id, [ATTR.panelId]: 'panel_1' }, (s) => {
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
      stampTrace(sb, expiredTrace, { action: 'skill.skill-storyboard-planner' });
      stampTrace(sb, sbTrace, { action: 'skill.skill-storyboard-planner' });
      sb.storyboardPanels = [{
        id: 'panel_1',
        beat: 'Neon puddle',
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
      expect(bundle.missing).toHaveLength(2);
      expect(bundle.missing).toEqual(expect.arrayContaining([
        { traceId: sharedTrace, reason: 'missing' },
        { traceId: expiredTrace, reason: 'missing' },
      ]));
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
    expect(countLimited.bundle.missing).toHaveLength(2);
    expect(countLimited.bundle.missing.every((m) => m.reason === 'limit')).toBe(true);

    // Byte limit sized to fit 1 full trace but reject subsequent traces
    const oneTrace = await buildDebugBundle(project, 'node:node_idea_01', { maxTraces: 1 });
    const exactOneTraceBytes = Buffer.byteLength(JSON.stringify(oneTrace.bundle), 'utf8');
    const byteLimited = await buildDebugBundle(project, 'node:node_idea_01', { maxBytes: exactOneTraceBytes + 200 });
    expect(Object.keys(byteLimited.bundle.traces)).toHaveLength(1);
    expect(byteLimited.bundle.missing).toHaveLength(3);
    expect(byteLimited.bundle.missing.every((m) => m.reason === 'limit')).toBe(true);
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
});
