import fs from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { PLACE_NOTE_MAX, placeFiles, placeIdSchema } from '../domain/builtPlace.js';
import type { PlacePlan, PlacePlanStoredData } from '../domain/placePlan.js';
import {
  listPlaceJobs,
  saveBuiltPlace,
  startPlaceBuildJob,
  startPlacePlanJob,
  validatePlaceSource,
  validatePlaceViews,
  type SaveBuiltPlaceOptions,
  type SaveBuiltPlaceResult,
} from '../services/builtPlaces.js';
import { containedPath, moveToTrash } from '../services/fileSafety.js';
import { extractPlaceInput } from '../services/placePlan/input.js';
import type { PlanBuiltPlaceOptions } from '../services/placePlan/plan.js';
import { ProjectService, type FilmProject } from '../services/projectService.js';

export interface BuiltPlaceRoutesDeps {
  resolveProjectRoot: (
    projectId?: string,
  ) => Promise<{ projectRoot: string; project?: FilmProject | null }>;
  savePlace?: (project: FilmProject, options: SaveBuiltPlaceOptions) => Promise<SaveBuiltPlaceResult>;
  planPlace?: (project: FilmProject, options: PlanBuiltPlaceOptions) => Promise<SaveBuiltPlaceResult>;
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
    engine: z.string().min(1).optional(),
    model: z.string().min(1).optional(),
  })
  .strict();

const patchBuiltPlaceBodySchema = z
  .object({
    revision: z.number().int().nonnegative().optional(),
    name: z.string().trim().min(1).max(120).optional(),
    versionId: placeIdSchema.optional(),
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

    const assets = project.assets ?? {};
    for (const assetId of body.assetIds) {
      const asset = assets[assetId];
      if (!asset || asset.category !== 'environment') {
        return reply.code(400).send({ success: false, error: `Unknown location "${assetId}".` });
      }
    }

    let combinedAssetIds = [...new Set(body.assetIds)];
    let previousPlan: PlacePlan | undefined;

    if (body.placeId !== undefined) {
      const existing = project.builtPlaces?.[body.placeId];
      if (!existing) {
        return reply.code(404).send({ success: false, error: `Built place "${body.placeId}" not found` });
      }
      const linkedIds = Object.values(assets)
        .filter((a) => a.category === 'environment' && a.builtPlaceId === body.placeId)
        .map((a) => a.id);
      combinedAssetIds = [...new Set([...linkedIds, ...combinedAssetIds])];

      const planRel = placeFiles(body.placeId, existing.versionId).plan;
      const planAbs = containedPath(project.projectRoot, planRel);
      try {
        const gz = await fs.readFile(planAbs);
        const parsed = JSON.parse(gunzipSync(gz).toString('utf8')) as PlacePlanStoredData;
        if (!parsed?.plan) {
          return reply.code(400).send({ success: false, error: 'This 3D place has no plan to change.' });
        }
        previousPlan = parsed.plan;
      } catch {
        return reply.code(400).send({ success: false, error: 'This 3D place has no plan to change.' });
      }
    }

    const activeJobs = listPlaceJobs(project.id).filter(
      (job) => job.status === 'queued' || job.status === 'running',
    );
    const conflict = activeJobs.find(
      (job) =>
        (body.placeId !== undefined && job.placeId === body.placeId) ||
        job.assetIds?.some((aid) => combinedAssetIds.includes(aid)),
    );
    if (conflict) {
      return reply.code(409).send({
        success: false,
        error: 'A 3D place is already being planned or built for this location.',
      });
    }

    let input;
    try {
      input = extractPlaceInput(project, combinedAssetIds);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Cannot plan this place yet.';
      return reply.code(400).send({ success: false, error: message });
    }

    const job = startPlacePlanJob(
      project,
      {
        assetIds: combinedAssetIds,
        placeId: body.placeId,
        change: body.change,
        engine: body.engine,
        model: body.model,
        input,
        previousPlan,
      },
      deps.planPlace,
    );

    return reply.code(202).send({ success: true, job });
  });

  server.patch('/api/projects/:id/built-places/:placeId', async (req, reply) => {
    const { id, placeId } = req.params as { id: string; placeId: string };
    const body = patchBuiltPlaceBodySchema.parse(req.body ?? {});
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
        target.updatedAt = new Date().toISOString();
      },
      { historyLabel: `Update 3D place: ${body.name ?? existing.name}` },
    );

    return { success: true, place: updated.builtPlaces![placeId], project: updated };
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
      { historyLabel: `Delete 3D place: ${existing.name}` },
    );

    const placeFolder = containedPath(projectRoot, `assets/places/${placeId}`);
    const existsOnDisk = await fs.access(placeFolder).then(() => true, () => false);
    if (existsOnDisk) {
      await moveToTrash(placeFolder).catch(() => {});
    }

    return { success: true, project: updated };
  });
}
