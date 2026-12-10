import { z } from 'zod';
import { TRACE_ID_PATTERN } from '../domain/traceId.js';
import { lineageRefSchema, readLineageSnapshot, type LineageRef, type LineageSnapshot } from './lineageSnapshot.js';
import { log } from './logger.js';
import { parseOutputSelector, resolveProjectOutput, type ResolvedProjectOutput } from './ratings.js';
import { lineage } from './traceStore.js';
import type { FilmProject } from '../services/projectService.js';

/**
 * Lineage at generation time: the graph-context snapshot an output's generation recorded (frames and
 * skill-generated node text). Unknown is never shown as a value: a missing or unusable snapshot is `null` plus
 * a reason. Reads never throw on bad stored data; only invalid requests raise 4xx errors.
 */

export interface AtGeneration {
  ref: LineageRef;
  snapshot: LineageSnapshot;
}

/** `not_recorded`: the output carries no ref (older output, cached result reused for another node, or a kind that does not capture lineage). `unreadable`: the ref is there but the snapshot cannot be used. */
export type AtGenerationMissing = 'not_recorded' | 'unreadable';

export type OutputLineage =
  | { atGeneration: AtGeneration; atGenerationMissing?: undefined }
  | { atGeneration: null; atGenerationMissing: AtGenerationMissing };

function mismatchError(message: string) {
  return Object.assign(new Error(message), { statusCode: 422 });
}

/** Load the snapshot an already-resolved output points to. Never throws. */
export async function readOutputLineage(project: FilmProject, resolved: ResolvedProjectOutput): Promise<OutputLineage> {
  if (!resolved.lineage) return { atGeneration: null, atGenerationMissing: 'not_recorded' };
  const ref = lineageRefSchema.safeParse(resolved.lineage);
  if (!ref.success) {
    log.warn({ nodeId: resolved.nodeId, issues: ref.error.issues }, 'lineage at generation: stored ref is malformed');
    return { atGeneration: null, atGenerationMissing: 'unreadable' };
  }
  const snapshot = await readLineageSnapshot(project.projectRoot, ref.data.snapshot);
  if (!snapshot) return { atGeneration: null, atGenerationMissing: 'unreadable' };
  if (snapshot.targetNodeId !== resolved.nodeId || snapshot.panelId !== resolved.panelId) {
    log.warn(
      { sha: ref.data.snapshot, nodeId: resolved.nodeId, panelId: resolved.panelId, snapshotNodeId: snapshot.targetNodeId, snapshotPanelId: snapshot.panelId },
      'lineage at generation: snapshot was captured for a different target',
    );
    return { atGeneration: null, atGenerationMissing: 'unreadable' };
  }
  return { atGeneration: { ref: ref.data, snapshot } };
}

export const lineageQuerySchema = z
  .object({
    panelId: z.string().optional(),
    output: z.string().min(3).max(240).optional(),
    traceId: z.string().regex(TRACE_ID_PATTERN).optional(),
  })
  .refine((query) => query.traceId === undefined || query.output !== undefined, {
    message: 'traceId selects a generation of an output; pass output too.',
    path: ['traceId'],
  });
export type LineageQuery = z.infer<typeof lineageQuerySchema>;

/**
 * Body of `GET /api/projects/:id/lineage/:nodeId`. Without `output` it is the current-graph lineage unchanged.
 * With `output=<kind:id>` (and `traceId` to pick one generation of a node) it adds `atGeneration` and, when that is
 * null, `atGenerationMissing`. The output must belong to `nodeId` (and `panelId` when given) and `traceId` to its
 * generated history, else a 422 error. Undefined when `nodeId` is not in the project.
 */
export async function lineageWithGeneration(project: FilmProject, nodeId: string, query: LineageQuery) {
  const current = await lineage(project, nodeId, query.panelId);
  if (!current) return undefined;
  if (query.output === undefined) return current;
  const { kind, id } = parseOutputSelector(query.output);
  let resolved: ResolvedProjectOutput;
  try {
    resolved = resolveProjectOutput(project, kind, id, query.traceId);
  } catch (error: any) {
    if (error?.statusCode === 404) throw mismatchError(`Output ${kind}:${id} does not belong to node "${nodeId}".`);
    throw error;
  }
  if (resolved.nodeId !== nodeId) throw mismatchError(`Output ${kind}:${id} does not belong to node "${nodeId}".`);
  if (query.panelId !== undefined && resolved.panelId !== query.panelId) {
    throw mismatchError(`Output ${kind}:${id} does not belong to panel "${query.panelId}".`);
  }
  return { ...current, ...(await readOutputLineage(project, resolved)) };
}
