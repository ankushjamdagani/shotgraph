import { expect } from 'vitest';
import type { PlacePlanObject } from '../../src/domain/placePlan.js';
import { setCameraKey } from '../../src/domain/setCameras.js';
import { planFacts } from '../../src/domain/shotCameras.js';
import type { CameraRecheck } from '../../src/services/recheckCameras.js';
import type { FilmProject, ShotCamera } from '../../src/services/projectService.js';
import { addSet, nextVersion, writeSetPlan } from './setForFilm.js';
import { film } from './undoFilm.js';

export const SCENE = 'node_scene_1', PREVIS = 'node_previs_1';
export const box = (id: string, center: [number, number, number], size: [number, number, number] = [4, 3, 0.2], more: Partial<PlacePlanObject> = {}): PlacePlanObject =>
  ({ id, what: id, center, size, turn: 0, solid: true, part: 'room', ...more });
/** Mara stands at 0 and is filmed from z = 5, so this wall is behind the camera. */
export const behind = box('wall', [0, 1.5, 9]);
export const area = { min: [-20, -20] as [number, number], max: [20, 20] as [number, number] };

/** The sample film with some of its shots in a 3D set, each with an approved camera that looks at Mara. */
export async function filmed(shots = 1, objects = [behind], camera: Partial<ShotCamera> = {}) {
  const sample = await film();
  const planIds = Array.from({ length: shots }, (_, i) => `in-set-${i + 1}`);
  await sample.change((project) => {
    addSet(project);
    const scene = project.nodes[SCENE], previs = project.nodes[PREVIS];
    const [first] = scene.shotList!;
    for (const planId of planIds) {
      const plan = structuredClone({ ...first, id: planId });
      scene.shotList!.push(plan);
      Object.assign(plan, { locationId: 'yard', noCamera: undefined, shotType: 'MS', movement: 'Static' });
      previs.previsShots![planId] = { lastNumber: 1, inUse: `cam_${planId}`, cameras: [{
        id: `cam_${planId}`, number: 1, locationId: 'yard', stagedIn: { placeId: 'place-1', versionId: 'v1' }, madeFor: planFacts(plan), plannedDurationSec: 4,
        changes: { added: [{ id: 'mara', name: 'Mara', kind: 'actor', shape: 'cylinder', color: '#75869b', size: [0.5, 1.7, 0.36], position: [0, 0.85, 0], facingDeg: 0 }], camera: { subjects: ['Mara'], angle: 'eye', side: 'front' } },
        camera: { cameraMovement: 'static', lensFocalLength: '35mm Prime', path: { easing: 'linear', keys: [{ at: 0, position: [0, 1.5, 5], target: [0, 1, 0], fov: 35 }] } } as never,
        ...camera,
      }] };
    }
  });
  await writeSetPlan(sample.projectRoot, { objects, area });
  const keyOf = (planId: string) => setCameraKey({ previsId: PREVIS, planId, cameraId: `cam_${planId}` });
  const at = (planId: string) => `/nodes/${PREVIS}/shots/${planId}`;
  const approve = async (planId: string) => {
    const response = await sample.me.send('POST', `${at(planId)}/cameras/cam_${planId}/approve`, {});
    expect(response.statusCode, response.body).toBe(200);
  };
  for (const planId of planIds) await approve(planId);
  return {
    ...sample, planIds, approve, keyOf,
    version: async (id: string, objects: PlacePlanObject[], kind: 'plan' | 'detail' = 'plan', change?: (project: FilmProject) => void) => {
      await writeSetPlan(sample.projectRoot, { objects, area }, id);
      await sample.change((project) => { nextVersion(project, id, kind); change?.(project); });
    },
    list: async () => (await sample.get('/built-places/place-1/cameras')) as { versionId: string; changes: string; cameras: CameraRecheck[] },
    fits: async () => ((await sample.get('/built-places/place-1/cameras')) as { cameras: CameraRecheck[] }).cameras.map(({ fit }) => fit.fit),
    keepAll: (versionId: string, cameras = planIds.map(keyOf)) => sample.me.send('POST', '/built-places/place-1/keep-cameras', { versionId, cameras }),
    keep: (planId = planIds[0]) => sample.me.send('POST', `${at(planId)}/cameras/cam_${planId}/keep`, {}),
  };
}
