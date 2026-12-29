import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { timingPlan } from '../domain/panelTiming.js';
import { followPlans } from '../services/scenePrevisNode.js';
import { asStep } from '../services/projectUndo.js';
import { ProjectService, type FilmProject } from '../services/projectService.js';

export function registerTimelineTimingRoutes(server: FastifyInstance,
  resolveProjectRoot: (id: string) => Promise<{ project?: FilmProject }>) {
  server.post('/api/projects/:id/timelines/:timelineId/timing-writeback', async (req, reply) => {
    const { id, timelineId } = req.params as { id: string; timelineId: string };
    const input = z.object({
      placementIds: z.array(z.string().min(1)).max(1000).optional(),
      baseRevision: z.number().int().nonnegative(),
    }).strict().safeParse(req.body);
    if (!input.success) return reply.code(400).send({ error: 'Invalid timing request.' });
    const { project } = await resolveProjectRoot(id);
    const doc = project?.timelines[timelineId];
    if (!project || !doc) return reply.code(404).send({ error: 'Timeline not found.' });
    if (input.data.baseRevision !== (project.revision ?? 0)) return reply.code(409).send({ error: 'Project changed. Reload before writing timing.' });
    const { changed, ambiguous } = timingPlan(project, doc, input.data.placementIds);
    if (changed.some(change => change.toSec > 300)) return reply.code(422).send({ error: 'Shot plan duration exceeds 300 seconds.' });
    for (const change of changed) {
      const panel = project.nodes[change.ownerId].shotList!.find(entry => entry.id === change.planId)!;
      panel.duration = change.toSec;
    }
    for (const id of new Set(changed.map(change => change.ownerId))) followPlans(project, project.nodes[id]);
    if (changed.length) await ProjectService.saveProject(project, undefined, asStep(req.headers, { label: 'Took the shot lengths from the cut' }));
    return { changed: changed.map(({ planId, fromSec, toSec, needsReapproval }) =>
      ({ planId, fromSec, toSec, needsReapproval })), ambiguous };
  });
}
