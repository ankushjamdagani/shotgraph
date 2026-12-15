import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { switchAngle } from '../services/filmTimeline.js';
import { ProjectService, type FilmProject } from '../services/projectService.js';
import { syncAssemblyUsage } from '../services/assembly.js';

export function registerTimelineAngleRoutes(server: FastifyInstance,
  resolveProjectRoot: (id: string) => Promise<{ project?: FilmProject }>) {
  server.post('/api/projects/:id/timelines/:timelineId/placements/:placementId/angle', async (req, reply) => {
    const { id, timelineId, placementId } = req.params as { id: string; timelineId: string; placementId: string };
    const input = z.object({
      panelId: z.string().min(1), baseRevision: z.number().int().nonnegative(),
    }).strict().safeParse(req.body);
    if (!input.success) return reply.code(400).send({ error: 'Invalid angle request.' });
    const { project } = await resolveProjectRoot(id);
    if (!project) return reply.code(404).send({ error: 'Project not found.' });
    const updated = await ProjectService.mutateProject(project.projectRoot, fresh => {
      if ((fresh.revision ?? 0) !== input.data.baseRevision) {
        throw Object.assign(new Error('Project changed. Reload before switching angles.'), { statusCode: 409 });
      }
      switchAngle(fresh, timelineId, placementId, input.data.panelId);
      syncAssemblyUsage(fresh);
    }, { historyLabel: 'Switched placement angle' });
    return { project: updated };
  });
}
