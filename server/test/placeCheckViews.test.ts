import { describe, expect, it } from 'vitest';
import type { PlacePlanObject } from '../src/domain/placePlan.js';
import { saveBuiltPlace } from '../src/services/builtPlaces.js';
import { checkDrawnCameras } from '../src/services/placeBuild/checkViews.js';
import type { ShotCamera } from '../src/services/projectService.js';
import { makePlacePlan } from './helpers/placeProject.js';
import { area, behind, box, filmed } from './helpers/setCameras.js';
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
});
