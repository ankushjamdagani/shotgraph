import { shotCameraOf } from '../src/domain/shotCameras.js';
import { cameraOf, oneCamera } from './helpers/cameras.js';
import { describe, expect, it } from 'vitest';
import type { PlacePlan } from '../src/domain/placePlan.js';
import { inferPerformerBody, shotBuiltPlace, stageShotInPlace } from '../src/domain/placeStaging.js';
import { checkPlan } from '../src/services/placePlan/check.js';
import { rehearsalChange } from '../src/domain/shotRehearsal.js';
import { resolveRehearsalContext } from '../src/services/rehearsalContext.js';
import { makeProject, makePlacePlan } from './helpers/placeProject.js';

describe('placeStaging', () => {
  it('stages a shot with feet-to-centres, 0..1 times, aspect-based fov, added/hidden performers, and <= 12 keys', () => {
    const project = makeProject();
    const scene = project.nodes['scene-1'];
    const previs = project.nodes['previs-1'];
    const plan = scene.shotList![0];
    const placePlan = makePlacePlan();

    const result = stageShotInPlace({
      project,
      scene,
      previs,
      plan,
      placeId: 'place-1',
      placePlan,
    });

    expect(result.status).toBe('staged');
    if (result.status !== 'staged') return;

    // Camera path: 2 keys -> easing 'smooth', times 0 and 1, fov with 36 mm across a 2.39 frame
    expect(result.path.easing).toBe('smooth');
    expect(result.path.keys).toHaveLength(2);
    expect(result.path.keys[0].at).toBe(0);
    expect(result.path.keys[1].at).toBe(1);
    expect(result.path.keys[0].fov).toBeCloseTo((2 * Math.atan(18 / (2.39 * 35)) * 180) / Math.PI, 5);
    expect(result.path.keys[1].fov).toBeCloseTo((2 * Math.atan(18 / (2.39 * 50)) * 180) / Math.PI, 5);

    // Performers in layout
    expect(result.changes.hideSet).toBe(true);
    expect(result.changes.hidden).toEqual(['extra-id']);

    const alice = result.layout.objects.find((o) => o.name === 'Alice');
    expect(alice).toBeDefined();
    expect(alice?.subjectId).toBe('char-1');
    expect(alice?.size).toEqual([0.48, 1.6, 0.36]); // depth capped at 0.36 (1.6 * 0.3 = 0.48)
    expect(alice?.motion).toHaveLength(12); // downsampled from 15
    expect(alice?.motion?.[0].at).toBe(0);
    expect(alice?.motion?.[11].at).toBe(1);
    expect(alice?.motion?.[0].position).toEqual([0, 0.8, 0]); // feet 0 + height/2 (0.8)
    expect(alice?.motion?.[11].position).toEqual([14, 0.8, 0]); // kept last key
    expect(alice?.motion?.[0].facingDeg).toBeCloseTo(90, 3); // moving along +X

    const bob = result.layout.objects.find((o) => o.name === 'Bob');
    expect(bob).toBeDefined();
    expect(bob?.size[1]).toBe(1.85);
    expect(bob?.position).toEqual([3, 0.5 + 1.85 / 2, -2]); // feet 0.5 + 0.925
    expect(bob?.motion).toBeUndefined();
    // Facing toward camera's first key [0, 1.6, 8] from [3, ..., -2]: dx = -3, dz = 10
    expect(bob?.facingDeg).toBeCloseTo((Math.atan2(-3, 10) * 180) / Math.PI, 4);
  });

  it('respects skip rules and replace option', () => {
    const project = makeProject();
    const scene = project.nodes['scene-1'];
    const previs = project.nodes['previs-1'];
    const plan = scene.shotList![0];
    const placePlan = makePlacePlan();

    previs.previsShots!['shot-1'] = oneCamera({ stagedIn: { placeId: 'place-1', versionId: 'v1' } });
    expect(stageShotInPlace({ project, scene, previs, plan, placeId: 'place-1', placePlan })).toEqual({
      status: 'skipped',
      reason: 'camera.placed',
    });

    previs.previsShots!['shot-1'] = oneCamera({ camera: { path: { easing: 'linear', keys: [{ at: 0, position: [0, 1, 2], target: [0, 1, 0], fov: 45 }] } } });
    expect(stageShotInPlace({ project, scene, previs, plan, placeId: 'place-1', placePlan })).toEqual({
      status: 'skipped',
      reason: 'camera.custom',
    });

    previs.previsShots!['shot-1'] = oneCamera({ approvedRehearsal: { id: 'reh-1' } as never });
    expect(stageShotInPlace({ project, scene, previs, plan, placeId: 'place-1', placePlan })).toEqual({
      status: 'skipped',
      reason: 'camera.approved',
    });

    const replaced = stageShotInPlace({ project, scene, previs, plan, placeId: 'place-1', placePlan, replace: true });
    expect(replaced.status).toBe('staged');
  });

  it('adds builtPlace to rehearsalContext when staged and invalidates rehearsalChange on version bump, unlink, or replace', () => {
    const project = makeProject();
    const scene = project.nodes['scene-1'];
    const previs = project.nodes['previs-1'];
    const plan = scene.shotList![0];

    // Ordinary shot: builtPlace is omitted
    const ordinaryContext = resolveRehearsalContext(project, scene, plan, '2.39:1', previs);
    expect('builtPlace' in ordinaryContext).toBe(false);

    // Staged shot: builtPlace is included
    previs.previsShots!['shot-1'] = oneCamera({
      stagedIn: { placeId: 'place-1', versionId: 'v1' },
      plannedDurationSec: 4,
      camera: { cameraMovement: 'static', lensFocalLength: '35mm Prime', aperture: 'f/2.8' },
    });
    expect(shotBuiltPlace(project, previs, plan)).toEqual({ placeId: 'place-1', versionId: 'v1' });
    const stagedContext = resolveRehearsalContext(project, scene, plan, '2.39:1', previs);
    expect(stagedContext.builtPlace).toEqual({ placeId: 'place-1', versionId: 'v1' });

    previs.previsShots!['shot-1'].approved = 'cam_1';
    cameraOf(previs.previsShots!['shot-1']).approvedRehearsal = {
      id: 'reh-1',
      durationSec: 4,
      aspectRatio: '2.39:1',
      fps: 24,
      detailLevel: 'look',
      camera: { cameraMovement: 'static', lensFocalLength: '35mm Prime', aperture: 'f/2.8' },
      ownCamera: { cameraMovement: 'static', lensFocalLength: '35mm Prime', aperture: 'f/2.8' },
      blocking: previs.previsBlocking,
      context: stagedContext,
    };
    expect(rehearsalChange(project, previs, 'shot-1')).toBe('current');

    // New version of place -> out of date ('scene')
    project.builtPlaces!['place-1'].versionId = 'v2';
    expect(rehearsalChange(project, previs, 'shot-1')).toBe('scene');
    project.builtPlaces!['place-1'].versionId = 'v1';
    expect(rehearsalChange(project, previs, 'shot-1')).toBe('current');

    // Unlink -> out of date ('scene')
    delete project.assets!['loc-1'].builtPlaceId;
    expect(rehearsalChange(project, previs, 'shot-1')).toBe('scene');
    project.assets!['loc-1'].builtPlaceId = 'place-1';
    expect(rehearsalChange(project, previs, 'shot-1')).toBe('current');

    // Replace with another place -> out of date ('scene')
    project.builtPlaces!['place-2'] = { ...project.builtPlaces!['place-1'], id: 'place-2' };
    project.assets!['loc-1'].builtPlaceId = 'place-2';
    expect(rehearsalChange(project, previs, 'shot-1')).toBe('scene');
  });

  it('a camera counts only at the location it was made for, and again when the shot returns', () => {
    const project = makeProject();
    const scene = project.nodes['scene-1'];
    const previs = project.nodes['previs-1'];
    const plan = scene.shotList!.find((p) => p.id === 'shot-1')!;
    previs.previsShots!['shot-1'] = oneCamera({ locationId: 'loc-1', stagedIn: { placeId: 'place-1', versionId: 'v1' } });
    expect(shotCameraOf(project, previs, 'shot-1')?.id).toBe('cam_1');
    plan.locationId = 'loc-other';
    expect(shotCameraOf(project, previs, 'shot-1')).toBeUndefined();
    delete plan.locationId;
    expect(shotCameraOf(project, previs, 'shot-1')?.id).toBe('cam_1');
  });

  it('infers four_legs only for whole words from the animal word list', () => {
    for (const animal of ['Mouse', 'mice', 'kitten', 'Kittens', 'dog', 'puppies', 'fox', 'foxes', 'wolf', 'wolves', 'deer', 'sheep', 'squirrel']) {
      expect(inferPerformerBody(animal)).toBe('four_legs');
    }
    for (const person of ['Catherine', 'Foxglove Lane', 'Mara', 'Doggett', 'Bearingsmith']) {
      expect(inferPerformerBody(person)).toBe('person');
    }
  });

  it('copies body and stance when staging, gives explicit body priority, and accepts old plans', () => {
    const project = makeProject();
    const scene = project.nodes['scene-1'];
    const previs = project.nodes['previs-1'];
    const placePlan: PlacePlan = {
      ...makePlacePlan(),
      performers: [
        { name: 'Alice', height: 1.6, body: 'person' },
        { name: 'Kitten', height: 0.2 },
        { name: 'Mouse', height: 1.7, body: 'person' },
      ],
      shots: [
        {
          id: 'shot-1',
          why: 'Boy kneels to stroke kitten',
          camera: [{ t: 0, position: [0, 1.2, 4], target: [0, 0.5, 0], mm: 35 }],
          marks: [
            {
              name: 'Alice',
              main: true,
              keys: [
                { t: 0, position: [0, 0, 0], stance: 'stand' },
                { t: 2, position: [0, 0, 0], stance: 'kneel' },
              ],
            },
            {
              name: 'Kitten',
              keys: [{ t: 0, position: [0.5, 0, 0], stance: 'sit' }],
            },
            {
              name: 'Mouse',
              keys: [{ t: 0, position: [-0.5, 0, 0] }],
            },
          ],
        },
      ],
    };

    const result = stageShotInPlace({
      project,
      scene,
      previs,
      plan: scene.shotList![0],
      placeId: 'place-1',
      placePlan,
      replace: true,
    });
    expect(result.status).toBe('staged');
    if (result.status !== 'staged') return;

    const alice = result.layout.objects.find((o) => o.name === 'Alice')!;
    expect(alice.body).toBe('person');
    expect(alice.motion?.[0].stance).toBe('stand');
    expect(alice.motion?.[1].stance).toBe('kneel');

    const kitten = result.layout.objects.find((o) => o.name === 'Kitten')!;
    expect(kitten.body).toBe('four_legs');
    expect(kitten.stance).toBe('sit');
    expect(kitten.size[0]).toBeCloseTo(0.2 * 0.6, 4);
    expect(kitten.size[1]).toBe(0.2);
    expect(kitten.size[2]).toBeCloseTo(0.2 * 1.4, 4);

    // Staged earlier as a small person: it gets an animal's proportions, and keeps a size chosen for an animal.
    const restage = (body: 'four_legs' | undefined) => {
      const before = { ...kitten, body, size: [0.06, 0.2, 0.05] as [number, number, number] };
      const again = stageShotInPlace({
        project, scene, plan: scene.shotList![0], placeId: 'place-1', placePlan, replace: true,
        previs: { ...previs, previsBlocking: { objects: [before] } },
      });
      return again.status === 'staged' ? again.layout.objects.find((o) => o.name === 'Kitten')!.size : undefined;
    };
    expect(restage(undefined)).toEqual(kitten.size);
    expect(restage('four_legs')).toEqual([0.06, 0.2, 0.05]);

    // Explicit body on Mouse wins over name inference
    const mouse = result.layout.objects.find((o) => o.name === 'Mouse')!;
    expect(mouse.body).toBe('person');

    // Old saved plan without body or stance stays valid
    const oldPlan = makePlacePlan();
    const problems = checkPlan({
      places: [{ name: 'Copperleaf Close' }],
      scenes: [{ shots: [{ id: 'shot-1', duration: 4, shotType: 'MS', lens: '35mm' }] }],
    }, oldPlan);
    expect(problems.filter((p) => /unknown key|body|stance/i.test(p.message))).toEqual([]);
  });
});
