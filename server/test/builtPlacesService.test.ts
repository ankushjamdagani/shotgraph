import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildProjectAsset } from '../src/domain/assets.js';
import { PLACE_BUDGET, placeFiles, zoneFile } from '../src/domain/builtPlace.js';
import {
  bakePlaceVersion,
  saveBuiltPlace,
  type BakedPlaceVersionResult,
} from '../src/services/builtPlaces.js';
import { readLedger } from '../src/services/generationLedger.js';
import { CURRENT_PROJECT_SCHEMA_VERSION } from '../src/services/projectFormat.js';
import { ProjectService, type FilmProject } from '../src/services/projectService.js';
import { computeProjectStorage } from '../src/services/projectStorage.js';

function makeSmallPlaceSource(opts: { zone2Height?: number } = {}) {
  const h2 = opts.zone2Height ?? 2.2;
  return {
    seed: 1,
    materials: {
      floor: { type: 'concrete', color: '#4c525e' },
      crate: { type: 'paint', color: '#8c5a3c', roughness: 0.65 },
      post: { type: 'metal', color: '#6b7280', roughness: 0.5 },
    },
    components: {
      bollard: {
        type: 'cylinder',
        r: 0.12,
        h: 0.9,
        material: 'post',
      },
    },
    nodes: [
      {
        id: 'ground',
        type: 'group',
        children: [
          { id: 'slab', type: 'box', size: [12, 0.2, 12], at: [0, -0.1, 0], material: 'floor' },
          {
            id: 'bollards',
            type: 'group',
            children: [
              {
                type: 'use',
                component: 'bollard',
                at: [-3, 0.45, -2],
                repeat: { count: 4, step: [2, 0, 0] },
              },
            ],
          },
          {
            id: 'lamp',
            type: 'light',
            kind: 'point',
            color: '#ffd8a8',
            intensity: 12,
            distance: 15,
            at: [0, 3.5, 0],
          },
        ],
      },
      {
        id: 'kiosk',
        type: 'group',
        children: [
          { id: 'kiosk_body', type: 'box', size: [2.2, h2, 1.6], at: [1.5, h2 / 2, -1], material: 'crate' },
          { id: 'kiosk_counter', type: 'box', size: [2.4, 0.15, 0.5], at: [1.5, 1.0, 0.05], material: 'crate' },
          {
            id: 'kiosk_sign',
            type: 'kit.sign',
            text: 'OPEN',
            w: 1.4,
            h: 0.5,
            bg: '#1e293b',
            fg: '#f8fafc',
            at: [1.5, h2 + 0.35, -0.18],
          },
        ],
      },
    ],
  };
}

function makeViews() {
  return {
    ids: ['ground', 'slab', 'bollards', 'kiosk', 'kiosk_body', 'kiosk_sign'],
    scouts: {
      wide: { position: [0, 3.2, 8.5], target: [0.5, 1.0, -0.5], mm: 35 },
      side: { position: [-6.5, 2.6, 5.5], target: [0.8, 1.1, -0.8], mm: 40 },
    },
    track: [
      { t: 0, position: [0, 3.2, 8.5], target: [0.5, 1.0, -0.5], mm: 35 },
      { t: 8, position: [3.5, 2.8, 7.0], target: [0.5, 1.0, -0.5], mm: 35 },
    ],
    trackTimes: [0, 4],
  };
}

async function createTempProject(): Promise<{ root: string; project: FilmProject }> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'built-places-svc-'));
  const now = new Date().toISOString();
  const project: FilmProject = {
    id: 'proj_bp_svc',
    name: 'Built Place Service Test',
    projectRoot: root,
    schemaVersion: CURRENT_PROJECT_SCHEMA_VERSION,
    revision: 0,
    fps: 24,
    aspectRatio: '16:9',
    basePresetId: 'noir',
    scenes: [],
    nodes: {},
    edges: {},
    timelines: {},
    styleMarkdown: '',
    styleTokens: {},
    assets: {},
  };
  await fs.mkdir(path.join(root, '.studio'), { recursive: true });
  await fs.writeFile(path.join(root, '.studio', 'project.json'), JSON.stringify(project, null, 2));
  void now;
  return { root, project };
}

