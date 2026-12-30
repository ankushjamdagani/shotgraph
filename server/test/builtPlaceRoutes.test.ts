import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import '../src/services/projectValidation.js';
import { projectAssetSchema } from '../src/domain/assets.js';
import { registerAssetRoutes } from '../src/routes/assetRoutes.js';
import { registerBuiltPlaceRoutes } from '../src/routes/builtPlaceRoutes.js';
import { ProjectService, type FilmProject } from '../src/services/projectService.js';
import { CURRENT_PROJECT_SCHEMA_VERSION } from '../src/services/projectFormat.js';
import { cancelProjectJob, listProjectJobs } from '../src/services/projectJobs.js';

function makeViews() {
  return {
    ids: ['ground'],
    scouts: { wide: { position: [0, 3, 8], target: [0, 1, 0], mm: 35 } },
    track: [{ t: 0, position: [0, 3, 8], target: [0, 1, 0], mm: 35 }],
    trackTimes: [0],
  };
}

function makeSource() {
  return {
    seed: 1,
    nodes: [{ id: 'ground', type: 'box', size: [4, 0.2, 4], at: [0, -0.1, 0] }],
  };
}

async function createApp(savePlaceStub: any) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'built-places-routes-'));
  const now = new Date().toISOString();
  const project: FilmProject = {
    id: 'proj_bp_routes',
    name: 'Built Place Routes Test',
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
      loc2: projectAssetSchema.parse({
        id: 'loc2',
        name: 'Backlot',
        category: 'environment',
        coreDescription: 'Backlot',
        defaultVariantId: 'var2',
        variants: [{ id: 'var2', label: 'Default', angle: 'wide_plate', createdAt: now }],
        createdAt: now,
        updatedAt: now,
      }),
    },
  };
  await fs.mkdir(path.join(root, '.studio'), { recursive: true });
  await fs.writeFile(path.join(root, '.studio', 'project.json'), JSON.stringify(project, null, 2));

  const app = Fastify();
  const resolveProjectRoot = async (projectId?: string) => {
    if (projectId !== project.id) return { projectRoot: root, project: null };
    const loaded = await ProjectService.loadProject(root);
    return { projectRoot: root, project: loaded };
  };

  registerAssetRoutes(app, {
    imageRegistry: { listDescriptors: async () => [], get: () => { throw new Error('unused'); } } as any,
    resolveProjectRoot,
  });
  registerBuiltPlaceRoutes(app, {
    resolveProjectRoot,
    savePlace: savePlaceStub,
  });

  return { app, root, projectId: project.id };
}

