import { z } from 'zod';
import { TRACE_ID_PATTERN } from './lineage.js';
import { hashPayloadValue, sanitizeStoredSpanTree, type PayloadMode } from './remoteExporter.js';
import {
  RATING_OUTPUT_KINDS,
  outputRatingKey,
  readRatings,
  resolveProjectOutput,
  type RatingOutputKind,
  type RatingRecord,
} from './ratings.js';
import { redact } from './redact.js';
import { lineage, loadTrace } from './traceStore.js';
import type { FilmProject } from '../services/projectService.js';

export const MAX_BUNDLE_TRACES = 200;
export const MAX_BUNDLE_BYTES = 20 * 1024 * 1024;
export const DEBUG_BUNDLE_NOTE =
  'Lineage reflects the current graph, not the graph at the time the output was made.';

export interface DebugBundleMissingEntry {
  traceId: string;
  reason: 'missing' | 'limit';
}

export interface DebugBundle {
  generatedAt: string;
  project: { id: string; name: string };
  output: { kind: RatingOutputKind; id: string; traceId?: string };
  note: string;
  lineage: Awaited<ReturnType<typeof lineage>>;
  traces: Record<string, NonNullable<Awaited<ReturnType<typeof loadTrace>>>>;
  ratings: Record<string, RatingRecord>;
  missing: DebugBundleMissingEntry[];
}

export interface BuildDebugBundleOptions {
  env?: NodeJS.ProcessEnv;
  maxTraces?: number;
  maxBytes?: number;
  now?: string;
}

const outputKindSchema = z.enum(RATING_OUTPUT_KINDS);

export function parseBundleOutput(rawOutput: string): { kind: RatingOutputKind; id: string } {
  const sep = rawOutput.indexOf(':');
  if (sep <= 0) {
    throw Object.assign(new Error('Expected output in <kind:id> format.'), { statusCode: 400 });
  }
  const kindRaw = rawOutput.slice(0, sep);
  const id = rawOutput.slice(sep + 1).trim();
  const parsedKind = outputKindSchema.safeParse(kindRaw);
  if (!parsedKind.success || !id) {
    throw Object.assign(new Error('Invalid debug bundle output identifier.'), { statusCode: 400 });
  }
  return { kind: parsedKind.data, id };
}

function collectNodeTraceIds(
  project: FilmProject,
  nodeId: string,
  panelId: string | undefined,
  sink: Set<string>,
) {
  const node = project.nodes[nodeId];
  if (!node) return;
  const meta = node.artifacts?.metadata;
  if (typeof meta?.lastTraceId === 'string' && TRACE_ID_PATTERN.test(meta.lastTraceId)) {
    sink.add(meta.lastTraceId);
  }
  if (Array.isArray(meta?.traceHistory)) {
    for (const entry of meta.traceHistory) {
      if (typeof entry?.traceId === 'string' && TRACE_ID_PATTERN.test(entry.traceId)) {
        sink.add(entry.traceId);
      }
    }
  }
  if (panelId) {
    const panel = node.storyboardPanels?.find((entry) => entry.id === panelId);
    if (panel) {
      for (const frame of [panel.frame, ...(panel.frameTakes ?? [])]) {
        if (frame?.traceId && TRACE_ID_PATTERN.test(frame.traceId)) sink.add(frame.traceId);
      }
    }
  }
}

type Lineage = Awaited<ReturnType<typeof lineage>>;
type Summary = NonNullable<NonNullable<Lineage>['steps'][number]['trace']>;

/** Lineage summaries carry the frame prompt and error status messages: payload, hashed like span trees. */
function hashSummary(summary: Summary | undefined): Summary | undefined {
  if (!summary) return summary;
  return { ...summary, errors: summary.errors.map(error => (error.message ? { ...error, message: hashPayloadValue(error.message) } : error)) };
}

const hashValue = (value: unknown) => (value === undefined || value === null ? value : hashPayloadValue(JSON.stringify(value)));

function hashLineagePayloads(chain: Lineage): Lineage {
  if (!chain) return chain;
  const { direction } = chain;
  return {
    ...chain,
    // Effective look/mood/notes text is creative content, like prompt sections; keep only field names and sources.
    direction: {
      ...direction,
      direction: Object.fromEntries(Object.entries(direction.direction).map(([key, value]) => [key, hashValue(value)])) as typeof direction.direction,
      fields: direction.fields.map(field => ({
        ...field,
        value: hashValue(field.value),
        overridden: field.overridden.map(item => ({ ...item, value: hashValue(item.value) })),
      })),
    },
    steps: chain.steps.map(step => ({
      ...step,
      trace: hashSummary(step.trace),
      ...(step.panel ? { panel: {
        ...step.panel,
        ...(step.panel.prompt ? { prompt: hashPayloadValue(step.panel.prompt) } : {}),
        frameTrace: hashSummary(step.panel.frameTrace),
      } } : {}),
    })),
  };
}

