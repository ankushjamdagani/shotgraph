import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { context } from '@opentelemetry/api';
import { initTracing } from '../../src/observability/otel.js';
import { withScope, withSpan } from '../../src/observability/trace.js';
import {
  TRACE_HISTORY_LIMIT,
  appliedDraftsSchema,
  applyNodeSaveAttribution,
  resolveAppliedDraftEntries,
  stampTrace,
} from '../../src/observability/lineage.js';
import { ProjectService } from '../../src/services/projectService.js';
import { attachSkillResult } from '../../src/services/skillAttachment.js';
import { updateStoryboardPanelFrame } from '../../src/services/storyboardFrames.js';

let tracing: ReturnType<typeof initTracing>;
const tempDirs: string[] = [];

beforeAll(() => {
  tracing = initTracing({ env: { STUDIO_TRACE_LOCAL: 'on' } as NodeJS.ProcessEnv });
});
afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});
afterAll(async () => {
  await tracing.shutdown();
});

async function makeProject() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'draft-attr-'));
  tempDirs.push(root);
  const project = await ProjectService.initProject(root, 'Draft Attribution', { initGit: false, basePresetId: 'naturalist_doc' });
  return { root, project };
}

describe('explicit draft attribution & traceHistory', () => {
  it('validates 32-hex draft ids and attributes out-of-order drafts without stamping discarded ones', async () => {
    expect(() => appliedDraftsSchema.parse(['not-a-trace-id'])).toThrow();
    expect(appliedDraftsSchema.parse(['a'.repeat(32)])).toEqual(['a'.repeat(32)]);

    const { root, project } = await makeProject();
    let draft1 = '';
    let draft2 = '';
    let discardedDraft = '';

    await context.with(withScope({ projectId: project.id, projectRoot: root, action: 'skill.skill-story-arc' }), () =>
      withSpan('skill.skill-story-arc', 'request', {}, async () => {
        await withSpan('skill skill-story-arc', 'stage', { 'studio.skill.id': 'skill-story-arc' }, (s) => {
          draft1 = s.spanContext().traceId;
        });
      }),
    );
    await context.with(withScope({ projectId: project.id, projectRoot: root, action: 'skill.skill-idea-sharpen' }), () =>
      withSpan('skill.skill-idea-sharpen', 'request', {}, async () => {
        await withSpan('skill skill-idea-sharpen', 'stage', { 'studio.skill.id': 'skill-idea-sharpen' }, (s) => {
          discardedDraft = s.spanContext().traceId;
        });
      }),
    );
    await context.with(withScope({ projectId: project.id, projectRoot: root, action: 'skill.skill-story-arc' }), () =>
      withSpan('skill.skill-story-arc', 'request', {}, async () => {
        await withSpan('skill skill-story-arc', 'stage', { 'studio.skill.id': 'skill-story-arc' }, (s) => {
          draft2 = s.spanContext().traceId;
        });
      }),
    );
    await tracing.flush();

    const resolved = await resolveAppliedDraftEntries(root, [draft2, draft1]);
    expect(resolved).toEqual([
      { traceId: draft2, action: 'skill.skill-story-arc', skillId: 'skill-story-arc' },
      { traceId: draft1, action: 'skill.skill-story-arc', skillId: 'skill-story-arc' },
    ]);

    const story = project.nodes.node_story_01;
    applyNodeSaveAttribution(story, {
      appliedDrafts: resolved,
      changesContent: true,
      requestTraceId: 'f'.repeat(32),
    });

    const history = story.artifacts.metadata?.traceHistory;
    expect(history).toHaveLength(2);
    expect(history.map((h: any) => h.traceId)).toEqual([draft1, draft2]);
    expect(history.map((h: any) => h.traceId)).not.toContain(discardedDraft);
    expect(history[0]).toMatchObject({ traceId: draft1, action: 'skill.skill-story-arc', skillId: 'skill-story-arc', kind: 'generated' });
    expect(story.artifacts.metadata?.lastTraceId).toBe(draft1);
    expect(story.artifacts.metadata?.lastSkillId).toBe('skill-story-arc');
  });

  it('stamps nothing on failed save and stamps once when retried', async () => {
    const { root, project } = await makeProject();
    const draftId = '1'.repeat(32);

    const origSave = ProjectService.saveProject.bind(ProjectService);
    let failOnce = true;
    vi.spyOn(ProjectService, 'saveProject').mockImplementation(async (...args) => {
      if (failOnce) {
        failOnce = false;
        throw Object.assign(new Error('Simulated 409 conflict'), { statusCode: 409 });
      }
      return origSave(...args);
    });

    const makePatchedArtifacts = (base: Record<string, any>) => {
      const next: { metadata?: Record<string, any>; logLine: string } = { ...base, logLine: 'Updated logline' };
      applyNodeSaveAttribution(
        { artifacts: next },
        {
          appliedDrafts: [{ traceId: draftId, action: 'skill.skill-idea-sharpen', skillId: 'skill-idea-sharpen' }],
          changesContent: true,
        },
      );
      return next;
    };

    // Attempt 1 fails: disk project loaded afterward has no stamp
    await expect(
      ProjectService.updateNode(project, 'node_idea_01', {
        artifacts: makePatchedArtifacts(project.nodes.node_idea_01.artifacts),
      }),
    ).rejects.toThrow('Simulated 409 conflict');
    const diskAfterFail = await ProjectService.loadProject(root, { trackOpened: false });
    expect(diskAfterFail.nodes.node_idea_01.artifacts.metadata?.traceHistory).toBeUndefined();
    expect(diskAfterFail.nodes.node_idea_01.artifacts.metadata?.lastTraceId).toBeUndefined();

    // Retry from freshly loaded project succeeds: stamped once
    await ProjectService.updateNode(diskAfterFail, 'node_idea_01', {
      artifacts: makePatchedArtifacts(diskAfterFail.nodes.node_idea_01.artifacts),
    });
    const diskAfterRetry = await ProjectService.loadProject(root, { trackOpened: false });
    expect(diskAfterRetry.nodes.node_idea_01.artifacts.metadata?.traceHistory).toHaveLength(1);
    expect(diskAfterRetry.nodes.node_idea_01.artifacts.metadata?.lastTraceId).toBe(draftId);

    // Repeating the same draft id (duplicate retry) does not duplicate traceHistory
    await ProjectService.updateNode(diskAfterRetry, 'node_idea_01', {
      artifacts: makePatchedArtifacts(diskAfterRetry.nodes.node_idea_01.artifacts),
    });
    const diskAfterSecond = await ProjectService.loadProject(root, { trackOpened: false });
    expect(diskAfterSecond.nodes.node_idea_01.artifacts.metadata?.traceHistory).toHaveLength(1);
  });

  it('appends manual-edit for unattributed content saves while keeping lastTraceId on newest generated entry', async () => {
    const { project } = await makeProject();
    const node = project.nodes.node_story_01;
    const genTrace = 'a'.repeat(32);
    const editTrace = 'b'.repeat(32);
    const nonContentTrace = 'c'.repeat(32);

    applyNodeSaveAttribution(node, {
      appliedDrafts: [{ traceId: genTrace, action: 'skill.skill-story-arc', skillId: 'skill-story-arc' }],
      changesContent: true,
      requestTraceId: genTrace,
    });
    applyNodeSaveAttribution(node, {
      changesContent: true,
      requestTraceId: editTrace,
      requestAction: 'PATCH /api/projects/:id/nodes/:nodeId',
    });
    applyNodeSaveAttribution(node, {
      changesContent: false,
      requestTraceId: nonContentTrace,
    });

    const history = node.artifacts.metadata?.traceHistory;
    expect(history).toHaveLength(2);
    expect(history[0]).toMatchObject({ traceId: editTrace, kind: 'manual-edit', action: 'PATCH /api/projects/:id/nodes/:nodeId' });
    expect(history[1]).toMatchObject({ traceId: genTrace, kind: 'generated', skillId: 'skill-story-arc' });
    expect(node.artifacts.metadata?.lastTraceId).toBe(genTrace);
  });

  it('caps traceHistory at 20 entries newest first', async () => {
    const { project } = await makeProject();
    const node = project.nodes.node_idea_01;

    for (let i = 1; i <= 25; i += 1) {
      const hex = i.toString(16).padStart(2, '0');
      stampTrace(node, hex.repeat(16), {
        action: `action-${i}`,
        kind: i === 25 ? 'manual-edit' : 'generated',
      });
    }

    const history = node.artifacts.metadata?.traceHistory;
    expect(history).toHaveLength(TRACE_HISTORY_LIMIT);
    expect(history[0]).toMatchObject({ traceId: '19'.repeat(16), action: 'action-25', kind: 'manual-edit' });
    expect(history[19]).toMatchObject({ traceId: '06'.repeat(16), action: 'action-6', kind: 'generated' });
    expect(node.artifacts.metadata?.lastTraceId).toBe('18'.repeat(16));
  });

  it('writes traceHistory through autoAttach and storyboard frame direct producers', async () => {
    const { root, project } = await makeProject();
    let attachTraceId = '';

    await context.with(withScope({ projectId: project.id, projectRoot: root, action: 'skill.skill-story-arc' }), () =>
      withSpan('request POST /api/skills/execute', 'request', {}, async (span) => {
        attachTraceId = span.spanContext().traceId;
        const result = await attachSkillResult(
          project,
          'node_story_01',
          { synopsis: 'Auto-attached synopsis' },
          { skillId: 'skill-story-arc' },
        );
        expect(result.status).toBe('attached');
      }),
    );

    const afterAttach = await ProjectService.loadProject(root, { trackOpened: false });
    const storyMeta = afterAttach.nodes.node_story_01.artifacts.metadata!;
    expect(storyMeta.lastTraceId).toBe(attachTraceId);
    expect(storyMeta.lastSkillId).toBe('skill-story-arc');
    expect(storyMeta.traceHistory[0]).toMatchObject({
      traceId: attachTraceId,
      skillId: 'skill-story-arc',
      action: 'skill.skill-story-arc',
      kind: 'generated',
    });

    // Storyboard frame persistence also records into storyboard node traceHistory
    const sb = Object.values(afterAttach.nodes).find((n) => n.stage === 'storyboard')!;
    sb.storyboardPanels = [{ ...sb.storyboardPanels![0], id: 'p1', beat: 'Rain', notes: '' }];
    await ProjectService.saveProject(afterAttach);
    const frameTraceId = 'd'.repeat(32);
    await updateStoryboardPanelFrame(root, sb.id, 'p1', {
      frame: {
        id: 'sbf_1',
        mediaUrl: 'assets/storyboard/p1.png',
        source: 'generated',
        traceId: frameTraceId,
        createdAt: new Date().toISOString(),
      },
    });
    const afterFrame = await ProjectService.loadProject(root, { trackOpened: false });
    const sbMeta = afterFrame.nodes[sb.id].artifacts.metadata!;
    expect(sbMeta.lastTraceId).toBe(frameTraceId);
    expect(sbMeta.traceHistory[0]).toMatchObject({
      traceId: frameTraceId,
      action: 'storyboard.frame.generate',
      kind: 'generated',
    });
  });

  it('replaces consecutive manual-edit entries so generated history is not flooded', async () => {
    const { project } = await makeProject();
    const node = project.nodes.node_idea_01;
    const generatedId = 'a'.repeat(32);

    stampTrace(node, generatedId, { action: 'skill.skill-idea-sharpen', skillId: 'skill-idea-sharpen', kind: 'generated' });
    for (let i = 1; i <= 30; i += 1) {
      const editId = i.toString(16).padStart(2, '0').repeat(16);
      stampTrace(node, editId, { action: `manual-${i}`, kind: 'manual-edit' });
    }

    const history = node.artifacts.metadata?.traceHistory;
    expect(history).toHaveLength(2);
    expect(history[0]).toMatchObject({
      traceId: '1e'.repeat(16),
      action: 'manual-30',
      kind: 'manual-edit',
    });
    expect(history[1]).toMatchObject({
      traceId: generatedId,
      action: 'skill.skill-idea-sharpen',
      skillId: 'skill-idea-sharpen',
      kind: 'generated',
    });
    expect(node.artifacts.metadata?.lastTraceId).toBe(generatedId);
  });

  it('ignores shared store traces without projectRoot and falls back when trace files are missing', async () => {
    const { root } = await makeProject();
    const sharedDir = await fs.mkdtemp(path.join(os.tmpdir(), 'shared-runs-'));
    tempDirs.push(sharedDir);
    const prevGlobal = process.env.STUDIO_GLOBAL_RUNS_DIR;
    process.env.STUDIO_GLOBAL_RUNS_DIR = sharedDir;
    try {
      let sharedTraceId = '';
      await context.with(withScope({ action: 'skill.skill-idea-sharpen' }), () =>
        withSpan('skill.skill-idea-sharpen', 'request', {}, async () => {
          await withSpan('skill skill-idea-sharpen', 'stage', { 'studio.skill.id': 'skill-idea-sharpen' }, (s) => {
            sharedTraceId = s.spanContext().traceId;
          });
        }),
      );
      await tracing.flush();

      const missingTraceId = 'e'.repeat(32);
      const fromProject = await resolveAppliedDraftEntries(root, [sharedTraceId, missingTraceId], 'draft.fallback');
      expect(fromProject).toEqual([
        { traceId: sharedTraceId, action: 'draft.fallback' },
        { traceId: missingTraceId, action: 'draft.fallback' },
      ]);

      const withoutProject = await resolveAppliedDraftEntries(undefined, [sharedTraceId], 'draft.fallback');
      expect(withoutProject).toEqual([{ traceId: sharedTraceId, action: 'draft.fallback' }]);
    } finally {
      if (prevGlobal === undefined) delete process.env.STUDIO_GLOBAL_RUNS_DIR;
      else process.env.STUDIO_GLOBAL_RUNS_DIR = prevGlobal;
    }
  });
});
