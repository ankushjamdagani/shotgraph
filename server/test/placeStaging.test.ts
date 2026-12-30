import { shotCameraOf } from '../src/domain/shotCameras.js';
import { cameraOf, oneCamera } from './helpers/cameras.js';
import { describe, expect, it } from 'vitest';
import { inferPerformerBody, shotBuiltPlace } from '../src/domain/placeStaging.js';
import { shotLayout } from '../src/domain/shotSet.js';
import { rehearsalChange } from '../src/domain/shotRehearsal.js';
import { resolveRehearsalContext } from '../src/services/rehearsalContext.js';
import { makeProject } from './helpers/placeProject.js';

describe('placeStaging', () => {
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
      blocking: shotLayout(project, previs, scene.shotList, 'shot-1'),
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

});
