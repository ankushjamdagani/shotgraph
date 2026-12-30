import fs from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { PLACE_NOTE_MAX, placeBookmarksSchema, placeFiles, placeIdSchema } from '../domain/builtPlace.js';
import type { PlacePlanStoredData } from '../domain/placePlan.js';
import {
  listPlaceJobs,
  saveBuiltPlace,
  startPlaceBuildJob,
  startPlaceDetailJob,
  startPlacePartRebuildJob,
  validatePlaceSource,
  validatePlaceViews,
  type BakedPlaceManifest,
  type SaveBuiltPlaceOptions,
  type SaveBuiltPlaceResult,
} from '../services/builtPlaces.js';
import { containedPath, moveToTrash } from '../services/fileSafety.js';
import type { BuildPlaceDetailOptions } from '../services/placeBuild/buildDetail.js';
import type { RebuildPlacePartOptions } from '../services/placeBuild/rebuildPart.js';
import type { PlanBuiltPlaceOptions } from '../services/placePlan/plan.js';
import { ProjectService, type FilmProject } from '../services/projectService.js';
import { requireProviderAccess } from '../services/providerPreferences.js';
import { activeSetJob, askForSet, isDetailed, startSet } from '../services/setForShots.js';

export interface BuiltPlaceRoutesDeps {
  resolveProjectRoot: (
    projectId?: string,
  ) => Promise<{ projectRoot: string; project?: FilmProject | null }>;
  savePlace?: (project: FilmProject, options: SaveBuiltPlaceOptions) => Promise<SaveBuiltPlaceResult>;
  planPlace?: (project: FilmProject, options: PlanBuiltPlaceOptions) => Promise<SaveBuiltPlaceResult>;
  buildDetail?: (project: FilmProject, options: BuildPlaceDetailOptions) => Promise<SaveBuiltPlaceResult>;
  rebuildPart?: (project: FilmProject, options: RebuildPlacePartOptions) => Promise<SaveBuiltPlaceResult>;
}

const createBuiltPlaceBodySchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    assetIds: z.array(z.string().min(1)).default([]),
    source: z.record(z.unknown()),
    views: z.record(z.unknown()),
    placeId: placeIdSchema.optional(),
    note: z.string().max(PLACE_NOTE_MAX).optional(),
  })
  .strict();

const planBuiltPlaceBodySchema = z
  .object({
    assetIds: z.array(z.string().min(1)).min(1).max(12),
    placeId: placeIdSchema.optional(),
    change: z.string().max(PLACE_NOTE_MAX).optional(),
    /** Extends the set `placeId` by these things. */
    needs: z.array(z.string().trim().min(1).max(80)).min(1).max(12).optional(),
    engine: z.string().min(1).optional(),
    model: z.string().min(1).optional(),
  })
  .strict()
  .refine(({ needs, placeId, change }) => !needs || (placeId !== undefined && change === undefined), 'Say which 3D set to extend, and nothing else to change.');

const patchBuiltPlaceBodySchema = z
  .object({
    revision: z.number().int().nonnegative().optional(),
    name: z.string().trim().min(1).max(120).optional(),
    versionId: placeIdSchema.optional(),
    locked: z.array(z.string().min(1)).optional(),
    bookmarks: placeBookmarksSchema.optional(),
  })
  .strict();

const buildDetailBodySchema = z
  .object({
    rounds: z.number().int().min(1).max(4).optional(),
    engine: z.string().min(1).optional(),
    model: z.string().min(1).optional(),
  })
  .strict();

const rebuildPartBodySchema = z
  .object({
    ask: z.string().trim().min(1).max(PLACE_NOTE_MAX),
    engine: z.string().min(1).optional(),
    model: z.string().min(1).optional(),
  })
  .strict();

