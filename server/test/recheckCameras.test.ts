import fs from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { placeFiles } from '../src/domain/builtPlace.js';
import type { PlacePlanObject } from '../src/domain/placePlan.js';
import { approvedCamerasAt, setCameraKey } from '../src/domain/setCameras.js';
import { cameraToCheck } from '../src/services/cameraApproval.js';
import { viewKey } from '../src/services/placeBuild/viewQuestion.js';
import { setChanges, setChangeSentence } from '../src/domain/setChanges.js';
import { useApp } from './helpers/undoFilm.js';
import { makePlacePlan } from './helpers/placeProject.js';
import { behind, box, filmed, PREVIS, SCENE } from './helpers/setCameras.js';

useApp();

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
    const { version, list, keepAll, keep, planIds, keyOf } = await filmed(2);
    await version('v2', [box('wall', [0, 1.5, 11])], 'plan', (project) => { project.nodes[SCENE].shotList!.find(({ id }) => id === planIds[0])!.action = 'Mara sits down.'; });
    const { cameras } = await list();
    expect(cameras.map(({ fit }) => fit.fit)).toEqual(['also_changed', 'fits']);
    expect((await keepAll('v2')).json().kept).toEqual([keyOf(planIds[1])]);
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
    const { version, list, keepAll, keep, load, change, projectRoot, planIds } = await filmed();
    await version('v2', [behind], 'detail');
    expect((await list()).cameras[0].fit).toEqual({ fit: 'unchecked' });
    expect((await keepAll('v2')).statusCode).toBe(422);
    expect((await keep()).statusCode).toBe(422);
    const target = async () => approvedCamerasAt(await load(), 'place-1').find(({ plan }) => plan.id === planIds[0])!;
    const approval = viewKey(cameraToCheck(await load(), await target())!);
    const answers = (problems: object[]) => fs.writeFile(path.join(projectRoot, placeFiles('place-1', 'v2').cameras), JSON.stringify({ [approval]: problems }));
    await answers([{ severity: 'warn', code: 'lead.hidden', who: 'Mara', what: 'awning' }]);
    expect((await list()).cameras[0].fit).toMatchObject({ fit: 'blocked', problems: [{ what: 'awning' }] });
    await answers([]);
    expect((await list()).cameras[0].fit).toEqual({ fit: 'fits' });
    // The same camera on another path was never looked at.
    await change((project) => { project.nodes[PREVIS].previsShots![planIds[0]].cameras[0].camera!.path!.keys[0].position = [0.5, 1.5, 5]; });
    expect(viewKey(cameraToCheck(await load(), await target())!)).not.toBe(approval);
    await change((project) => { project.nodes[PREVIS].previsShots![planIds[0]].cameras[0].camera!.path!.keys[0].position = [0, 1.5, 5]; });
    expect((await keepAll('v2')).statusCode).toBe(200);
  });

  it('keeps only the camera that fits when a copied Previs has one with the same id', async () => {
    const { version, list, keepAll, change, load, planIds: [planId], keyOf } = await filmed();
    await change((project) => {
      const copy = structuredClone(project.nodes[PREVIS]);
      copy.id = 'node_previs_copy';
      copy.previsShots![planId].cameras[0].camera!.path!.keys[0].position = [0, 1.5, 8];
      copy.previsShots![planId].cameras[0].approvedRehearsal!.id = 'copied';
      project.nodes[copy.id] = copy;
    });
    await version('v2', [box('wall', [0, 1.5, 8])]);
    expect((await list()).cameras.map(({ previsId, fit }) => [previsId, fit.fit])).toEqual([[PREVIS, 'fits'], ['node_previs_copy', 'blocked']]);
    const both = [keyOf(planId), setCameraKey({ previsId: 'node_previs_copy', planId, cameraId: `cam_${planId}` })];
    expect((await keepAll('v2', both)).json().kept).toEqual([keyOf(planId)]);
    expect(JSON.stringify((await load()).nodes.node_previs_copy)).not.toContain('keptIn');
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
  it('calls a thing what its description calls it, unless that goes on too long', () => {
    const added = (id: string, what: string) => setChangeSentence(setChanges(plan(), plan(box(id, [0, 1, 0], undefined, { what }))));
    expect(added('ladder.kitchen', 'step ladder, a folding beech ladder.')).toBe('A step ladder was added.');
    expect(added('yard.shed', 'An old shed')).toBe('An old shed was added.');
    expect(added('jar.oats', 'Glass preserving jar filled halfway with oats')).toBe('A glass preserving jar was added.');
    expect(added('bench.waiting', 'wooden bench of weathered honey-brown oak with a thick slab seat, facing the crossing')).toBe('A wooden bench was added.');
    expect(added('jar.oats', 'Very old chipped green enamel jar')).toBe('A jar oats was added.');
  });
  it('says it in a sentence', () => {
    expect(setChangeSentence([{ id: 'cabin-door', how: 'moved' }, { id: 'bench', how: 'added' }])).toBe('The cabin door moved and a bench was added.');
    expect(setChangeSentence(['a', 'b', 'c'].map((id) => ({ id, how: 'added' as const })))).toBe('3 things were added.');
  });
});
