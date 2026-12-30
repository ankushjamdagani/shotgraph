import fs from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { placeFiles } from '../src/domain/builtPlace.js';
import type { PlacePlanObject } from '../src/domain/placePlan.js';
import { setChanges, setChangeSentence } from '../src/domain/setChanges.js';
import { planFacts } from '../src/domain/shotCameras.js';
import type { CameraRecheck } from '../src/services/recheckCameras.js';
import type { FilmProject } from '../src/services/projectService.js';
import { film, useApp } from './helpers/undoFilm.js';
import { makePlacePlan } from './helpers/placeProject.js';
import { addSet, nextVersion, writeSetPlan } from './helpers/setForFilm.js';

useApp();

const SCENE = 'node_scene_1', PREVIS = 'node_previs_1';
const box = (id: string, center: [number, number, number], size: [number, number, number] = [4, 3, 0.2], more: Partial<PlacePlanObject> = {}): PlacePlanObject =>
  ({ id, what: id, center, size, turn: 0, solid: true, part: 'room', ...more });
/** Mara stands at 0 and is filmed from z = 5, so this wall is behind the camera. */
const behind = box('wall', [0, 1.5, 9]);
const area = { min: [-20, -20] as [number, number], max: [20, 20] as [number, number] };

/** The sample film with some of its shots in a 3D set, each with an approved camera that looks at Mara. */
async function filmed(shots = 1, objects = [behind]) {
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
      }] };
    }
  });
  await writeSetPlan(sample.projectRoot, { objects, area });
  const at = (planId: string) => `/nodes/${PREVIS}/shots/${planId}`;
  const approve = async (planId: string) => {
    const response = await sample.me.send('POST', `${at(planId)}/cameras/cam_${planId}/approve`, {});
    expect(response.statusCode, response.body).toBe(200);
  };
  for (const planId of planIds) await approve(planId);
  return {
    ...sample, planIds, approve,
    version: async (id: string, objects: PlacePlanObject[], kind: 'plan' | 'detail' = 'plan', change?: (project: FilmProject) => void) => {
      await writeSetPlan(sample.projectRoot, { objects, area }, id);
      await sample.change((project) => { nextVersion(project, id, kind); change?.(project); });
    },
    list: async () => (await sample.get('/built-places/place-1/cameras')) as { versionId: string; changes: string; cameras: CameraRecheck[] },
    fits: async () => ((await sample.get('/built-places/place-1/cameras')) as { cameras: CameraRecheck[] }).cameras.map(({ fit }) => fit.fit),
    keepAll: (versionId: string, cameras = planIds.map((id) => `cam_${id}`)) => sample.me.send('POST', '/built-places/place-1/keep-cameras', { versionId, cameras }),
    keep: (planId = planIds[0]) => sample.me.send('POST', `${at(planId)}/cameras/cam_${planId}/keep`, {}),
  };
}