describe('builtPlaces service (headless Chromium)', () => {
  const dirs: string[] = [];

  afterEach(async () => {
    for (const dir of dirs.splice(0)) {
      await fs.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    }
  });

  it('bakes deterministically, saves, verifies, reuses unchanged zones on v2, and records storage', async () => {
    const { root, project } = await createTempProject();
    dirs.push(root);
    const source = makeSmallPlaceSource();
    const views = makeViews();

    const bakeA = await bakePlaceVersion({ source, views });
    const bakeB = await bakePlaceVersion({ source, views });
    expect(bakeA.zones.map((z) => z.sha256)).toEqual(bakeB.zones.map((z) => z.sha256));
    expect(bakeA.zones.every((z, i) => Buffer.compare(z.gzBytes, bakeB.zones[i].gzBytes) === 0)).toBe(true);
    expect(bakeA.stillJpeg.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));

    const saved1 = await saveBuiltPlace(project, {
      name: 'Plaza',
      source,
      views,
      baked: bakeA,
    });

    const files1 = placeFiles(saved1.placeId, saved1.versionId);
    await expect(fs.stat(path.join(root, files1.manifest))).resolves.toBeTruthy();
    await expect(fs.stat(path.join(root, files1.source))).resolves.toBeTruthy();
    await expect(fs.stat(path.join(root, files1.still))).resolves.toBeTruthy();
    for (const z of saved1.manifest.zones) {
      await expect(fs.stat(path.join(root, zoneFile(saved1.placeId, z.sha256)))).resolves.toBeTruthy();
    }

    const zonesDir = path.join(root, 'assets/places', saved1.placeId, 'zones');
    const zoneFilesV1 = await fs.readdir(zonesDir);
    expect(zoneFilesV1).toHaveLength(2);

    // Second version with only kiosk changed adds exactly one zone file.
    const source2 = makeSmallPlaceSource({ zone2Height: 2.8 });
    const saved2 = await saveBuiltPlace(saved1.project, {
      name: 'Plaza',
      placeId: saved1.placeId,
      source: source2,
      views,
      note: 'Taller kiosk',
    });
    const zoneFilesV2 = await fs.readdir(zonesDir);
    expect(zoneFilesV2).toHaveLength(3);
    expect(saved2.place.versions).toHaveLength(2);
    expect(saved2.place.versionId).toBe(saved2.versionId);

    const ledger = await readLedger(root);
    expect(ledger.filter((e) => e.kind === 'place')).toHaveLength(2);

    const storage = await computeProjectStorage(root);
    expect(storage.generated.byKind.place).toBeGreaterThan(0);
  }, 120_000);

  it('rejects over-budget and broken places cleanly without leaving files or project changes', async () => {
    const { root, project } = await createTempProject();
    dirs.push(root);
    const source = makeSmallPlaceSource();
    const views = makeViews();
    const baked = await bakePlaceVersion({ source, views });

    const overBudgetBaked: BakedPlaceVersionResult = {
      ...baked,
      manifest: {
        ...baked.manifest,
        cost: {
          ...baked.manifest.cost,
          triangles: PLACE_BUDGET.triangles + 100,
        },
      },
    };

    await expect(
      saveBuiltPlace(project, {
        name: 'Too Heavy',
        source,
        views,
        baked: overBudgetBaked,
      }),
    ).rejects.toThrow(new RegExp(`triangles ${PLACE_BUDGET.triangles + 100} of ${PLACE_BUDGET.triangles}`));

    await expect(fs.access(path.join(root, 'assets/places'))).rejects.toThrow();

    for (const breakMode of ['light', 'zone', 'piece', 'color'] as const) {
      await expect(
        saveBuiltPlace(project, {
          name: `Broken ${breakMode}`,
          source,
          views,
          baked,
          breakMode,
        }),
      ).rejects.toThrow(/check failed/i);
    }

    await expect(fs.access(path.join(root, 'assets/places'))).rejects.toThrow();
    const diskProject = JSON.parse(await fs.readFile(path.join(root, '.studio', 'project.json'), 'utf8'));
    expect(diskProject.builtPlaces).toBeUndefined();
  }, 120_000);

  it('cancels an in-flight bake via AbortSignal and leaves the project clean', async () => {
    const { root, project } = await createTempProject();
    dirs.push(root);
    const controller = new AbortController();
    const promise = saveBuiltPlace(project, {
      name: 'Cancelled',
      source: makeSmallPlaceSource(),
      views: makeViews(),
      signal: controller.signal,
    });
    setTimeout(() => controller.abort(), 50);

    await expect(promise).rejects.toThrow(/cancel|abort/i);
    await expect(fs.access(path.join(root, 'assets/places'))).rejects.toThrow();
  }, 60_000);

  it('keeps the cameras with the place and shows it with shadows', async () => {
    const baked = await bakePlaceVersion({ source: makeSmallPlaceSource(), views: makeViews() });
    expect(baked.manifest.views).toEqual(makeViews());
    const loader = await fs.readFile(new URL('../places-runtime/loadPlace.js', import.meta.url), 'utf8');
    // The app shows places through this loader alone, so shadows must be set inside it.
    expect(loader.slice(loader.indexOf('export async function loadPlace('))).toContain('configureWorldShadows(root)');
  });

  it('a failed version never removes parts that one built at the same time uses', async () => {
    const { root, project } = await createTempProject();
    dirs.push(root);
    const views = makeViews();
    const first = await saveBuiltPlace(project, { name: 'Plaza', source: makeSmallPlaceSource(), views });
    const source = makeSmallPlaceSource({ zone2Height: 3 });
    const [failed, saved] = await Promise.allSettled([
      saveBuiltPlace(first.project, { name: 'Plaza', source, views, placeId: first.placeId, breakMode: 'light' }),
      saveBuiltPlace(first.project, { name: 'Plaza', source, views, placeId: first.placeId }),
    ]);
    expect(failed.status).toBe('rejected');
    if (saved.status !== 'fulfilled') throw saved.reason;
    expect(saved.value.place.versions).toHaveLength(2);
    for (const zone of saved.value.manifest.zones) {
      await expect(fs.access(path.join(root, zoneFile(first.placeId, zone.sha256)))).resolves.toBeUndefined();
    }
  });

  it('a place deleted during a build stays deleted and leaves no files', async () => {
    const { root, project } = await createTempProject();
    dirs.push(root);
    const gone = { ...project, builtPlaces: { place_gone: { id: 'place_gone' } } } as unknown as FilmProject;
    await expect(saveBuiltPlace(gone, { name: 'Plaza', source: makeSmallPlaceSource(), views: makeViews(), placeId: 'place_gone' }))
      .rejects.toThrow('was deleted while');
    await expect(fs.access(path.join(root, 'assets/places'))).rejects.toThrow();
  });

  it('keeps a set that somebody overtook, without using it', async () => {
    const { root } = await createTempProject();
    dirs.push(root);
    const withYard = await ProjectService.mutateProject(root, (fresh) => {
      fresh.assets = { ...fresh.assets, yard: buildProjectAsset({ id: 'yard', name: 'Yard', category: 'environment' }) };
    });
    const set = { name: 'Yard', source: makeSmallPlaceSource(), views: makeViews(), assetIds: ['yard'] };
    const nothingThere = { versionId: undefined, assets: { yard: undefined } };
    const first = await saveBuiltPlace(withYard, { ...set, expected: nothingThere });
    expect(first.used).toBe(true);

    // The location got the first set while a second one was being made for it.
    const second = await saveBuiltPlace(first.project, { ...set, expected: nothingThere });
    expect(second.used).toBe(false);
    expect(second.project.assets!.yard.builtPlaceId).toBe(first.placeId);
    expect(Object.keys(second.project.builtPlaces!)).toHaveLength(2);

    // Another version was chosen while a new one was being made.
    const third = await saveBuiltPlace(second.project, { ...set, placeId: first.placeId, expected: { versionId: 'v-before', assets: { yard: first.placeId } } });
    expect(third.used).toBe(false);
    expect(third.place.versionId).toBe(first.versionId);
    expect(third.place.versions).toHaveLength(2);
  }, 90_000);
});
