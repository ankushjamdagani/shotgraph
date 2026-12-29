import type { RehearsalSnapshot } from '../../../../../server/src/services/projectService';
import { oneCamera } from '../../../../../server/test/helpers/cameras';
import { emptyTimeline } from '../../../../../server/src/domain/timeline';
import { describe, expect, it } from 'vitest';
import { resolveRehearsalContext } from '../../../../../server/src/services/rehearsalContext';
import type { FilmProject, VersionNode } from '../../../types';
import type { ProjectJob } from '../../activity/projectJobs';
import { indexShotTakes, jobForNode, nodeStatus } from './nodeStatus';

function makeNode(overrides: Partial<VersionNode> & Pick<VersionNode, 'id' | 'stage'>): VersionNode {
  return {
    parentId: null,
    title: overrides.id,
    versionLabel: 'v1',
    prompt: '',
    modelEngine: 'antigravity-cli',
    artifacts: {},
    metadata: { createdAt: '2026-01-01T00:00:00.000Z', status: 'idle' },
    type: overrides.stage,
    position: { x: 0, y: 0 },
    ...overrides,
  };
}

function makeProject(nodes: Record<string, VersionNode>): FilmProject {
  return {
    id: 'proj_1',
    name: 'Test Project',
    projectRoot: '/tmp/test',
    aspectRatio: '16:9',
    fps: 24,
    scenes: [{ id: 'scene_1', name: 'Scene 1', order: 0, targetDurationSec: 5 }],
    timelines: {},
    nodes,
    styleMarkdown: '',
    styleTokens: {},
  };
}

function makeRehearsal(id = 'reh_1'): RehearsalSnapshot {
  return {
    id,
    durationSec: 4,
    fps: 24,
    aspectRatio: '16:9',
    detailLevel: 'look',
    camera: { cameraMovement: 'static', lensFocalLength: '35mm Prime' },
    ownChanges: { added: [{ id:'a', name:'A', kind:'actor',shape:'box',position:[0,0,0],size:[1,1,1],color:'#123456' }] },
    blocking: {
      objects: [{ id:'a', name:'A', kind:'actor',shape:'box',position:[0,0,0],size:[1,1,1],color:'#123456' }],
    },
  };
}

function makeJob(overrides: Partial<ProjectJob> = {}): ProjectJob {
  return {
    id: 'job_1',
    nodeId: 'node_1',
    status: 'waiting',
    phase: 'running',
    startedAt: 1000,
    ...overrides,
  };
}