describe('what a change of the set means for a camera', () => {
  it('fits when only something behind the camera moved, and Keep accepts that in one step', async () => {
    const { version, list, keepAll, me, load } = await filmed(2);
    expect((await list()).cameras).toEqual([]);
    await version('v2', [box('wall', [0, 1.5, 11])]);
    expect(await list()).toMatchObject({ versionId: 'v2', changes: 'The wall moved.', cameras: [{ from: 'v1', fit: { fit: 'fits' } }, { fit: { fit: 'fits' } }] });
    expect((await keepAll('v1')).statusCode).toBe(422);
    const kept = await keepAll('v2');
    expect(kept.statusCode, kept.body).toBe(200);
    expect(kept.json().kept).toHaveLength(2);
    expect((await list()).cameras).toEqual([]);
    expect((await me.step('undo')).statusCode).toBe(200);
    expect((await list()).cameras).toHaveLength(2);
    expect(JSON.stringify(await load())).not.toContain('keptIn');
  });

  it('names what moved in the picture, and neither Keep accepts it', async () => {
    const { version, list, keepAll, keep } = await filmed();
    await version('v2', [box('wall', [0, 1.5, -3])]);
    expect((await list()).cameras[0].fit).toEqual({ fit: 'changed', seen: [{ id: 'wall', how: 'moved' }] });
    expect((await keepAll('v2')).statusCode).toBe(422);
    const one = await keep();
    expect(one.statusCode).toBe(422);
    expect(one.json().error).toBe('The 3D set changed. In its picture: the wall moved. Look at it and approve it again.');
  });

  it('sees a thing that stood in the picture and is gone', async () => {
    const { version, list } = await filmed(1, [behind, box('lamp', [1, 1, -2], [0.2, 2, 0.2])]);
    await version('v2', [behind]);
    expect((await list()).cameras[0].fit).toEqual({ fit: 'changed', seen: [{ id: 'lamp', how: 'removed' }] });
  });

  it('is blocked by a wall across the view, and by one around the camera', async () => {
    const { version, list, keepAll, keep } = await filmed();
    await version('v2', [box('wall', [0, 1.5, 2])]);
    expect((await list()).cameras[0].fit).toMatchObject({ fit: 'blocked', problems: [{ code: 'lead.hidden', what: 'wall' }] });
    await version('v3', [box('wall', [0, 1.5, 5])]);
    expect((await list()).cameras[0].fit).toMatchObject({ fit: 'blocked', problems: expect.arrayContaining([expect.objectContaining({ code: 'camera.in_solid' })]) });
    expect((await keepAll('v3')).statusCode).toBe(422);
    expect((await keep()).statusCode).toBe(422);
  });

  it('does not accept more than the set: a camera whose shot changed as well is left out', async () => {
    const { version, list, keepAll, keep, planIds } = await filmed(2);
    await version('v2', [box('wall', [0, 1.5, 11])], 'plan', (project) => { project.nodes[SCENE].shotList!.find(({ id }) => id === planIds[0])!.action = 'Mara sits down.'; });
    const { cameras } = await list();
    expect(cameras.map(({ fit }) => fit.fit)).toEqual(['also_changed', 'fits']);
    expect((await keepAll('v2')).json().kept).toEqual([`cam_${planIds[1]}`]);
    // On its own screen the user sees both changes, and may keep it there.
    expect((await keep()).statusCode).toBe(200);
    expect((await list()).cameras).toEqual([]);
  });

  it('asks for a place in the set for a camera made without it', async () => {
    const { change, list, planIds, keep } = await filmed();
    await change((project) => { delete project.nodes[PREVIS].previsShots![planIds[0]].cameras[0].stagedIn; });
    expect((await list()).cameras[0].fit).toEqual({ fit: 'made_without_set' });
    expect((await keep()).statusCode).toBe(422);
  });

  it('compares every camera with the version it was last looked at in', async () => {
    const { version, list, keepAll, approve, planIds } = await filmed(3);
    const [one, two, three] = planIds;
    await version('v2', [box('wall', [0, 1.5, -3])]);
    await approve(two);
    await version('v3', [box('wall', [0, 1.5, -3]), box('bin', [0, 0.5, 14], [1, 1, 1])]);
    await approve(three);
    const byShot = Object.fromEntries((await list()).cameras.map(({ planId, from, fit }) => [planId, [from, fit.fit]]));
    expect(byShot).toEqual({ [one]: ['v1', 'changed'], [two]: ['v2', 'fits'] });
    await keepAll('v3');
    await version('v4', [box('wall', [0, 1.5, -3]), box('bin', [0, 0.5, 16], [1, 1, 1])]);
    expect(Object.fromEntries((await list()).cameras.map(({ planId, from, fit }) => [planId, [from, fit.fit]])))
      .toEqual({ [one]: ['v1', 'changed'], [two]: ['v3', 'fits'], [three]: ['v3', 'fits'] });
  });

  it('leaves a camera in a detailed set unchecked until its real shapes were looked at', async () => {
    const { version, list, keepAll, keep, load, projectRoot, planIds } = await filmed();
    await version('v2', [behind], 'detail');
    expect((await list()).cameras[0].fit).toEqual({ fit: 'unchecked' });
    expect((await keepAll('v2')).statusCode).toBe(422);
    expect((await keep()).statusCode).toBe(422);
    const approval = (await load()).nodes[PREVIS].previsShots![planIds[0]].cameras[0].approvedRehearsal!.id;
    const answers = (problems: object[]) => fs.writeFile(path.join(projectRoot, placeFiles('place-1', 'v2').cameras), JSON.stringify({ [approval]: problems }));
    await answers([{ severity: 'warn', code: 'lead.hidden', who: 'Mara', what: 'awning' }]);
    expect((await list()).cameras[0].fit).toMatchObject({ fit: 'blocked', problems: [{ what: 'awning' }] });
    await answers([]);
    expect((await list()).cameras[0].fit).toEqual({ fit: 'fits' });
    expect((await keepAll('v2')).statusCode).toBe(200);
  });
});

describe('what changed between two plans', () => {
  const plan = (...objects: PlacePlanObject[]) => ({ ...makePlacePlan(), objects });
  it('compares to a millimetre and a tenth of a degree', () => {
    const wall = box('wall', [0, 1.5, 0]);
    expect(setChanges(plan(wall), plan(box('wall', [0.0005, 1.5, 0], undefined, { turn: 359.95 })))).toEqual([]);
    expect(setChanges(plan(wall), plan(box('wall', [0.002, 1.5, 0])))).toEqual([{ id: 'wall', how: 'moved' }]);
    expect(setChanges(plan(wall), plan(box('wall', [0, 1.5, 0], [4, 3, 0.3])))).toEqual([{ id: 'wall', how: 'resized' }]);
    expect(setChanges(plan(wall), plan(box('wall', [0, 1.5, 0], undefined, { turn: 1 })))).toEqual([{ id: 'wall', how: 'turned' }]);
  });
  it('says it in a sentence', () => {
    expect(setChangeSentence([{ id: 'cabin-door', how: 'moved' }, { id: 'bench', how: 'added' }])).toBe('The cabin door moved and a bench was added.');
    expect(setChangeSentence(['a', 'b', 'c'].map((id) => ({ id, how: 'added' as const })))).toBe('3 things were added.');
  });
});
