import { describe, expect, it } from 'vitest';
import type { PlacePlanObject } from '../src/domain/placePlan.js';
import { saveBuiltPlace } from '../src/services/builtPlaces.js';
import { checkDrawnCameras } from '../src/services/placeBuild/checkViews.js';
import type { ShotCamera } from '../src/services/projectService.js';
import { makePlacePlan } from './helpers/placeProject.js';
import { area, behind, box, filmed, PREVIS } from './helpers/setCameras.js';
import { useApp } from './helpers/undoFilm.js';

useApp();

type Point = [number, number, number];
const drawn = (id: string, at: Point, size: Point, extra: object[] = []) => ({
  id, type: 'group', children: [{ id: `${id}-body`, type: 'box', at, size, material: 'plain' }, ...extra],
});
const piece = (id: string, at: Point, size: Point, material = 'plain') => ({ id, type: 'box', at, size, material });

/** Builds a detailed version of the set out of these shapes and leaves its cameras to the check. */
async function detailed(film: Awaited<ReturnType<typeof filmed>>, objects: PlacePlanObject[], nodes: object[]) {
  await saveBuiltPlace(await film.load(), {
    name: 'Yard', placeId: 'place-1', kind: 'detail', assetIds: ['yard'],
    source: { seed: 1, materials: { plain: { type: 'paint', color: '#8c5a3c' }, pane: { type: 'glass', opacity: 0.2 } }, components: {}, nodes: [drawn('ground', [0, -0.1, 0], [40, 0.2, 40]), ...nodes] },
    views: { ids: [], scouts: { wide: { position: [0, 3, 12], target: [0, 1, 0], mm: 35 } }, track: [{ t: 0, position: [0, 3, 12], target: [0, 1, 0], mm: 35 }], trackTimes: [0], still: 'wide' },
    planData: { input: { places: [], scenes: [] }, plan: { ...makePlacePlan(), objects, area } },
  });
  expect(await film.fits()).toEqual(['unchecked']);
  const response = await film.me.send('POST', '/built-places/place-1/check-cameras', {});
  expect(response.statusCode, response.body).toBe(200);
  return response.json().cameras[0].fit;
}

const path = (...keys: Array<[number, Point]>): Partial<ShotCamera> => ({
  camera: { cameraMovement: 'static', lensFocalLength: '35mm Prime', path: { easing: 'linear', keys: keys.map(([at, position]) => ({ at, position, target: [0, 1, 0], fov: 35 })) } } as never,
});

