import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { isTerminalJobStatus, listProjectJobs } from '../services/projectJobs.js';
import { cancelPrevisBatchJob } from '../services/previsBatch.js';
import type { FilmProject } from '../services/projectService.js';
import { revertStep, undoSession, undoState } from '../services/projectUndo.js';

export const UNDO_ROUTE = '/api/projects/:id/undo';

export function registerUndoRoutes(server: FastifyInstance, deps: {
  resolveProjectRoot: (projectId?: string) => Promise<{ projectRoot: string; project?: FilmProject | null }>;
}): void {
  /** What the tab can undo and redo next. */
  server.get(UNDO_ROUTE, async (req) => {
    const { id } = req.params as { id: string };
    const sessionId = undoSession(req.headers);
    return { success: true, history: sessionId ? undoState(id, sessionId) : {} };
  });

  server.post(UNDO_ROUTE, async (req, reply) => {
    const { id } = req.params as { id: string };
    const { direction, stepId } = z.object({ direction: z.enum(['undo', 'redo']), stepId: z.string().min(1) }).strict().parse(req.body);
    const sessionId = undoSession(req.headers);
    if (!sessionId) return reply.code(400).send({ success: false, error: 'Undo needs the tab it belongs to.' });
    const { project, projectRoot } = await deps.resolveProjectRoot(id);
    if (!project) return reply.code(404).send({ success: false, error: 'Project not found' });
    const saved = await revertStep(projectRoot, id, {
      sessionId, direction, stepId,
      running: async (current) => (await listProjectJobs(current)).filter((job) => !isTerminalJobStatus(job.status))
        .flatMap((job) => [job, ...(job.items ?? []).map((item) => ({ nodeId: item.nodeId }))]),
      stopJob: (jobId) => void cancelPrevisBatchJob(id, jobId),
    });
    return { success: true, project: saved, history: undoState(id, sessionId) };
  });
}
