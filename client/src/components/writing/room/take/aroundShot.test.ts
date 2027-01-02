import { describe, expect, it } from 'vitest';
import type { FilmProject, VersionNode } from '../../../../types';
import { aroundShot } from './aroundShot';

function makeProject(): { project: FilmProject; scene: VersionNode } {
  const scene: VersionNode = {
    id: 'sc_1',
    stage: 'scene',
    parentId: 'script_1',
    sceneId: 'scene_1',
    title: 'Scene 1',
    prompt: '',
    modelEngine: 'ollama',
    isStale: false,
    artifacts: {},
    shotList: [
      { id: 'p1', label: 'Wait', action: 'Waits', notes: '', duration: 3, shotType: 'MS' },
      { id: 'p2', label: 'Face', action: 'Faces', notes: '', duration: 2.5, shotType: 'CU' },
      { id: 'p3', label: 'Lantern', action: 'Lantern', notes: '', duration: 3, shotType: 'WS' },
      { id: 'p4', label: 'Empty', action: 'Empty', notes: '', duration: 2, shotType: 'MS' },
    ],
  } as unknown as VersionNode;

  const previs = { id: 'pv_1', stage: 'previs', parentId: 'sc_1', title: 'Previs', prompt: '', modelEngine: 'ollama', isStale: false, artifacts: {} } as unknown as VersionNode;
  const shot1 = {
    id: 'sh_1', stage: 'shot', parentId: 'pv_1', title: 'Shot 1', prompt: '', modelEngine: 'ollama', isStale: false,
    artifacts: { metadata: { planId: 'p1' } },
  } as unknown as VersionNode;
  const take1 = {
    id: 'tk_1', stage: 'footage', parentId: 'sh_1', title: 'Take 1', prompt: '', modelEngine: 'ollama', isStale: false,
    artifacts: { mediaUrl: 'assets/tk1.mp4', metadata: { durationSec: 6 } },
  } as unknown as VersionNode;
  const shot2 = {
    id: 'sh_2', stage: 'shot', parentId: 'pv_1', title: 'Shot 2', prompt: '', modelEngine: 'ollama', isStale: false,
    artifacts: { metadata: { planId: 'p2' } },
  } as unknown as VersionNode;
  const shot3 = {
    id: 'sh_3', stage: 'shot', parentId: 'pv_1', title: 'Shot 3', prompt: '', modelEngine: 'ollama', isStale: false,
    artifacts: { metadata: { planId: 'p3' } },
    keyframes: {
      endFrame: 'none',
      takes: [{ id: 'kf_3', which: 'start', mediaUrl: 'assets/kf3.png', prompt: '', createdAt: '2027-01-01T00:00:00Z' }],
      selection: { startFrameId: 'kf_3' },
      approval: { startFrameId: 'kf_3', approvedAt: '2027-01-01T00:00:00Z' },
    },
  } as unknown as VersionNode;
  const shot4 = {
    id: 'sh_4', stage: 'shot', parentId: 'pv_1', title: 'Shot 4', prompt: '', modelEngine: 'ollama', isStale: false,
    artifacts: { metadata: { planId: 'p4' } },
  } as unknown as VersionNode;

  const project = {
    id: 'proj_1',
    name: 'Test',
    fps: 24,
    aspectRatio: '16:9',
    scenes: [{ id: 'scene_1', order: 0, title: 'Scene 1' }],
    activeWorkingCutId: 'cut_1',
    timelines: {
      cut_1: {
        fps: 24,
        takes: { sh_1: 'tk_1' },
        sequence: [
          { id: 'c1', shotId: 'sh_1', sourceId: 'tk_1', sourceStartSec: 1.0, frames: 72 },
        ],
      },
    },
    nodes: { sc_1: scene, pv_1: previs, sh_1: shot1, tk_1: take1, sh_2: shot2, sh_3: shot3, sh_4: shot4 },
  } as unknown as FilmProject;

  return { project, scene };
}

describe('aroundShot', () => {
  it('picks the last 1.5s of the before clip in the cut and the approved frame of the next shot', () => {
    const { project, scene } = makeProject();
    const res = aroundShot(project, scene, scene.shotList![1]!);
    expect(res.buttonLabel).toBe('Play with 1.1 and 1.3');
    // sh_1 plays from 1.0s for 72/24 = 3.0s -> ends at 4.0s -> last 1.5s is [2.5, 4.0]
    expect(res.before).toEqual({
      kind: 'video',
      shotLabel: '1.1',
      mediaUrl: 'assets/tk1.mp4',
      startSec: 2.5,
      endSec: 4,
      durationSec: 1.5,
    });
    expect(res.after).toEqual({
      kind: 'still',
      shotLabel: '1.3',
      mediaUrl: 'assets/kf3.png',
      durationSec: 1.5,
    });
  });

  it('omits a neighbour with neither take nor frame and omits the button when none exist', () => {
    const { project, scene } = makeProject();
    // Shot 1.3 has 1.2 (no take/frame) before and 1.4 (no take/frame) after -> no button
    const none = aroundShot(project, scene, scene.shotList![2]!);
    expect(none.buttonLabel).toBeUndefined();

    // Remove kf3 so shot 1.2 only has 1.1 before
    delete project.nodes.sh_3!.keyframes;
    const onlyBefore = aroundShot(project, scene, scene.shotList![1]!);
    expect(onlyBefore.buttonLabel).toBe('Play with 1.1');
    expect(onlyBefore.before).toBeDefined();
    expect(onlyBefore.after).toBeUndefined();
  });
});
