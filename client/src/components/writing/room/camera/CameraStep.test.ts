import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import type { FilmProject } from '../../../../types';
import type { SceneShotEntry } from '../../pipelineFlowModel';
import { CameraStep } from './CameraStep';

vi.mock('../../../canvas/hud/VirtualCamera', () => ({ VirtualCamera: () => null, interruptedTake: () => undefined, forgetTake: () => {} }));
vi.mock('../../../canvas/graph/PrevisViewport3D', () => ({ PrevisViewport3D: () => null }));
vi.mock('../../../../services/api', async (original) => ({ ...await original<object>(), apiJson: vi.fn() }));

const film = (camera?: object, plan: object = {}) => ({
  id: 'p', aspectRatio: '16:9', assets: { cabin: { id: 'cabin', name: 'Cabin', kind: 'location', variants: [] } },
  nodes: {
    scene: { id: 'scene', stage: 'scene', artifacts: {}, shotList: [{ id: 'a', action: 'Mara waits', notes: '', duration: 3, locationId: 'cabin', ...plan }] },
    previs: { id: 'previs', stage: 'previs', parentId: 'scene', artifacts: {}, previsBlocking: { objects: [] },
      ...(camera ? { previsShots: { a: { inUse: 'c1', lastNumber: 1, cameras: [{ id: 'c1', number: 1, createdAt: '2026-01-01', locationId: 'cabin', madeFor: { action: 'Mara waits', duration: 3, locationId: 'cabin' }, ...camera }] } } } : {}) },
  },
}) as unknown as FilmProject;
const render = (project: FilmProject, withPrevis = true) => renderToStaticMarkup(createElement(CameraStep, {
  project, scene: project.nodes.scene, previs: withPrevis ? project.nodes.previs : undefined, planId: 'a',
  shot: { plan: project.nodes.scene.shotList![0], rehearsalState: project.nodes.previs.previsShots ? 'draft' : 'none', dots: {} } as unknown as SceneShotEntry,
  picture: null, onUpdateProject: vi.fn(), onFlushSave: async () => true, onGoToFrame: vi.fn(), onNoCamera: vi.fn(),
  onNeedsCamera: async () => undefined, onChangeShot: vi.fn(),
}));

it('offers to make the 3D set when the place has none', () => {
  for (const html of [render(film()), render(film(), false)]) {
    for (const text of ['Cabin has no 3D set yet', 'Make the 3D set of Cabin', 'Set it up myself', 'No camera needed', 'Mara waits']) expect(html).toContain(text);
  }
});
it('says that a shot without a camera goes straight to its frame', () => {
  const html = render(film(undefined, { noCamera: true }));
  for (const text of ['No camera for this shot', 'Set one up after all', 'Go to the frame']) expect(html).toContain(text);
  expect(html).not.toContain('Set it up myself');
});
it('shows the scene, the camera and its settings once there is a camera', () => {
  const html = render(film({ camera: { shotType: 'MS', lensFocalLength: '35mm', cameraMovement: 'static' } }));
  for (const text of ['In the scene', 'Mood', 'Tools of the set', 'Shot size', 'Side', 'Height', 'Lens', 'Movement', 'Add mark', 'Record', 'Compare', 'Camera 1', 'Approve, go to the frame', 'More for this camera']) expect(html).toContain(text);
});

it('offers sketch framing only with a sketch and a planned set, even before Previs exists', () => {
  const project = film(undefined, { frame: { id: 'drawn', mediaUrl: '/sketch.png' } });
  expect(render(project)).not.toContain('Start from the sketch');
  Object.assign(project.assets!.cabin, { builtPlaceId: 'set' });
  Object.assign(project, { builtPlaces: { set: { versionId: 'v', versions: [{ id: 'v', kind: 'plan' }] } } });
  for (const html of [render(project), render(project, false)]) {
    expect(html).toContain('Set up the camera');
    expect(html).toContain('Start from the sketch');
  }
  delete project.nodes.scene.shotList![0].frame;
  expect(render(project)).not.toContain('Start from the sketch');
});
