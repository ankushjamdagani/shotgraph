import type { FastifyInstance } from 'fastify';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import { treatmentFieldsSchema } from '../domain/treatment.js';
import { captureShotTreatment, markTreatmentChanges } from '../services/directorSequence.js';
import { getDefaultPortsForType } from '../services/graphEngine.js';
import { ProjectService, type FilmProject, type VersionNode } from '../services/projectService.js';

export interface TreatmentRouteDeps {
  resolveProjectRoot: (id: string) => Promise<{ projectRoot: string; project?: FilmProject }>;
}

const treatmentLinkBodySchema = z
  .object({
    revision: z.number().int().nonnegative(),
    treatmentId: z.string(),
    storyId: z.string(),
    remove: z.boolean().optional(),
  })
  .strict();

export function assertTreatmentPatchStage(
  existing: VersionNode | undefined,
  nodePatch: { treatment?: unknown; lookShift?: unknown },
): { statusCode: number; error: string } | undefined {
  if (nodePatch.treatment !== undefined && existing?.stage !== 'treatment') {
    return { statusCode: 422, error: 'Treatment fields belong to a Treatment node.' };
  }
  if (nodePatch.lookShift !== undefined && existing?.stage !== 'scene') {
    return { statusCode: 422, error: 'Look shift belongs to a Scene node.' };
  }
  return undefined;
}

export function registerTreatmentRoutes(server: FastifyInstance, deps: TreatmentRouteDeps) {
  server.post('/api/projects/:id/treatment-links', async (req, reply) => {
    const { id } = req.params as { id: string };
    const { revision, treatmentId, storyId, remove } = treatmentLinkBodySchema.parse(req.body);
    const { project } = await deps.resolveProjectRoot(id);
    if (!project) {
      return reply.code(404).send({ success: false, error: 'Project not found.' });
    }
    const source = project.nodes[treatmentId];
    const destination = project.nodes[storyId];
    if (!source || source.stage !== 'treatment' || !destination || destination.stage !== 'story') {
      return reply.code(400).send({ success: false, error: 'Connect a Treatment to a Story.' });
    }
    if (revision !== (project.revision ?? 0)) {
      return reply.code(409).send({ success: false, error: 'Project changed. Review the connection again.' });
    }
    const existing = Object.values(project.edges ?? {}).find(
      (edge) => edge.type === 'treatment' && edge.targetNodeId === storyId,
    );
    if (remove && existing?.sourceNodeId !== treatmentId) {
      return reply.code(409).send({ success: false, error: 'Treatment connection not found for this Story.' });
    }
    const before = captureShotTreatment(project);
    project.edges ??= {};
    if (existing) delete project.edges[existing.id];
    if (!remove) {
      const edgeId = 'edge_' + nanoid(12);
      destination.inputPorts = { ...getDefaultPortsForType('story').inputPorts, ...destination.inputPorts };
      source.outputPorts = { ...getDefaultPortsForType('treatment').outputPorts, ...source.outputPorts };
      project.edges[edgeId] = {
        id: edgeId,
        sourceNodeId: treatmentId,
        sourcePortId: 'out_treatment',
        targetNodeId: storyId,
        targetPortId: 'in_treatment',
        type: 'treatment',
      };
    }
    markTreatmentChanges(project, before);
    await ProjectService.saveProject(project);
    return { success: true, project };
  });
}

export { treatmentFieldsSchema };
