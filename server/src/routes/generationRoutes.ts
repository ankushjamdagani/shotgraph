import { asStep } from '../services/projectUndo.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { deleteGenerations, listGenerations, useGeneration } from '../services/generationGallery.js';
import { isLocalTracingEnabled } from '../observability/otel.js';
import { readUsage, summarizeUsage } from '../observability/usageLedger.js';
import { getProjectStorage } from '../services/projectStorage.js';
import type { FilmProject } from '../services/projectService.js';

interface GenerationRoutesDeps {
  resolveProjectRoot(identifier?: string): Promise<{ projectRoot: string; project?: FilmProject }>;
}

/** Project size breakdown and the generations gallery (list, "Use this", move to Trash). */
export function registerGenerationRoutes(server: FastifyInstance, deps: GenerationRoutesDeps): void {
  server.get('/api/projects/:id/storage', async (req, reply) => {
    const { id } = req.params as { id: string };
    const { project, projectRoot } = await deps.resolveProjectRoot(id);
    if (!project) return reply.code(404).send({ success: false, error: 'Project not found' });
    return { success: true, storage: await getProjectStorage(projectRoot) };
  });

  server.get('/api/projects/:id/usage', async (req, reply) => {
    const { id } = req.params as { id: string };
    const { project, projectRoot } = await deps.resolveProjectRoot(id);
    if (!project) return reply.code(404).send({ success: false, error: 'Project not found' });
    const usage = summarizeUsage(await readUsage(projectRoot), { localTracing: isLocalTracingEnabled() });
    return { success: true, usage };
  });

  server.get('/api/projects/:id/generations', async (req, reply) => {
    const { id } = req.params as { id: string };
    const { project } = await deps.resolveProjectRoot(id);
    if (!project) return reply.code(404).send({ success: false, error: 'Project not found' });
    // The revision the rows were computed from; "Use this" sends it back so a decision made on a stale listing is refused.
    return { success: true, revision: project.revision ?? 0, generations: await listGenerations(project) };
  });

  server.post('/api/projects/:id/generations/use', async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = z.object({ id: z.string().min(1), revision: z.number().int().nonnegative() }).strict().parse(req.body);
    const { project, projectRoot } = await deps.resolveProjectRoot(id);
    if (!project) return reply.code(404).send({ success: false, error: 'Project not found' });
    return { success: true, project: await useGeneration(projectRoot, body.id, body.revision, asStep(req.headers, { label: 'Used a picture or take from the gallery', owns: ['cut'] })) };
  });

  server.delete('/api/projects/:id/generations', async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = z.object({ ids: z.array(z.string().min(1)).min(1).max(1000) }).strict().parse(req.body);
    const { project, projectRoot } = await deps.resolveProjectRoot(id);
    if (!project) return reply.code(404).send({ success: false, error: 'Project not found' });
    try {
      return { success: true, ...(await deleteGenerations(projectRoot, body.ids)) };
    } catch (error) {
      const blocked = (error as { blocked?: unknown }).blocked;
      if ((error as { statusCode?: number }).statusCode === 409 && blocked) {
        return reply.code(409).send({ success: false, error: (error as Error).message, blocked });
      }
      throw error;
    }
  });
}
