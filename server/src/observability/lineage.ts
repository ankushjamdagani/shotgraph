import { z } from 'zod';
import { ATTR, currentScope, currentTraceId } from './trace.js';
import { findTraceFile, readSpans } from './traceStore.js';

/**
 * Lineage stamps and per-node generation history (`artifacts.metadata.traceHistory`, newest first, cap 20).
 * `lastTraceId` always points to the newest `generated` entry so downstream lineage walks back to the idea.
 */

export const TRACE_HISTORY_LIMIT = 20;
export const TRACE_ID_PATTERN = /^[0-9a-f]{32}$/;
export const appliedDraftsSchema = z.array(z.string().regex(TRACE_ID_PATTERN)).max(50);

export interface TraceHistoryEntry {
  traceId: string;
  action: string;
  skillId?: string;
  at: string;
  kind: 'generated' | 'manual-edit';
}

type MetadataCarrier = { artifacts: { metadata?: Record<string, any> } };

export interface StampTraceOptions {
  action?: string;
  skillId?: string;
  kind?: 'generated' | 'manual-edit';
  at?: string;
}

export function stampTrace(
  node: MetadataCarrier | undefined,
  traceId = currentTraceId(),
  skillIdOrOptions?: string | StampTraceOptions,
) {
  if (!node || !traceId || !TRACE_ID_PATTERN.test(traceId)) return;
  const opts: StampTraceOptions =
    typeof skillIdOrOptions === 'string' ? { skillId: skillIdOrOptions } : (skillIdOrOptions ?? {});
  const kind = opts.kind ?? 'generated';
  const action = opts.action ?? currentScope()?.action ?? (opts.skillId ? `skill.${opts.skillId}` : 'generation');
  const at = opts.at ?? new Date().toISOString();

  const existingMeta = node.artifacts.metadata ?? {};
  const prior = Array.isArray(existingMeta.traceHistory) ? (existingMeta.traceHistory as TraceHistoryEntry[]) : [];

  const entry: TraceHistoryEntry = {
    traceId,
    action,
    ...(opts.skillId ? { skillId: opts.skillId } : {}),
    at,
    kind,
  };
  const nextHistory = prior.some((item) => item?.traceId === traceId && item?.kind === kind)
    ? prior
    : kind === 'manual-edit' && prior[0]?.kind === 'manual-edit'
      ? [entry, ...prior.slice(1)].slice(0, TRACE_HISTORY_LIMIT)
      : [entry, ...prior].slice(0, TRACE_HISTORY_LIMIT);

  const newestGenerated = nextHistory.find((item) => item?.kind === 'generated');
  const nextMeta: Record<string, any> = {
    ...existingMeta,
    traceHistory: nextHistory,
  };
  if (newestGenerated) {
    nextMeta.lastTraceId = newestGenerated.traceId;
    nextMeta.lastTraceAt = newestGenerated.at;
    if (newestGenerated.skillId) nextMeta.lastSkillId = newestGenerated.skillId;
    else delete nextMeta.lastSkillId;
  }
  node.artifacts.metadata = nextMeta;
}

export interface ResolvedDraftAttribution {
  traceId: string;
  action: string;
  skillId?: string;
}

/**
 * Look up each applied draft trace's action and skillId within the project trace store (`includeShared: false`
 * ignores traces from the shared store with no projectRoot). Does not reject if a trace file is not on disk yet
 * (the local sink flushes in batches); keeps `fallbackAction` for those.
 */
export async function resolveAppliedDraftEntries(
  projectRoot: string | undefined,
  draftIds: string[],
  fallbackAction = 'draft.apply',
): Promise<ResolvedDraftAttribution[]> {
  return Promise.all(
    draftIds.map(async (traceId) => {
      const file = projectRoot
        ? await findTraceFile(projectRoot, traceId, { includeShared: false }).catch(() => undefined)
        : undefined;
      if (!file) return { traceId, action: fallbackAction };
      const spans = await readSpans(file).catch(() => []);
      const root = spans.find((span) => !span.parentSpanId) ?? spans[0];
      const skillSpan = spans.find((span) => typeof span.attributes['studio.skill.id'] === 'string');
      const action =
        (typeof root?.attributes[ATTR.action] === 'string' && (root.attributes[ATTR.action] as string)) ||
        (typeof skillSpan?.attributes['studio.skill.id'] === 'string' && `skill.${skillSpan.attributes['studio.skill.id']}`) ||
        root?.name ||
        fallbackAction;
      const skillId =
        typeof skillSpan?.attributes['studio.skill.id'] === 'string'
          ? (skillSpan.attributes['studio.skill.id'] as string)
          : undefined;
      return { traceId, action, ...(skillId ? { skillId } : {}) };
    }),
  );
}

/** Stamp either explicit applied drafts (`generated`) or a `manual-edit` entry for content changes. */
export function applyNodeSaveAttribution(
  node: MetadataCarrier | undefined,
  options: {
    appliedDrafts?: ResolvedDraftAttribution[];
    changesContent: boolean;
    requestTraceId?: string;
    requestAction?: string;
  },
) {
  if (!node) return;
  if (options.appliedDrafts?.length) {
    for (const draft of options.appliedDrafts) {
      stampTrace(node, draft.traceId, {
        action: draft.action,
        skillId: draft.skillId,
        kind: 'generated',
      });
    }
    return;
  }
  if (options.changesContent && options.requestTraceId) {
    stampTrace(node, options.requestTraceId, {
      action: options.requestAction ?? currentScope()?.action ?? 'manual-edit',
      kind: 'manual-edit',
    });
  }
}
