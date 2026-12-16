import type { FastifyInstance } from 'fastify';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import { promisify } from 'node:util';
import { z } from 'zod';
import { containedPath } from '../services/fileSafety.js';
import { exportStatus } from '../services/exportHistory.js';
import type { FilmProject } from '../services/projectService.js';

/** The header Export popover: readiness and history for a cut, and Reveal in Finder for a past export. */
export function registerExportRoutes(server: FastifyInstance,
  resolveProjectRoot: (id: string) => Promise<{ project?: FilmProject }>) {
  server.get('/api/projects/:id/export-status', async (req, reply) => {
    const { id } = req.params as { id: string };
    const { cutId } = z.object({ cutId: z.string().min(1).optional() }).parse(req.query);
    const { project } = await resolveProjectRoot(id);
    if (!project) return reply.code(404).send({ success: false, error: 'Project not found.' });
    const cut = cutId ?? project.activeWorkingCutId;
    if (!cut || !project.timelines[cut]) return reply.code(404).send({ success: false, error: 'Timeline not found.' });
    return { success: true, ...(await exportStatus(project, cut)) };
  });

  server.post('/api/projects/:id/exports/:exportId/reveal', async (req, reply) => {
    const { id, exportId } = req.params as { id: string; exportId: string };
    const { project } = await resolveProjectRoot(id);
    const record = project?.exportHistory?.find((entry) => entry.id === exportId);
    if (!project || !record) return reply.code(404).send({ success: false, error: 'Export not found.' });
    const target = containedPath(project.projectRoot, record.path);
    if (!(await fs.stat(target).catch(() => undefined))) {
      return reply.code(410).send({ success: false, error: 'This export was moved or deleted.' });
    }
    // Tests and e2e runs must not open Finder windows on the machine running them.
    if (process.env.STUDIO_REVEAL_DISABLED === '1' || process.env.VITEST) return { success: true, revealed: false };
    if (process.platform === 'darwin') await promisify(execFile)('open', ['-R', target]);
    else await promisify(execFile)('xdg-open', [(await fs.stat(target)).isDirectory() ? target : containedPath(project.projectRoot, record.path.split('/').slice(0, -1).join('/') || '.')]);
    return { success: true };
  });
}
