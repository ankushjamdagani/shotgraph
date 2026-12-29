import { describe, expect, it } from 'vitest';
import type { PlacePlan } from '../src/domain/placePlan.js';
import { inferPerformerBody, shotBuiltPlace, stageShotInPlace } from '../src/domain/placeStaging.js';
import { checkPlan } from '../src/services/placePlan/check.js';
import { rehearsalChange } from '../src/domain/shotRehearsal.js';
import { resolveRehearsalContext } from '../src/services/rehearsalContext.js';
import { moveShotPlaces } from '../src/services/shotPlace.js';
import type { FilmProject, VersionNode } from '../src/services/projectService.js';

function makeProject(): FilmProject {
  const placeId = 'place-1';
  const sceneId = 'scene-1';
  const previsId = 'previs-1';
  const locId = 'loc-1';
  const charId = 'char-1';

  return {
    id: 'proj-1',
    name: 'Test Film',
    aspectRatio: '16:9',
    fps: 24,
    revision: 1,
    scenes: [{ id: 's1', name: 'Scene 1' }],
    builtPlaces: {
      [placeId]: {
        id: placeId,
        name: 'Copperleaf Close',
        versionId: 'v1',
        versions: [{ id: 'v1', kind: 'plan', createdAt: '2026-01-01T00:00:00Z', cost: { draws: 1, triangles: 2, bytes: 3, lights: 1 } }],
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
    },
    assets: {
      [locId]: {
        id: locId,
        schemaVersion: 1,
        name: 'Copperleaf Close',
        category: 'environment',
        coreDescription: 'A quiet street',
        defaultVariantId: 'var-1',
        variants: [{ id: 'var-1', label: 'Default', angle: 'wide_plate', generation: { providerId: 'gemini', aspectRatio: '16:9' }, createdAt: '2026-01-01T00:00:00Z' }],
        builtPlaceId: placeId,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
      [charId]: {
        id: charId,
        schemaVersion: 1,
        name: 'Alice',
        category: 'character',
        coreDescription: 'Protagonist',
        defaultVariantId: 'var-2',
        variants: [{ id: 'var-2', label: 'Default', angle: 'portrait', generation: { providerId: 'gemini', aspectRatio: '3:4' }, createdAt: '2026-01-01T00:00:00Z' }],
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
    },
    nodes: {
      [sceneId]: {
        id: sceneId,
        stage: 'scene',
        title: 'Scene 1',
        parentId: null,
        keptLocationId: locId,
        artifacts: { metadata: { aspectRatio: '2.39:1' } },
        metadata: { createdAt: '2026-01-01T00:00:00Z', status: 'idle' },
        shotList: [
          { id: 'shot-1', label: 'Wide', action: 'Alice walks', cut: true, duration: 4 },
          { id: 'shot-2', label: 'Close', action: 'Bob reacts', cut: true, duration: 3 },
        ],
      } as unknown as VersionNode,
      [previsId]: {
        id: previsId,
        stage: 'previs',
        title: 'Previs',
        parentId: sceneId,
        previsBlocking: {
          objects: [
            { id: 'bob-id', name: 'Bob', kind: 'actor', shape: 'cylinder', color: '#75869b', position: [0, 0.9, 0], size: [0.5, 1.8, 0.35] },
            { id: 'extra-id', name: 'Extra', kind: 'actor', shape: 'cylinder', color: '#75869b', position: [2, 0.9, 0], size: [0.5, 1.8, 0.35] },
            { id: 'wall-id', name: 'Wall', kind: 'wall', shape: 'box', color: '#333333', position: [0, 1.5, -3], size: [6, 3, 0.2] },
          ],
        },
        previsShots: {},
        artifacts: {},
        metadata: { createdAt: '2026-01-01T00:00:00Z', status: 'idle' },
      } as unknown as VersionNode,
    },
  } as unknown as FilmProject;
}

function makePlacePlan(): PlacePlan {
  return {
    name: 'Copperleaf Close',
    period: 'modern',
    summary: 'Street',
    area: { min: [-20, -20], max: [20, 20] },
    objects: [],
    small: [],
    light: 'overcast',
    performers: [
      { name: 'Alice', height: 1.6 },
      { name: 'Bob', height: 1.85 },
    ],
    shots: [
      {
        id: 'shot-1',
        why: 'Establish',
        camera: [
          { t: 2, position: [0, 1.6, 8], target: [0, 1, 0], mm: 35 },
          { t: 6, position: [4, 1.6, 8], target: [2, 1, 0], mm: 50 },
        ],
        marks: [
          {
            name: 'Alice',
            keys: Array.from({ length: 15 }, (_, i) => ({ t: 2 + i, position: [i, 0, 0] as [number, number, number] })),
          },
          {
            name: 'Bob',
            keys: [{ t: 2, position: [3, 0.5, -2] }],
          },
        ],
      },
    ],
  };
}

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

    previs.previsShots!['shot-1'] = { stagedIn: 'place-1' };
    expect(stageShotInPlace({ project, scene, previs, plan, placeId: 'place-1', placePlan })).toEqual({
      status: 'skipped',
      reason: 'Already staged in a 3D place.',
    });

    previs.previsShots!['shot-1'] = { camera: { path: { easing: 'linear', keys: [{ at: 0, position: [0, 1, 2], target: [0, 1, 0], fov: 45 }] } } };
    expect(stageShotInPlace({ project, scene, previs, plan, placeId: 'place-1', placePlan })).toEqual({
      status: 'skipped',
      reason: 'Already has a custom camera path.',
    });

    previs.previsShots!['shot-1'] = { approvedRehearsal: { id: 'reh-1' } as never };
    expect(stageShotInPlace({ project, scene, previs, plan, placeId: 'place-1', placePlan })).toEqual({
      status: 'skipped',
      reason: 'Already has an approved rehearsal.',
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
    previs.previsShots!['shot-1'] = {
      stagedIn: 'place-1',
      plannedDurationSec: 4,
      camera: { cameraMovement: 'static', lensFocalLength: '35mm Prime', aperture: 'f/2.8' },
    };
    expect(shotBuiltPlace(project, previs, plan)).toEqual({ placeId: 'place-1', versionId: 'v1' });
    const stagedContext = resolveRehearsalContext(project, scene, plan, '2.39:1', previs);
    expect(stagedContext.builtPlace).toEqual({ placeId: 'place-1', versionId: 'v1' });

    previs.previsShots!['shot-1'].approvedRehearsal = {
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

  it('moveShotPlaces clears stagedIn and camera.path when moving to another location', () => {
    const project = makeProject();
    const scene = project.nodes['scene-1'];
    const previs = project.nodes['previs-1'];
    previs.previsShots!['shot-1'] = {
      stagedIn: 'place-1',
      camera: {
        cameraMovement: 'static',
        path: { easing: 'linear', keys: [{ at: 0, position: [0, 1, 2], target: [0, 1, 0], fov: 45 }] },
      },
    };
    const nextList = scene.shotList!.map((p) => (p.id === 'shot-1' ? { ...p, locationId: 'loc-other' } : p));
    moveShotPlaces(project, scene, nextList);

    expect(previs.previsShots!['shot-1'].stagedIn).toBeUndefined();
    expect(previs.previsShots!['shot-1'].camera?.path).toBeUndefined();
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
