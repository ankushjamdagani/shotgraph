import * as THREE from 'three';
// @ts-expect-error Plain browser JavaScript without types.
import { materialSignature } from '../places-runtime/mergeZone.js';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { projectAssetSchema } from '../src/domain/assets.js';
import {
  builtPlaceSchema,
  PLACE_BUDGET,
  placeFiles,
  zoneFile,
} from '../src/domain/builtPlace.js';
import { validateProject } from '../src/services/projectValidation.js';
import { CURRENT_PROJECT_SCHEMA_VERSION } from '../src/services/projectFormat.js';
import type { FilmProject } from '../src/services/projectService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SERVER_ROOT = path.resolve(__dirname, '..');

function makeMinimalProject(): FilmProject {
  const now = new Date().toISOString();
  return {
    id: 'proj_bp_domain',
    name: 'Built Place Domain Test',
    projectRoot: '/tmp/proj_bp_domain',
    schemaVersion: CURRENT_PROJECT_SCHEMA_VERSION,
    fps: 24,
    aspectRatio: '16:9',
    scenes: [],
    nodes: {},
    edges: {},
    timelines: {},
    styleMarkdown: '',
    styleTokens: {},
    assets: {
      loc1: projectAssetSchema.parse({
        id: 'loc1',
        name: 'Alley',
        category: 'environment',
        coreDescription: 'Wet alley',
        defaultVariantId: 'var1',
        variants: [{ id: 'var1', label: 'Default', angle: 'wide_plate', createdAt: now }],
        createdAt: now,
        updatedAt: now,
      }),
    },
    builtPlaces: {
      place_1: {
        id: 'place_1',
        name: 'Alley 3D',
        versionId: 'ver_1',
        versions: [
          {
            id: 'ver_1',
            kind: 'detail',
            createdAt: now,
            cost: { draws: 10, triangles: 200, bytes: 4096, lights: 1 },
          },
        ],
        createdAt: now,
        updatedAt: now,
      },
    },
  };
}

describe('builtPlace domain', () => {
  it('validates builtPlaceSchema and enforces strictness and versionId membership', () => {
    const now = new Date().toISOString();
    const valid = {
      id: 'place_abc',
      name: 'Diner',
      versionId: 'ver_1',
      versions: [
        {
          id: 'ver_1',
          kind: 'detail',
          createdAt: now,
          note: 'Initial bake',
          cost: { draws: 5, triangles: 120, bytes: 2048, lights: 1 },
        },
      ],
      createdAt: now,
      updatedAt: now,
    };
    expect(builtPlaceSchema.parse(valid)).toEqual(valid);

    expect(() =>
      builtPlaceSchema.parse({ ...valid, versionId: 'ver_missing' }),
    ).toThrow(/versionId/);

    expect(() =>
      builtPlaceSchema.parse({ ...valid, versions: [] }),
    ).toThrow();

    expect(() =>
      builtPlaceSchema.parse({ ...valid, extraField: 123 }),
    ).toThrow();

    expect(() =>
      builtPlaceSchema.parse({ ...valid, id: 'bad/id' }),
    ).toThrow();
  });

  it('builds deterministic project-relative paths and checks ids', () => {
    expect(PLACE_BUDGET).toEqual({
      draws: 1500,
      triangles: 2_500_000,
      bytes: 40_000_000,
      lights: 32,
    });

    expect(placeFiles('place_1', 'ver_2')).toEqual({
      manifest: 'assets/places/place_1/versions/ver_2/manifest.json',
      source: 'assets/places/place_1/versions/ver_2/source.json.gz',
      still: 'assets/places/place_1/versions/ver_2/still.jpg',
      plan: 'assets/places/place_1/versions/ver_2/plan.json.gz',
      cameras: 'assets/places/place_1/versions/ver_2/cameras.json',
    });

    const hash = 'a'.repeat(64);
    expect(zoneFile('place_1', hash)).toBe(`assets/places/place_1/zones/${hash}.glb.gz`);

    expect(() => placeFiles('../escape', 'ver_1')).toThrow();
    expect(() => placeFiles('place_1', 'ver/1')).toThrow();
    expect(() => zoneFile('place_1', 'bad.hash')).toThrow();
  });

  it('reports project validation errors for missing place or non-environment asset link', () => {
    const project = makeMinimalProject();
    project.assets!.loc1.builtPlaceId = 'place_1';
    expect(() => validateProject(project)).not.toThrow();

    const missingLink = makeMinimalProject();
    missingLink.assets!.loc1.builtPlaceId = 'place_missing';
    expect(() => validateProject(missingLink)).toThrow(/missing 3D set/i);

    const wrongCategory = makeMinimalProject();
    wrongCategory.assets!.loc1.category = 'prop';
    wrongCategory.assets!.loc1.builtPlaceId = 'place_1';
    expect(() => validateProject(wrongCategory)).toThrow(/environment/i);

    expect(() =>
      projectAssetSchema.parse({
        ...wrongCategory.assets!.loc1,
      }),
    ).toThrow(/environment/);
  });

  it('keeps builtPlace.ts and loadPlace.js browser safe', () => {
    const nodeBuiltinRe = /['"](node:|fs$|fs\/|path$|crypto$|child_process$|os$|stream$|url$|util$|zlib$|http$|https$|net$)/;
    const builtPlaceSrc = readFileSync(path.join(SERVER_ROOT, 'src/domain/builtPlace.ts'), 'utf8');
    expect(builtPlaceSrc).not.toMatch(nodeBuiltinRe);

    const loadPlaceSrc = readFileSync(path.join(SERVER_ROOT, 'places-runtime/loadPlace.js'), 'utf8');
    expect(loadPlaceSrc).not.toMatch(nodeBuiltinRe);
    expect(loadPlaceSrc).not.toMatch(/\bwindow\b/);
    expect(loadPlaceSrc).not.toMatch(/from\s+['"]\//);
  });
});

describe('materialSignature', () => {
  it('is the same before and after a renderer has drawn the material', () => {
    const [drawn, fresh] = [0, 1].map(() => new THREE.MeshStandardMaterial({ color: '#336699' }));
    drawn.addEventListener('dispose', () => {});
    expect(materialSignature(drawn)).toBe(materialSignature(fresh));
    fresh.roughness = 0.2;
    expect(materialSignature(drawn)).not.toBe(materialSignature(fresh));
  });
});