export async function buildDebugBundle(
  project: FilmProject,
  rawOutput: string,
  options: BuildDebugBundleOptions = {},
): Promise<{ bundle: DebugBundle; filename: string }> {
  const { kind, id } = parseBundleOutput(rawOutput);
  const resolved = resolveProjectOutput(project, kind, id);

  // Project-scoped only (`includeShared: false`): never pull from `~/.studio/runs`.
  const chain = await lineage(project, resolved.nodeId, resolved.panelId, { includeShared: false });

  const candidateTraceIds = new Set<string>();
  for (const tid of resolved.validTraceIds) {
    if (TRACE_ID_PATTERN.test(tid)) candidateTraceIds.add(tid);
  }
  for (const step of chain?.steps ?? []) {
    if (step.traceId && TRACE_ID_PATTERN.test(step.traceId)) candidateTraceIds.add(step.traceId);
    if (step.panel?.frameTraceId && TRACE_ID_PATTERN.test(step.panel.frameTraceId)) {
      candidateTraceIds.add(step.panel.frameTraceId);
    }
    collectNodeTraceIds(project, step.nodeId, step.panel?.id ?? (step.nodeId === resolved.nodeId ? resolved.panelId : undefined), candidateTraceIds);
  }
  for (const dn of chain?.directionNodes ?? []) {
    if (dn.traceId && TRACE_ID_PATTERN.test(dn.traceId)) candidateTraceIds.add(dn.traceId);
    collectNodeTraceIds(project, dn.nodeId, undefined, candidateTraceIds);
  }

  const env = options.env ?? process.env;
  const mode: PayloadMode = env.STUDIO_TRACE_PAYLOADS === 'hashes' ? 'hashes' : 'full';
  const maxTraces = options.maxTraces ?? MAX_BUNDLE_TRACES;
  const maxBytes = options.maxBytes ?? MAX_BUNDLE_BYTES;

  const allRatings = await readRatings(project.projectRoot);
  const chainKeys = new Set<string>([outputRatingKey({ kind, id })]);
  for (const step of chain?.steps ?? []) {
    chainKeys.add(outputRatingKey({ kind: 'node', id: step.nodeId }));
    if (step.panel?.frameId) chainKeys.add(outputRatingKey({ kind: 'frame', id: step.panel.frameId }));
  }
  for (const dn of chain?.directionNodes ?? []) {
    chainKeys.add(outputRatingKey({ kind: 'node', id: dn.nodeId }));
  }

  const ratings: Record<string, RatingRecord> = {};
  for (const key of chainKeys) {
    const entry = allRatings[key];
    if (!entry) continue;
    const redactedEntry = redact(entry);
    ratings[key] =
      mode === 'hashes' && redactedEntry.note
        ? { ...redactedEntry, note: hashPayloadValue(redactedEntry.note) }
        : redactedEntry;
  }

  const redactedLineage = redact(mode === 'hashes' ? hashLineagePayloads(chain) : chain);
  const bundleBase: DebugBundle = {
    generatedAt: options.now ?? new Date().toISOString(),
    project: redact({ id: project.id, name: project.name }),
    output: redact({ kind, id, ...(resolved.traceId ? { traceId: resolved.traceId } : {}) }),
    note: DEBUG_BUNDLE_NOTE,
    lineage: redactedLineage,
    traces: {},
    ratings,
    missing: [],
  };

  let runningBytes = Buffer.byteLength(JSON.stringify(bundleBase), 'utf8');
  let includedCount = 0;

  for (const traceId of candidateTraceIds) {
    const missingReserve = Buffer.byteLength(JSON.stringify({ traceId, reason: 'limit' }) + ',', 'utf8');
    if (includedCount >= maxTraces) {
      bundleBase.missing.push({ traceId, reason: 'limit' });
      runningBytes += missingReserve;
      continue;
    }

    const loaded = await loadTrace(project.projectRoot, traceId, { includeShared: false });
    if (!loaded) {
      const missEntry: DebugBundleMissingEntry = { traceId, reason: 'missing' };
      bundleBase.missing.push(missEntry);
      runningBytes += Buffer.byteLength(JSON.stringify(missEntry) + ',', 'utf8');
      continue;
    }

    const sanitizedTrace = redact({
      ...loaded,
      tree: sanitizeStoredSpanTree(loaded.tree, mode),
    });
    const entryBytes = Buffer.byteLength(
      JSON.stringify(traceId) + ':' + JSON.stringify(sanitizedTrace) + ',',
      'utf8',
    );

    if (runningBytes + entryBytes > maxBytes) {
      bundleBase.missing.push({ traceId, reason: 'limit' });
      runningBytes += missingReserve;
      continue;
    }

    bundleBase.traces[traceId] = sanitizedTrace;
    runningBytes += entryBytes;
    includedCount += 1;
  }

  const safeTarget = `${kind}-${id}`.replace(/[^A-Za-z0-9._-]+/g, '_');
  return {
    bundle: bundleBase,
    filename: `debug-bundle-${safeTarget}.json`,
  };
}