describe('a camera held against the real shapes of a set', () => {
  it('fits when nothing is in the way, glass included, and keeps its answer', async () => {
    const film = await filmed();
    expect(await detailed(film, [behind], [drawn('wall', [0, 1.5, 9], [4, 3, 0.2], [piece('pane', [0, 1.5, 2.5], [3, 3, 0.02], 'pane')])])).toEqual({ fit: 'fits' });
    expect(await film.fits()).toEqual(['fits']);
    let looked = false;
    await checkDrawnCameras(await film.load(), 'place-1', { look: async () => { looked = true; return []; } });
    expect(looked).toBe(false);
  }, 60_000);

  it('finds a detail that hides a person whom the planned boxes did not hide', async () => {
    const shop = box('shop', [3, 1.5, 9], [2, 3, 1]);
    const fit = await detailed(await filmed(1, [shop]), [shop], [drawn('shop', [3, 1.5, 9], [2, 3, 1], [piece('awning', [0, 1.3, 2.5], [2, 1.6, 0.05])])]);
    expect(fit).toEqual({ fit: 'blocked', problems: [{ severity: 'warn', code: 'lead.hidden', who: 'Mara', what: 'shop', atSec: 0 }] });
  }, 60_000);

  it('finds a camera deep inside a thick shape, far from its surface', async () => {
    const fit = await detailed(await filmed(), [behind], [drawn('wall', [0, 1.5, 9], [4, 3, 0.2], [piece('rock', [0, 1.5, 7], [7, 7, 7])])]);
    expect(fit.problems[0]).toMatchObject({ severity: 'block', code: 'camera.in_solid', what: 'wall', atSec: 0 });
  }, 60_000);

  it('finds a camera that goes into a wall and back between two moments', async () => {
    const dip = path([0, [0, 1.5, 5]], [0.49, [0, 1.5, 5]], [0.5, [2.2, 1.5, 5]], [0.51, [0, 1.5, 5]], [1, [0, 1.5, 5]]);
    const fit = await detailed(await filmed(1, [behind], dip), [behind], [drawn('wall', [0, 1.5, 9], [4, 3, 0.2], [piece('post', [2, 1.5, 5], [0.1, 3, 0.4])])]);
    expect(fit.problems).toEqual([expect.objectContaining({ code: 'camera.in_solid', atSec: 2 })]);
  }, 60_000);

  it('refuses to approve a camera inside a detail, until it was moved', async () => {
    const film = await filmed();
    await detailed(film, [behind], [drawn('wall', [0, 1.5, 9], [4, 3, 0.2], [piece('awning', [0, 1.5, 5], [1, 1, 1])])]);
    const url = `/nodes/${PREVIS}/shots/${film.planIds[0]}/cameras/cam_${film.planIds[0]}/approve`;
    const refused = await film.me.send('POST', url, {});
    expect(refused.statusCode, refused.body).toBe(422);
    expect(refused.json().reasons[0]).toContain('inside or goes through the wall');
    await film.change((project) => { project.nodes[PREVIS].previsShots![film.planIds[0]].cameras[0].camera!.path!.keys[0].position = [0, 1.5, 4]; });
    const approved = await film.me.send('POST', url, {});
    expect(approved.statusCode, approved.body).toBe(200);
  }, 60_000);

  it('warns of a trunk inside a crown one may pass', async () => {
    const tree = box('tree', [0, 1.5, 5], [6, 3, 1], { solid: false });
    const fit = await detailed(await filmed(1, [tree]), [tree], [drawn('tree', [0, 1.5, 5], [0.4, 3, 0.4])]);
    expect(fit.problems[0]).toMatchObject({ severity: 'warn', code: 'camera.in_solid', what: 'tree' });
  }, 60_000);

  it('asks for a look when a part in the picture was built anew, and not when it is behind the camera', async () => {
    const shop = box('shop', [0, 1.5, -3]);
    const build = (front: number, back: number) => [drawn('shop', [0, 1.5, -3], [4, front, 0.2]), drawn('wall', [0, 1.5, 9], [4, back, 0.2])];
    const film = await filmed(1, [shop, behind]);
    expect(await detailed(film, [shop, behind], build(3, 3))).toEqual({ fit: 'fits' });
    await film.approve(film.planIds[0]);
    expect(await detailed(film, [shop, behind], build(3, 2.9))).toEqual({ fit: 'fits' });
    await film.approve(film.planIds[0]);
    expect(await detailed(film, [shop, behind], build(2.9, 2.9))).toEqual({ fit: 'changed', seen: [{ id: 'shop', how: 'redescribed' }] });
  }, 90_000);

  it('keeps a name the set was given while its new version was made', async () => {
    const film = await filmed();
    const before = await film.load();
    await film.change((project) => { project.builtPlaces!['place-1'].name = 'Old yard'; });
    await saveBuiltPlace(before, {
      name: before.builtPlaces!['place-1'].name, placeId: 'place-1', kind: 'detail', assetIds: ['yard'],
      source: { seed: 1, materials: { plain: { type: 'paint', color: '#8c5a3c' } }, components: {}, nodes: [drawn('ground', [0, -0.1, 0], [40, 0.2, 40])] },
      views: { ids: [], scouts: { wide: { position: [0, 3, 12], target: [0, 1, 0], mm: 35 } }, track: [{ t: 0, position: [0, 3, 12], target: [0, 1, 0], mm: 35 }], trackTimes: [0], still: 'wide' },
    });
    expect((await film.load()).builtPlaces!['place-1'].name).toBe('Old yard');
  }, 60_000);
});
