import fs from 'node:fs/promises';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { placeIdSchema } from '../domain/builtPlace.js';
import {
  saveBuiltPlace,
  startPlaceBuildJob,
  validatePlaceSource,
  validatePlaceViews,
  type SaveBuiltPlaceOptions,
  type SaveBuiltPlaceResult,
} from '../services/builtPlaces.js';
import { containedPath, moveToTrash } from '../services/fileSafety.js';
import { ProjectService, type FilmProject } from '../services/projectService.js';

export interface BuiltPlaceRoutesDeps {
  resolveProjectRoot: (
    projectId?: string,
  ) => Promise<{ projectRoot: string; project?: FilmProject | null }>;
  savePlace?: (project: FilmProject, options: SaveBuiltPlaceOptions) => Promise<SaveBuiltPlaceResult>;
}

const createBuiltPlaceBodySchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    assetIds: z.array(z.string().min(1)).default([]),
    source: z.record(z.unknown()),
    views: z.record(z.unknown()),
    placeId: placeIdSchema.optional(),
    note: z.string().max(500).optional(),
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
      },
      runner,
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
