import { oneCamera } from '../helpers/cameras.js';
import { describe, expect, it } from 'vitest';
import { evaluateProjectReadiness } from '../../src/domain/readiness.js';
import type { FilmProject } from '../../src/services/projectService.js';
import { deleteShotPlan } from '../../src/services/shotDeletion.js';

const plan = (id: string) => ({ id, label: id, action: 'Waits.', notes: '', duration: 3 });
const node = (id: string, stage: string, parentId: string | undefined, extra = {}) => [id, { id, stage, parentId, title: id, artifacts: {}, sceneId: 's1', ...extra }] as const;
const film = () => ({
  id: 'p', scenes: [{ id: 's1', name: 'Yard' }, { id: 's2', name: 'Roof' }], assets: {}, edges: {}, activeWorkingCutId: 'cut',
  timelines: { cut: { fps: 24, takes: { shotA: 'takeA' }, lanes: [], layers: [], sequence: [
    { id: 'c1', shotId: 'shotA', sourceId: 'takeA', sceneId: 's1', frames: 24 }, { id: 'c2', shotId: 'shotB', sceneId: 's1', frames: 24 }] } },
  nodes: Object.fromEntries([
    node('scene', 'scene', undefined, { shotList: [plan('a'), plan('b')] }),
    node('previs1', 'previs', 'scene', { previsShots: { a: oneCamera(), b: oneCamera() } }), node('previs2', 'previs', 'scene', { previsShots: { a: oneCamera() } }),
    node('shotA', 'shot', 'previs1', { artifacts: { metadata: { planId: 'a' } } }), node('shotA2', 'shot', 'previs2', { artifacts: { metadata: { planId: 'a' } } }),
    node('shotB', 'shot', 'previs1', { artifacts: { metadata: { planId: 'b' } } }),
    node('takeA', 'footage', 'shotA', { shotId: 'shotA', artifacts: { mediaUrl: 'raw_footage/a.mp4' } }),
  ]),
}) as unknown as FilmProject;

describe('deleteShotPlan', () => {
  it('takes the camera, the Shot in every Previs, its takes and its clips along', () => {
    const project = film();
    deleteShotPlan(project, 'scene', 'a');
    expect(Object.keys(project.nodes).sort()).toEqual(['previs1', 'previs2', 'scene', 'shotB']);
    expect(project.nodes.scene.shotList?.map(entry => entry.id)).toEqual(['b']);
    expect(project.nodes.previs1.previsShots).toEqual({ b: oneCamera() });
    expect(project.nodes.previs2.previsShots).toEqual({});
    expect(project.timelines.cut.sequence.map(clip => clip.id)).toEqual(['c2']);
    expect(project.timelines.cut.takes).toEqual({});
  });
  it('keeps the last shot of a scene and refuses an unknown one', () => {
    const project = film();
    deleteShotPlan(project, 'scene', 'a');
    expect(() => deleteShotPlan(project, 'scene', 'b')).toThrow('at least one shot');
    expect(() => deleteShotPlan(project, 'scene', 'x')).toThrow('not found');
  });
});

it('calls a scene unplanned only when it has no shot plans', () => {
  const project = film();
  for (const id of ['shotA', 'shotA2', 'shotB', 'takeA']) delete project.nodes[id];
  const missing = evaluateProjectReadiness(project).items.filter(item => item.id.startsWith('scene-no-shots'));
  expect(missing.map(item => item.sceneId)).toEqual(['s2']);
});