export function registerBuiltPlaceRoutes(server: FastifyInstance, deps: BuiltPlaceRoutesDeps): void {
  const runner = deps.savePlace ?? saveBuiltPlace;

  // A detailed place is several MB of description; the service checks the exact limit.
  server.post('/api/projects/:id/built-places', { bodyLimit: 20 * 1024 * 1024 }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = createBuiltPlaceBodySchema.parse(req.body ?? {});
    const { project } = await deps.resolveProjectRoot(id);
    if (!project) return reply.code(404).send({ success: false, error: 'Project not found' });

    if (body.placeId !== undefined && !project.builtPlaces?.[body.placeId]) {
      return reply.code(404).send({ success: false, error: `Built place "${body.placeId}" not found` });
    }

    validatePlaceSource(body.source);
    validatePlaceViews(body.views);

    const job = startPlaceBuildJob(
      project,
      {
        name: body.name,
        assetIds: body.assetIds,
        source: body.source,
        views: body.views,
        placeId: body.placeId,
        note: body.note,
        kind: 'detail',
      },
      runner,
    );

    return reply.code(202).send({ success: true, job });
  });

  server.post('/api/projects/:id/built-places/plan', async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = planBuiltPlaceBodySchema.parse(req.body ?? {});
    const { project } = await deps.resolveProjectRoot(id);
    if (!project) return reply.code(404).send({ success: false, error: 'Project not found' });

    const { assetIds: locationIds, ...request } = body;
    // New parts of a detailed set are built by Codex, whichever model plans them.
    if (body.needs && !deps.planPlace && isDetailed(project.builtPlaces?.[body.placeId!])) await requireProviderAccess('engine:codex-cli', 'Text');
    // Setting up cameras may have started it. Whoever asks for the set itself joins in, and it is then made to the end.
    const running = body.placeId === undefined ? activeSetJob(project, locationIds) : undefined;
    const covered = running && locationIds.every((locationId) => running.assetIds?.includes(locationId));
    let job;
    try {
      job = covered ? running : await startSet(project, { ...request, locationIds }, deps.planPlace);
    } catch (error) {
      const { statusCode, message } = error as Error & { statusCode?: number };
      if (!statusCode) throw error;
      return reply.code(statusCode).send({ success: false, error: message });
    }
    askForSet(job.id);

    return reply.code(202).send({ success: true, job });
  });

  server.patch('/api/projects/:id/built-places/:placeId', async (req, reply) => {
    const { id, placeId } = req.params as { id: string; placeId: string };
    const parsedBody = patchBuiltPlaceBodySchema.safeParse(req.body ?? {});
    if (!parsedBody.success) {
      return reply.code(400).send({ success: false, error: parsedBody.error.issues[0]?.message ?? 'Invalid request.' });
    }
    const body = parsedBody.data;
    const { project } = await deps.resolveProjectRoot(id);
    if (!project) return reply.code(404).send({ success: false, error: 'Project not found' });
    if (body.revision !== undefined && body.revision !== (project.revision ?? 0)) {
      return reply.code(409).send({ success: false, error: 'Project revision conflict.' });
    }

    const existing = project.builtPlaces?.[placeId];
    if (!existing) return reply.code(404).send({ success: false, error: 'Built place not found' });

    if (body.versionId !== undefined && !existing.versions.some((v) => v.id === body.versionId)) {
      return reply.code(400).send({ success: false, error: `Version "${body.versionId}" does not exist on this place.` });
    }

    const targetVersionId = body.versionId ?? existing.versionId;
    if (body.locked !== undefined) {
      const manifestAbs = containedPath(project.projectRoot, placeFiles(placeId, targetVersionId).manifest);
      let zoneIds: Set<string>;
      try {
        const manifest = JSON.parse(await fs.readFile(manifestAbs, 'utf8')) as BakedPlaceManifest;
        zoneIds = new Set((manifest.zones ?? []).map((z) => z.id));
      } catch {
        return reply.code(400).send({ success: false, error: 'Could not read parts for this version.' });
      }
      for (const zoneId of body.locked) {
        if (!zoneIds.has(zoneId)) {
          return reply.code(400).send({ success: false, error: `Unknown part "${zoneId}".` });
        }
      }
    }

    const updated = await ProjectService.mutateProject(
      project.projectRoot,
      (fresh) => {
        const target = fresh.builtPlaces?.[placeId];
        if (!target) {
          throw Object.assign(new Error('Built place not found'), { statusCode: 404 });
        }
        if (body.versionId !== undefined && !target.versions.some((v) => v.id === body.versionId)) {
          throw Object.assign(new Error(`Version "${body.versionId}" does not exist on this place.`), { statusCode: 400 });
        }
        if (body.name !== undefined) target.name = body.name;
        if (body.versionId !== undefined) target.versionId = body.versionId;
        if (body.locked !== undefined) {
          const nextLocked = [...new Set(body.locked)];
          if (nextLocked.length > 0) target.locked = nextLocked;
          else delete target.locked;
        }
        if (body.bookmarks !== undefined) {
          if (body.bookmarks.length > 0) target.bookmarks = body.bookmarks;
          else delete target.bookmarks;
        }
        target.updatedAt = new Date().toISOString();
      },
      { historyLabel: `Update 3D set: ${body.name ?? existing.name}` },
    );

    return { success: true, place: updated.builtPlaces![placeId], project: updated };
  });

  server.post('/api/projects/:id/built-places/:placeId/build', async (req, reply) => {
    const { id, placeId } = req.params as { id: string; placeId: string };
    const parsedBody = buildDetailBodySchema.safeParse(req.body ?? {});
    if (!parsedBody.success) {
      return reply.code(400).send({ success: false, error: parsedBody.error.issues[0]?.message ?? 'Invalid request.' });
    }
    const body = parsedBody.data;
    const { project } = await deps.resolveProjectRoot(id);
    if (!project) return reply.code(404).send({ success: false, error: 'Project not found' });

    const existing = project.builtPlaces?.[placeId];
    if (!existing) return reply.code(404).send({ success: false, error: `Built place "${placeId}" not found` });

    if (body.engine !== undefined && body.engine !== 'codex-cli') {
      return reply.code(400).send({ success: false, error: 'Building detail needs Codex.' });
    }
    await requireProviderAccess('engine:codex-cli', 'Text');

    const lockedCount = (existing.locked ?? []).length;
    if (lockedCount > 0) {
      return reply.code(409).send({
        success: false,
        error: lockedCount === 1 ? 'Unlock 1 part first.' : `Unlock ${lockedCount} parts first.`,
      });
    }

    const planAbs = containedPath(project.projectRoot, placeFiles(placeId, existing.versionId).plan);
    try {
      const gz = await fs.readFile(planAbs);
      const parsed = JSON.parse(gunzipSync(gz).toString('utf8')) as PlacePlanStoredData;
      if (!parsed?.plan || !parsed?.input) {
        return reply.code(400).send({ success: false, error: 'This 3D set has no plan to build from.' });
      }
    } catch {
      return reply.code(400).send({ success: false, error: 'This 3D set has no plan to build from.' });
    }

    const linkedAssetIds = Object.values(project.assets ?? {})
      .filter((a) => a.category === 'environment' && a.builtPlaceId === placeId)
      .map((a) => a.id);
    const activeJobs = listPlaceJobs(project.id).filter(
      (job) => job.status === 'queued' || job.status === 'running',
    );
    const conflict = activeJobs.find(
      (job) => job.placeId === placeId || job.assetIds?.some((aid) => linkedAssetIds.includes(aid)),
    );
    if (conflict) {
      return reply.code(409).send({
        success: false,
        error: 'A 3D set is already being planned or built for this location.',
      });
    }

    const job = startPlaceDetailJob(
      project,
      {
        placeId,
        rounds: body.rounds ?? 4,
        engine: body.engine,
        model: body.model,
      },
      deps.buildDetail,
    );

    return reply.code(202).send({ success: true, job });
  });

  server.post('/api/projects/:id/built-places/:placeId/parts/:zoneId/rebuild', async (req, reply) => {
    const { id, placeId, zoneId } = req.params as { id: string; placeId: string; zoneId: string };
    const parsedBody = rebuildPartBodySchema.safeParse(req.body ?? {});
    if (!parsedBody.success) {
      return reply.code(400).send({ success: false, error: parsedBody.error.issues[0]?.message ?? 'Invalid request.' });
    }
    const body = parsedBody.data;
    const { project } = await deps.resolveProjectRoot(id);
    if (!project) return reply.code(404).send({ success: false, error: 'Project not found' });

    const existing = project.builtPlaces?.[placeId];
    if (!existing) return reply.code(404).send({ success: false, error: `Built place "${placeId}" not found` });

    if (body.engine !== undefined && body.engine !== 'codex-cli') {
      return reply.code(400).send({ success: false, error: 'Building detail needs Codex.' });
    }
    await requireProviderAccess('engine:codex-cli', 'Text');

    const currentVersion = existing.versions.find((v) => v.id === existing.versionId);
    if (!currentVersion || currentVersion.kind === 'plan') {
      return reply.code(400).send({ success: false, error: 'Build the place in detail before rebuilding a part.' });
    }

    const manifestAbs = containedPath(project.projectRoot, placeFiles(placeId, existing.versionId).manifest);
    let zoneExists = false;
    try {
      const manifest = JSON.parse(await fs.readFile(manifestAbs, 'utf8')) as BakedPlaceManifest;
      zoneExists = (manifest.zones ?? []).some((z) => z.id === zoneId);
    } catch {
      zoneExists = false;
    }
    if (!zoneExists) {
      return reply.code(404).send({ success: false, error: `Unknown part "${zoneId}".` });
    }

    if ((existing.locked ?? []).includes(zoneId)) {
      return reply.code(409).send({ success: false, error: `Part "${zoneId}" is locked.` });
    }

    const linkedAssetIds = Object.values(project.assets ?? {})
      .filter((a) => a.category === 'environment' && a.builtPlaceId === placeId)
      .map((a) => a.id);
    const activeJobs = listPlaceJobs(project.id).filter(
      (job) => job.status === 'queued' || job.status === 'running',
    );
    const conflict = activeJobs.find(
      (job) => job.placeId === placeId || job.assetIds?.some((aid) => linkedAssetIds.includes(aid)),
    );
    if (conflict) {
      return reply.code(409).send({
        success: false,
        error: 'A 3D set is already being planned or built for this location.',
      });
    }

    const job = startPlacePartRebuildJob(
      project,
      {
        placeId,
        zoneId,
        ask: body.ask,
        engine: body.engine,
        model: body.model,
      },
      deps.rebuildPart,
    );

    return reply.code(202).send({ success: true, job });
  });

  server.delete('/api/projects/:id/built-places/:placeId', async (req, reply) => {
    const { id, placeId } = req.params as { id: string; placeId: string };
    const { project, projectRoot } = await deps.resolveProjectRoot(id);
    if (!project) return reply.code(404).send({ success: false, error: 'Project not found' });

    const existing = project.builtPlaces?.[placeId];
    if (!existing) return reply.code(404).send({ success: false, error: 'Built place not found' });

    const linkingAssets = Object.values(project.assets ?? {}).filter((a) => a.builtPlaceId === placeId);
    if (linkingAssets.length > 0) {
      return reply.code(409).send({
        success: false,
        error: `Used by ${linkingAssets.length} ${linkingAssets.length === 1 ? 'location' : 'locations'}. Unlink them first.`,
        needsDecision: linkingAssets.map((a) => ({ assetId: a.id, name: a.name })),
      });
    }

    const updated = await ProjectService.mutateProject(
      projectRoot,
      (fresh) => {
        if (!fresh.builtPlaces?.[placeId]) return false;
        const stillLinked = Object.values(fresh.assets ?? {}).filter((a) => a.builtPlaceId === placeId);
        if (stillLinked.length > 0) {
          throw Object.assign(
            new Error(`Used by ${stillLinked.length} ${stillLinked.length === 1 ? 'location' : 'locations'}. Unlink them first.`),
            { statusCode: 409, needsDecision: stillLinked.map((a) => ({ assetId: a.id, name: a.name })) },
          );
        }
        delete fresh.builtPlaces[placeId];
      },
      { historyLabel: `Delete 3D set: ${existing.name}` },
    );

    const placeFolder = containedPath(projectRoot, `assets/places/${placeId}`);
    const existsOnDisk = await fs.access(placeFolder).then(() => true, () => false);
    if (existsOnDisk) {
      await moveToTrash(placeFolder).catch(() => {});
    }

    return { success: true, project: updated };
  });
}
