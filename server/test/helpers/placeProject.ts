import type { PlacePlan } from '../../src/domain/placePlan.js';
import type { FilmProject, VersionNode } from '../../src/services/projectService.js';

export function makeProject(): FilmProject {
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

export function makePlacePlan(): PlacePlan {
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

export function placeProject() {
  const project = makeProject();
  const scene = project.nodes['scene-1'];
  const previs = project.nodes['previs-1'];
  const plan = scene.shotList![0];
  const set = { placeId: 'place-1', versionId: 'v1', plan: makePlacePlan() };
  return { project, scene, previs, plan, set };
}
