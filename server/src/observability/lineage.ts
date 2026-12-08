import { currentTraceId, recordEvent } from './trace.js';

/**
 * Lineage stamps: every node whose content came from a generation records the trace that produced it
 * (`artifacts.metadata.lastTraceId`). From any asset you can open that trace, see which upstream nodes fed the
 * prompt, read *their* `lastTraceId`, and walk back to the idea.
 */

type MetadataCarrier = { artifacts: { metadata?: Record<string, any> } };

export function stampTrace(node: MetadataCarrier | undefined, traceId = currentTraceId(), skillId?: string) {
  if (!node || !traceId) return;
  node.artifacts.metadata = {
    ...(node.artifacts.metadata ?? {}),
    lastTraceId: traceId,
    lastTraceAt: new Date().toISOString(),
    ...(skillId ? { lastSkillId: skillId } : {}),
  };
}

/**
 * Most HUDs run a skill with `autoAttach: false`, let the user review, then save with a node PATCH. The PATCH is
 * a different request (and trace), so remember which skill trace last produced a result for each target node.
 */
const RECENT_MS = 60 * 60_000;
const recent = new Map<string, { traceId: string; skillId: string; at: number }>();
const keyOf = (projectId: string, nodeId: string) => `${projectId}:${nodeId}`;

export function rememberSkillTrace(projectId: string, nodeId: string, skillId: string, traceId = currentTraceId()) {
  if (!traceId) return;
  recent.set(keyOf(projectId, nodeId), { traceId, skillId, at: Date.now() });
  if (recent.size > 2000) recent.delete(recent.keys().next().value!);
}

/** Take (and forget) the skill trace whose result this save most likely applies. */
export function consumeSkillTrace(projectId: string, nodeId: string) {
  const key = keyOf(projectId, nodeId);
  const entry = recent.get(key);
  if (!entry) return undefined;
  recent.delete(key);
  if (Date.now() - entry.at > RECENT_MS) return undefined;
  recordEvent('lineage.applies_skill_trace', { sourceTraceId: entry.traceId, skillId: entry.skillId });
  return entry;
}