describe('builtPlaceRoutes', () => {
  const dirs: string[] = [];

  afterEach(async () => {
    vi.restoreAllMocks();
    for (const dir of dirs.splice(0)) {
      await fs.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    }
  });

  it('supports create job, link, shared place, version switch, category unlink, duplicate, and refused delete', async () => {
    let versionCounter = 0;
    const saveStub = vi.fn(async (proj: FilmProject, opts: any) => {
      opts.onPhase?.('Building the 3D set');
      versionCounter += 1;
      const placeId = opts.placeId ?? 'place_stub1';
      const versionId = `ver_${versionCounter}`;
      const now = new Date().toISOString();
      const updated = await ProjectService.mutateProject(proj.projectRoot, (fresh) => {
        fresh.builtPlaces = fresh.builtPlaces ?? {};
        const ver = { id: versionId, kind: 'detail' as const, createdAt: now, cost: { draws: 2, triangles: 12, bytes: 256, lights: 0 } };
        if (fresh.builtPlaces[placeId]) {
          fresh.builtPlaces[placeId].name = opts.name;
          fresh.builtPlaces[placeId].versionId = versionId;
          fresh.builtPlaces[placeId].versions.push(ver);
          fresh.builtPlaces[placeId].updatedAt = now;
        } else {
          fresh.builtPlaces[placeId] = {
            id: placeId,
            name: opts.name,
            versionId,
            versions: [ver],
            createdAt: now,
            updatedAt: now,
          };
        }
        for (const aid of opts.assetIds ?? []) {
          if (fresh.assets?.[aid]?.category === 'environment') {
            fresh.assets[aid].builtPlaceId = placeId;
          }
        }
      });
      return {
        placeId,
        versionId,
        place: updated.builtPlaces![placeId],
        project: updated,
        manifest: {} as any,
      };
    });

    const { app, root, projectId } = await createApp(saveStub);
    dirs.push(root);

    // Create v1 linked to loc1 and loc2
    const post1 = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/built-places`,
      payload: { name: 'Alley 3D', assetIds: ['loc1', 'loc2'], source: makeSource(), views: makeViews() },
    });
    expect(post1.statusCode).toBe(202);
    const job1Id = post1.json().job.id;

    await vi.waitFor(async () => {
      const p = await ProjectService.loadProject(root);
      expect(p.builtPlaces?.place_stub1?.versionId).toBe('ver_1');
    });

    const jobsAfter1 = await listProjectJobs(await ProjectService.loadProject(root));
    const listed1 = jobsAfter1.find((j) => j.id === job1Id);
    expect(listed1?.kind).toBe('place');
    expect(listed1?.status).toBe('complete');

    // Both loc1 and loc2 share place_stub1
    let current = await ProjectService.loadProject(root);
    expect(current.assets?.loc1.builtPlaceId).toBe('place_stub1');
    expect(current.assets?.loc2.builtPlaceId).toBe('place_stub1');

    // Duplicating loc1 keeps the link
    const dupRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/assets/loc1/duplicate`,
      payload: { revision: current.revision },
    });
    expect(dupRes.statusCode).toBe(200);
    const dupId = dupRes.json().asset.id;
    expect(dupRes.json().asset.builtPlaceId).toBe('place_stub1');

    // Delete refused while linked
    const delRefused = await app.inject({
      method: 'DELETE',
      url: `/api/projects/${projectId}/built-places/place_stub1`,
    });
    expect(delRefused.statusCode).toBe(409);
    expect(Array.isArray(delRefused.json().needsDecision)).toBe(true);
    expect(delRefused.json().needsDecision.length).toBe(3);

    // Create v2
    const post2 = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/built-places`,
      payload: { name: 'Alley 3D', placeId: 'place_stub1', assetIds: [], source: makeSource(), views: makeViews() },
    });
    expect(post2.statusCode).toBe(202);
    await vi.waitFor(async () => {
      const p = await ProjectService.loadProject(root);
      expect(p.builtPlaces?.place_stub1?.versionId).toBe('ver_2');
    });

    // Switch back to ver_1 and rename
    current = await ProjectService.loadProject(root);
    const patchPlace = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${projectId}/built-places/place_stub1`,
      payload: { revision: current.revision, name: 'Alley Renamed', versionId: 'ver_1' },
    });
    expect(patchPlace.statusCode).toBe(200);
    expect(patchPlace.json().place.name).toBe('Alley Renamed');
    expect(patchPlace.json().place.versionId).toBe('ver_1');

    // Unlink loc1 via builtPlaceId: null
    current = await ProjectService.loadProject(root);
    const unlinkLoc1 = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${projectId}/assets/loc1`,
      payload: { revision: current.revision, builtPlaceId: null },
    });
    expect(unlinkLoc1.statusCode).toBe(200);
    expect(unlinkLoc1.json().asset.builtPlaceId).toBeUndefined();

    // Changing loc2 category away from environment removes the link
    current = await ProjectService.loadProject(root);
    const changeCat = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${projectId}/assets/loc2`,
      payload: { revision: current.revision, category: 'prop' },
    });
    expect(changeCat.statusCode).toBe(200);
    expect(changeCat.json().asset.builtPlaceId).toBeUndefined();

    // Deleting duplicated asset leaves place intact
    const delDup = await app.inject({
      method: 'DELETE',
      url: `/api/projects/${projectId}/assets/${dupId}`,
    });
    expect(delDup.statusCode).toBe(200);
    current = await ProjectService.loadProject(root);
    expect(current.builtPlaces?.place_stub1).toBeDefined();

    // Now delete succeeds
    const delPlace = await app.inject({
      method: 'DELETE',
      url: `/api/projects/${projectId}/built-places/place_stub1`,
    });
    expect(delPlace.statusCode).toBe(200);
    current = await ProjectService.loadProject(root);
    expect(current.builtPlaces?.place_stub1).toBeUndefined();
  });

  it('skips an asset deleted while the build job is running and supports cancelling', async () => {
    let releaseJob!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseJob = resolve;
    });

    const slowStub = vi.fn(async (proj: FilmProject, opts: any) => {
      opts.onPhase?.('Building the 3D set');
      await new Promise<void>((resolve, reject) => {
        if (opts.signal?.aborted) return reject(Object.assign(new Error('Cancelled'), { name: 'AbortError' }));
        opts.signal?.addEventListener('abort', () => reject(Object.assign(new Error('Cancelled'), { name: 'AbortError' })), { once: true });
        gate.then(resolve);
      });
      const placeId = 'place_slow';
      const versionId = 'ver_1';
      const now = new Date().toISOString();
      const updated = await ProjectService.mutateProject(proj.projectRoot, (fresh) => {
        fresh.builtPlaces = fresh.builtPlaces ?? {};
        fresh.builtPlaces[placeId] = {
          id: placeId,
          name: opts.name,
          versionId,
          versions: [{ id: versionId, kind: 'detail' as const, createdAt: now, cost: { draws: 1, triangles: 6, bytes: 128, lights: 0 } }],
          createdAt: now,
          updatedAt: now,
        };
        for (const aid of opts.assetIds ?? []) {
          if (fresh.assets?.[aid]?.category === 'environment') {
            fresh.assets[aid].builtPlaceId = placeId;
          }
        }
      });
      return { placeId, versionId, place: updated.builtPlaces![placeId], project: updated, manifest: {} as any };
    });

    const { app, root, projectId } = await createApp(slowStub);
    dirs.push(root);

    const postRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/built-places`,
      payload: { name: 'Slow Place', assetIds: ['loc1', 'loc2'], source: makeSource(), views: makeViews() },
    });
    expect(postRes.statusCode).toBe(202);

    // Delete loc1 while job is in flight
    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/projects/${projectId}/assets/loc1`,
    });
    expect(delRes.statusCode).toBe(200);

    releaseJob();
    await vi.waitFor(async () => {
      const p = await ProjectService.loadProject(root);
      expect(p.builtPlaces?.place_slow).toBeDefined();
      expect(p.assets?.loc1).toBeUndefined();
      expect(p.assets?.loc2?.builtPlaceId).toBe('place_slow');
    });

    // Test cancelling a job via projectJobs
    const postCancel = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/built-places`,
      payload: { name: 'To Cancel', assetIds: [], source: makeSource(), views: makeViews() },
    });
    expect(postCancel.statusCode).toBe(202);
    const cancelId = postCancel.json().job.id;

    const proj = await ProjectService.loadProject(root);
    const cancelled = await cancelProjectJob(proj, cancelId);
    expect(cancelled?.status).toBe('cancelled');
    expect(cancelled?.kind).toBe('place');
  });

  it('accepts the several MB a detailed place takes', async () => {
    const stub = vi.fn(() => new Promise<never>(() => {}));
    const { app, root, projectId } = await createApp(stub);
    dirs.push(root);
    const source = { ...makeSource(), note: 'x'.repeat(8 * 1024 * 1024) };
    const res = await app.inject({
      method: 'POST', url: `/api/projects/${projectId}/built-places`,
      payload: { name: 'Big', assetIds: ['loc1'], source, views: makeViews() },
    });
    expect(res.statusCode, res.body.slice(0, 200)).toBe(202);
    cancelProjectJob(await ProjectService.loadProject(root), res.json().job.id);
    await app.close();
  });

  it('saves bookmarks, refuses invalid limits, and keeps bookmarks across new versions and version switches', async () => {
    let versionCounter = 0;
    const saveStub = vi.fn(async (proj: FilmProject, opts: any) => {
      versionCounter += 1;
      const placeId = opts.placeId ?? 'place_bm';
      const versionId = `ver_${versionCounter}`;
      const now = new Date().toISOString();
      const updated = await ProjectService.mutateProject(proj.projectRoot, (fresh) => {
        fresh.builtPlaces = fresh.builtPlaces ?? {};
        const ver = { id: versionId, kind: 'detail' as const, createdAt: now, cost: { draws: 1, triangles: 6, bytes: 128, lights: 0 } };
        if (fresh.builtPlaces[placeId]) {
          fresh.builtPlaces[placeId].name = opts.name;
          fresh.builtPlaces[placeId].versionId = versionId;
          fresh.builtPlaces[placeId].versions.push(ver);
          fresh.builtPlaces[placeId].updatedAt = now;
        } else {
          fresh.builtPlaces[placeId] = {
            id: placeId,
            name: opts.name,
            versionId,
            versions: [ver],
            createdAt: now,
            updatedAt: now,
          };
        }
      });
      return { placeId, versionId, place: updated.builtPlaces![placeId], project: updated, manifest: {} as any };
    });

    const { app, root, projectId } = await createApp(saveStub);
    dirs.push(root);

    const createRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/built-places`,
      payload: { name: 'Yard', assetIds: ['loc1'], source: makeSource(), views: makeViews() },
    });
    expect(createRes.statusCode).toBe(202);
    await vi.waitFor(async () => {
      const p = await ProjectService.loadProject(root);
      expect(p.builtPlaces?.place_bm?.versionId).toBe('ver_1');
    });

    const validBookmark = { id: 'bm_1', name: 'Hero angle', position: [1, 2, 3], target: [0, 1, 0], mm: 50 };
    const saveBm = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${projectId}/built-places/place_bm`,
      payload: { bookmarks: [validBookmark] },
    });
    expect(saveBm.statusCode).toBe(200);
    expect(saveBm.json().place.bookmarks).toEqual([validBookmark]);

    // Refuses out-of-range coordinates, invalid mm, duplicate ids, and >40 bookmarks
    const badCoord = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${projectId}/built-places/place_bm`,
      payload: { bookmarks: [{ ...validBookmark, position: [601, 2, 3] }] },
    });
    expect(badCoord.statusCode).toBe(400);

    const badMm = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${projectId}/built-places/place_bm`,
      payload: { bookmarks: [{ ...validBookmark, mm: 5 }] },
    });
    expect(badMm.statusCode).toBe(400);

    const dupIds = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${projectId}/built-places/place_bm`,
      payload: { bookmarks: [validBookmark, { ...validBookmark, name: 'Other' }] },
    });
    expect(dupIds.statusCode).toBe(400);

    const tooMany = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${projectId}/built-places/place_bm`,
      payload: {
        bookmarks: Array.from({ length: 41 }, (_, i) => ({
          ...validBookmark,
          id: `bm_${i}`,
          name: `View ${i}`,
        })),
      },
    });
    expect(tooMany.statusCode).toBe(400);

    // Keeps bookmarks after a new version is built
    const rebuildRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/built-places`,
      payload: { name: 'Yard', placeId: 'place_bm', assetIds: ['loc1'], source: makeSource(), views: makeViews() },
    });
    expect(rebuildRes.statusCode).toBe(202);
    await vi.waitFor(async () => {
      const p = await ProjectService.loadProject(root);
      expect(p.builtPlaces?.place_bm?.versionId).toBe('ver_2');
      expect(p.builtPlaces?.place_bm?.bookmarks).toEqual([validBookmark]);
    });

    // Keeps bookmarks after switching version
    const switchRes = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${projectId}/built-places/place_bm`,
      payload: { versionId: 'ver_1' },
    });
    expect(switchRes.statusCode).toBe(200);
    expect(switchRes.json().place.versionId).toBe('ver_1');
    expect(switchRes.json().place.bookmarks).toEqual([validBookmark]);

    await app.close();
  });
});