describe('nodeStatus', () => {
  it('enforces precedence: running beats failed beats stale', () => {
    const node = makeNode({
      id: 'node_1',
      stage: 'ideation',
      status: 'error',
      isStale: true,
      staleReason: 'Upstream changed',
      metadata: { createdAt: '2026-01-01T00:00:00.000Z', status: 'error', errorLog: 'Boom\nStack trace' },
    });
    const project = makeProject({ node_1: node });

    const running = nodeStatus(project, node, makeJob({ status: 'waiting', phase: 'running', registry: 'comfy' }));
    expect(running).toEqual({ state: 'running', label: 'Running', detail: 'Generating in ComfyUI' });

    const failed = nodeStatus(project, node, makeJob({ status: 'failed', error: 'Comfy failed\nMore info' }));
    expect(failed).toEqual({ state: 'failed', label: 'Failed', detail: 'Comfy failed' });

    const nodeFailedOnly = makeNode({
      id: 'node_1',
      stage: 'ideation',
      status: 'error',
      isStale: true,
      metadata: { createdAt: '2026-01-01T00:00:00.000Z', status: 'error', errorLog: 'First line\nSecond line' },
    });
    expect(nodeStatus(makeProject({ node_1: nodeFailedOnly }), nodeFailedOnly)).toEqual({
      state: 'failed',
      label: 'Failed',
      detail: 'First line',
    });

    const staleOnly = makeNode({
      id: 'node_1',
      stage: 'ideation',
      isStale: true,
      staleReason: 'Idea changed',
    });
    expect(nodeStatus(makeProject({ node_1: staleOnly }), staleOnly)).toEqual({
      state: 'stale',
      label: 'Stale',
      detail: 'Idea changed',
    });
  });

  it('derives previs approved, stale, and draft states', () => {
    const scene = makeNode({
      id: 'scene_1',
      stage: 'scene',
      sceneId: 'scene_1',
      shotList: [
        {
          id: 'panel_1',
          title: 'Wide',
          duration: 4,
        } as unknown as NonNullable<VersionNode['shotList']>[number],
      ],
    });
    const panel = scene.shotList![0];
    const baseProject = makeProject({ scene_1: scene });
    const context = resolveRehearsalContext(
      baseProject as unknown as Parameters<typeof resolveRehearsalContext>[0],
      scene as unknown as Parameters<typeof resolveRehearsalContext>[1],
      panel,
      '16:9',
    );
    const rehearsal = makeRehearsal('reh_1');

    const draftPrevis = makeNode({
      id: 'previs_1',
      stage: 'previs',
      parentId: 'scene_1',
      sceneId: 'scene_1',
    });
    expect(nodeStatus(makeProject({ scene_1: scene, previs_1: draftPrevis }), draftPrevis)).toEqual({
      state: 'draft',
      label: 'Draft',
      detail: '0 of 1 shots approved',
      next: { label: 'Approve rehearsal', nodeId: 'previs_1', tab: 'spline' },
    });

    const stalePrevis = makeNode({
      id: 'previs_1',
      stage: 'previs',
      parentId: 'scene_1',
      sceneId: 'scene_1',
      previsShots: { panel_1: oneCamera({
        plannedDurationSec: 4,
        changes: rehearsal.ownChanges,
        approvedRehearsal: {
          ...rehearsal,
          context: {
            ...context,
            scene: {
              ...context.scene,
              title: 'Old Title',
            },
          },
        },
      }) },
    });
    expect(nodeStatus(makeProject({ scene_1: scene, previs_1: stalePrevis }), stalePrevis)).toEqual({
      state: 'stale',
      label: 'Stale',
      next: { label: 'Review changes', nodeId: 'previs_1', tab: 'spline' },
    });

    const approvedPrevis = makeNode({
      id: 'previs_1',
      stage: 'previs',
      parentId: 'scene_1',
      sceneId: 'scene_1',
      previsShots: { panel_1: oneCamera({ plannedDurationSec: 4, changes: rehearsal.ownChanges, approvedRehearsal: { ...rehearsal, context } }) },
    });
    expect(nodeStatus(makeProject({ scene_1: scene, previs_1: approvedPrevis }), approvedPrevis)).toEqual({
      state: 'approved',
      label: 'Approved',
    });
  });

  it('derives all shot branches', () => {
    const rehearsal = makeRehearsal('reh_1');
    const scene = makeNode({
      id: 'scene_1',
      stage: 'scene',
      sceneId: 'scene_1',
      shotList: [
        {
          id: 'panel_1',
          title: 'Wide',
          duration: 4,
        } as unknown as NonNullable<VersionNode['shotList']>[number],
      ],
    });
    const previs = makeNode({
      id: 'previs_1',
      stage: 'previs',
      parentId: 'scene_1',
      sceneId: 'scene_1',
      previsShots: { panel_1: oneCamera({ plannedDurationSec: 4, changes: rehearsal.ownChanges, approvedRehearsal: rehearsal }) },
    });

    // 1. Not ready -> stale targeting previs
    const unreadyShot = makeNode({
      id: 'shot_1',
      stage: 'shot',
      parentId: 'previs_1',
      artifacts: { metadata: { planId: 'panel_1' } },
      sceneId: 'scene_1',
    });
    expect(nodeStatus(makeProject({ scene_1: scene, previs_1: previs, shot_1: unreadyShot }), unreadyShot)).toEqual({
      state: 'stale',
      label: 'Stale',
      next: { label: 'Review Previs', nodeId: 'previs_1' },
    });

    // 2. Ready, no keyframes -> Generate keyframe (frames)
    const noKeyframesShot = makeNode({
      id: 'shot_1',
      stage: 'shot',
      parentId: 'previs_1',
      artifacts: { metadata: { planId: 'panel_1' } },
      sceneId: 'scene_1',
      sourceRehearsal: rehearsal,
    });
    expect(nodeStatus(makeProject({ scene_1: scene, previs_1: previs, shot_1: noKeyframesShot }), noKeyframesShot)).toEqual({
      state: 'draft',
      label: 'Draft',
      next: { label: 'Generate keyframe', nodeId: 'shot_1', tab: 'frames' },
    });

    // 3. Keyframes without approval -> Approve frames (frames)
    const frame = {
      id: 'kf_1',
      mediaUrl: '/kf.png',
      source: 'generated' as const,
      createdAt: '2026-01-01T00:00:00.000Z',
      kind: 'keyframe' as const,
    };
    const unapprovedFramesShot = makeNode({
      id: 'shot_1',
      stage: 'shot',
      parentId: 'previs_1',
      artifacts: { metadata: { planId: 'panel_1' } },
      sceneId: 'scene_1',
      sourceRehearsal: rehearsal,
      keyframes: { takes: [frame], selection: { startFrameId: 'kf_1' } },
    });
    expect(nodeStatus(makeProject({ scene_1: scene, previs_1: previs, shot_1: unapprovedFramesShot }), unapprovedFramesShot)).toEqual({
      state: 'draft',
      label: 'Draft',
      next: { label: 'Approve frames', nodeId: 'shot_1', tab: 'frames' },
    });

    // 4. Approved frames, no usable takes -> Generate take (generate)
    const approvedFramesShot = makeNode({
      id: 'shot_1',
      stage: 'shot',
      parentId: 'previs_1',
      artifacts: { metadata: { planId: 'panel_1' } },
      sceneId: 'scene_1',
      sourceRehearsal: rehearsal,
      keyframes: {
        takes: [frame],
        selection: { startFrameId: 'kf_1' },
        approval: { startFrameId: 'kf_1', approvedAt: '2026-01-01T00:00:00.000Z' },
      },
    });
    const archivedTake = makeNode({
      id: 'take_archived',
      stage: 'footage',
      parentId: 'shot_1',
      videoTakeArchived: true,
      artifacts: { mediaUrl: '/archived.mp4' },
    });
    expect(
      nodeStatus(
        makeProject({ scene_1: scene, previs_1: previs, shot_1: approvedFramesShot, take_archived: archivedTake }),
        approvedFramesShot,
      ),
    ).toEqual({
      state: 'draft',
      label: 'Draft',
      next: { label: 'Generate take', nodeId: 'shot_1', tab: 'generate' },
    });

    // 5. Usable takes, no take picked in the cut -> Choose a take (takes)
    const take1 = makeNode({
      id: 'take_1',
      stage: 'footage',
      parentId: 'shot_1',
      artifacts: { mediaUrl: '/take1.mp4' },
    });
    expect(
      nodeStatus(
        makeProject({ scene_1: scene, previs_1: previs, shot_1: approvedFramesShot, take_1: take1 }),
        approvedFramesShot,
      ),
    ).toEqual({
      state: 'draft',
      label: 'Draft',
      next: { label: 'Choose a take', nodeId: 'shot_1', tab: 'takes' },
    });

    // 6. Preferred take present -> Approved
    const picked = makeProject({ scene_1: scene, previs_1: previs, shot_1: approvedFramesShot, take_1: take1 });
    expect(
      nodeStatus(
        { ...picked, activeWorkingCutId: 'cut', timelines: { cut: { ...emptyTimeline(), takes: { shot_1: 'take_1' } } } },
        approvedFramesShot,
      ),
    ).toEqual({
      state: 'approved',
      label: 'Approved',
    });

    // 7. The server's approval verdict wins over the recorded approval.
    const project7 = makeProject({ scene_1: scene, previs_1: previs, shot_1: approvedFramesShot });
    expect(nodeStatus(project7, approvedFramesShot, undefined, { shotApprovals: { shot_1: 'stale' } })).toEqual({
      state: 'stale',
      label: 'Stale',
      detail: 'Frame inputs changed since approval',
      next: { label: 'Re-approve frames', nodeId: 'shot_1', tab: 'frames' },
    });
    expect(nodeStatus(project7, approvedFramesShot, undefined, { shotApprovals: { shot_1: 'incomplete' } }).next?.label)
      .toBe('Approve frames');

    // 8. Rendered takes count even without keyframes; the take index matches the per-node scan.
    const legacyShot = makeNode({ id: 'shot_1', stage: 'shot', parentId: 'previs_1', sceneId: 'scene_1', artifacts: { metadata: { planId: 'panel_1' } }, sourceRehearsal: rehearsal });
    const project8 = makeProject({ scene_1: scene, previs_1: previs, shot_1: legacyShot, take_1: take1 });
    const index = indexShotTakes(project8);
    expect(index.get('shot_1')?.map((take) => take.id)).toEqual(['take_1']);
    expect(nodeStatus(project8, legacyShot, undefined, { takesByShot: index }).next?.label).toBe('Choose a take');
  });

  it('reports the active job first, else the newest finished one not yet materialised', () => {
    const project = makeProject({ node_1: makeNode({ id: 'node_1', stage: 'ideation' }) });
    const oldFailed = makeJob({ id: 'a', status: 'failed', startedAt: 1, updatedAt: 1 });
    const newerDone = makeJob({ id: 'b', status: 'complete', startedAt: 2, updatedAt: 5 });
    const running = makeJob({ id: 'c', status: 'waiting', startedAt: 3 });
    expect(jobForNode(project, [oldFailed, newerDone, running], 'node_1')?.id).toBe('c');
    expect(jobForNode(project, [oldFailed, newerDone], 'node_1')?.id).toBe('b');
    const materialised = makeProject({ ...project.nodes, node_comfy_b: makeNode({ id: 'node_comfy_b', stage: 'footage' }) });
    expect(jobForNode(materialised, [oldFailed, newerDone], 'node_1')).toBeUndefined();
  });

  it('derives generic empty vs draft based on authored content', () => {
    const emptyIdea = makeNode({ id: 'idea_1', stage: 'ideation' });
    expect(nodeStatus(makeProject({ idea_1: emptyIdea }), emptyIdea)).toEqual({
      state: 'empty',
      label: 'Empty',
    });

    const promptIdea = makeNode({ id: 'idea_2', stage: 'ideation', prompt: 'A night courier' });
    expect(nodeStatus(makeProject({ idea_2: promptIdea }), promptIdea)).toEqual({
      state: 'draft',
      label: 'Draft',
    });

    const artifactStory = makeNode({
      id: 'story_1',
      stage: 'story',
      artifacts: { payoff: 'Delivered at dawn' },
    });
    expect(nodeStatus(makeProject({ story_1: artifactStory }), artifactStory)).toEqual({
      state: 'draft',
      label: 'Draft',
    });
  });

  it('prompts for reference images on treatment nodes until there is one', () => {
    const emptyTreatment = makeNode({ id: 'tr_1', stage: 'treatment', treatment: {} });
    expect(nodeStatus(makeProject({ tr_1: emptyTreatment }), emptyTreatment)).toEqual({
      state: 'empty',
      label: 'Empty',
      next: { label: 'Add reference images', nodeId: 'tr_1' },
    });

    const approvedTreatment = makeNode({
      id: 'tr_2',
      stage: 'treatment',
      treatment: { lookWords: 'Warm 35mm' },
      images: [
        {
          id: 'img_1',
          path: 'assets/treatment/tr_2/img_1.png',
          source: 'generated',
          prompt: 'p',
          createdAt: '2026-12-01T00:00:00Z',
        },
      ],
    });
    expect(nodeStatus(makeProject({ tr_2: approvedTreatment }), approvedTreatment)).toEqual({
      state: 'draft',
      label: 'Draft',
    });
  });

  it('returns Stale with next action "Review idea change" for a stale Story', () => {
    const staleStory = makeNode({
      id: 'story_1',
      stage: 'story',
      isStale: true,
      staleReason: 'Idea changed: Pitch',
    });
    expect(nodeStatus(makeProject({ story_1: staleStory }), staleStory)).toEqual({
      state: 'stale',
      label: 'Stale',
      detail: 'Idea changed: Pitch',
      next: { label: 'Review idea change', nodeId: 'story_1' },
    });
  });
});
