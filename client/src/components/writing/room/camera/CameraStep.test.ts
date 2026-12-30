import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import type { FilmProject } from '../../../../types';
import type { SceneShotEntry } from '../../pipelineFlowModel';
import { Dial } from './Dial';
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
  onNeedsCamera: async () => undefined, onOpenPlace: vi.fn(), onChangeShot: vi.fn(),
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
it('shows the dials once there is a camera', () => {
  const html = render(film({ camera: { shotType: 'MS', lensFocalLength: '35mm', cameraMovement: 'static' } }));
  for (const text of ['How close', 'Which side', 'How high', 'Movement', 'People', 'Light', 'Compare', 'Camera 1', 'Approve, go to the frame', 'More for this camera']) expect(html).toContain(text);
});
it('names every stop of a dial and reads the chosen one out', () => {
  const html = renderToStaticMarkup(createElement(Dial, { label: 'How high', value: 'eye', stops: [['low', 'Low'], ['eye', 'Eye level']], onChange: vi.fn() }));
  expect(html).toContain('aria-valuetext="Eye level"');
  expect(html.match(/aria-pressed="true"[^>]*>([^<]*)</)?.[1]).toBe('Eye level');
});
