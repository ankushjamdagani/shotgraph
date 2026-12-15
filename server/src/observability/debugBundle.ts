import { TRACE_ID_PATTERN } from '../domain/traceId.js';
import { readOutputLineage, type AtGeneration } from './lineageAtGeneration.js';
import { hashPayloadValue, sanitizeStoredSpanTree, type PayloadMode } from './remoteExporter.js';
import { outputRatingKey, readRatings, type RatingOutputKind, type RatingRecord } from './ratingLog.js';
import { parseOutputSelector, resolveProjectOutput } from './ratings.js';
import { redact, redactText, scrubPaths } from './redact.js';
import { lineage, loadTrace } from './traceStore.js';
import type { FilmProject } from '../services/projectService.js';

export const MAX_BUNDLE_TRACES = 200;
export const MAX_BUNDLE_BYTES = 20 * 1024 * 1024;
export const DEBUG_BUNDLE_NOTE =
  '`lineage` reflects the current graph. `lineageAtGeneration` is the graph context recorded when the output was made '
  + '(storyboard frames and skill-generated node text only); null with a `missing` entry when it was not recorded, '
  + 'is unreadable, or did not fit.';

export type LineageAtGenerationMissingReason = 'over_budget' | 'not_recorded' | 'unreadable';

export type DebugBundleMissingEntry =
  | { traceId: string; reason: 'missing' | 'limit' }
  | { kind: 'lineageAtGeneration'; reason: LineageAtGenerationMissingReason };

export interface DebugBundle {
  generatedAt: string;
  project: { id: string; name: string };
  output: { kind: RatingOutputKind; id: string; traceId?: string };
  note: string;
  lineage: Awaited<ReturnType<typeof lineage>>;
  lineageAtGeneration: AtGeneration | null;
  traces: Record<string, NonNullable<Awaited<ReturnType<typeof loadTrace>>>>;
  ratings: Record<string, RatingRecord>;
  missing: DebugBundleMissingEntry[];
}

export interface BuildDebugBundleOptions {
  env?: NodeJS.ProcessEnv;
  maxTraces?: number;
  maxBytes?: number;
  now?: string;
  /** Selects one generation of the output (its generated history for `node`); must be stamped on it, else 422. */
  traceId?: string;
}

function collectNodeTraceIds(
  project: FilmProject,
  nodeId: string,
  planId: string | undefined,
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
  for (const frame of node.keyframes?.takes ?? []) {
    if (frame.traceId && TRACE_ID_PATTERN.test(frame.traceId)) sink.add(frame.traceId);
  }
  if (planId) {
    const panel = node.shotList?.find((entry) => entry.id === planId);
    if (panel) {
      for (const frame of [panel.frame, ...(panel.frameTakes ?? [])]) {
        if (frame?.traceId && TRACE_ID_PATTERN.test(frame.traceId)) sink.add(frame.traceId);
      }
    }
  }
}

/**
 * Structural keys whose string values (and arrays of strings) are ids, enums, sources or metadata: kept in hashes
 * mode. Matched by key name at any depth, so no direction field name may appear here (guarded by a test).
 */
export const LINEAGE_KEEP_KEYS: ReadonlySet<string> = new Set([
  // ids and references
  'nodeId', 'planId', 'targetNodeId', 'id', 'frameId', 'traceId', 'frameTraceId', 'lastTraceId', 'forNodeId', 'chain',
  'nodeIds', 'planIds', 'snapshot', 'capturedAt', 'referenceAssetId', 'referenceVariantId', 'subjectAssetIds',
  // graph structure, direction sources and trace summary metadata
  'stage', 'field', 'via', 'skillId', 'traceAt', 'name', 'span', 'code', 'status', 'start', 'file',
  // panel enums
  'aspectRatio', 'shotSize', 'lens', 'transition',
]);
/** Keys whose object or array values are lineage structure: walked, so their own keys decide what is kept. */
const LINEAGE_CONTAINER_KEYS = new Set([
  'steps', 'chain', 'trace', 'frameTrace', 'errors', 'panel', 'direction', 'treatment', 'lookShift', 'fields', 'overridden', 'directionNodes', 'inputs',
  'ref', 'snapshot',
]);

/**
 * The one export projection for lineage data in the debug bundle: the current-graph `lineage` and
 * `lineageAtGeneration` both go through it. Every string is redacted (`redactText`) and path-scrubbed
 * (`scrubPaths`) and secret-named keys are masked. In hashes mode, field names, node ids, sources and other
 * structural values (`LINEAGE_KEEP_KEYS`) are kept; every other string (prompts, node text, direction values,
 * panel authoring text, titles, error messages) becomes a `sha256:` hash, and an object or array under a
 * non-structural key is hashed whole. Numbers, booleans and null are kept.
 */
export function sanitizeLineageForExport<T>(value: T, mode: PayloadMode, projectRoot?: string): T {
  const clean = (text: string) => scrubPaths(redactText(text), projectRoot);
  const hashed = (text: string) => (mode === 'hashes' ? hashPayloadValue(text) : text);
  const deepClean = (item: unknown): unknown => {
    if (typeof item === 'string') return clean(item);
    if (Array.isArray(item)) return item.map(deepClean);
    if (item && typeof item === 'object') return Object.fromEntries(Object.entries(item).map(([key, child]) => [key, deepClean(child)]));
    return item;
  };
  const walk = (item: unknown, key: string | undefined): unknown => {
    if (item === null || item === undefined || typeof item === 'number' || typeof item === 'boolean') return item;
    if (typeof item === 'string') return key !== undefined && LINEAGE_KEEP_KEYS.has(key) ? clean(item) : hashed(clean(item));
    if (typeof item !== 'object') return undefined;
    const structural = key === undefined || LINEAGE_CONTAINER_KEYS.has(key) || (Array.isArray(item) && LINEAGE_KEEP_KEYS.has(key));
    if (!structural) return mode === 'hashes' ? hashPayloadValue(JSON.stringify(deepClean(item))) : deepClean(item);
    if (Array.isArray(item)) return item.map((child) => walk(child, key));
    return Object.fromEntries(Object.entries(item).map(([childKey, child]) => [childKey, walk(child, childKey)]));
  };
  return redact(walk(value, undefined)) as T;
}

/**
 * Hashes mode is for sharing a bundle off the machine: every remaining string in a trace (span attributes such as
 * `studio.project.root`, output paths, the summary's `file`) goes through `scrubPaths`. Payload attributes are
 * already hashed by `sanitizeStoredSpanTree`, so this only touches values left in the clear.
 */
function scrubPathsDeep<T>(value: T, projectRoot: string): T {
  if (typeof value === 'string') return scrubPaths(value, projectRoot) as T;
  if (Array.isArray(value)) return value.map((item) => scrubPathsDeep(item, projectRoot)) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, scrubPathsDeep(child, projectRoot)])) as T;
  }
  return value;
}

const LINEAGE_MISSING_REASONS: LineageAtGenerationMissingReason[] = ['over_budget', 'not_recorded', 'unreadable'];
const entryBytes = (entry: DebugBundleMissingEntry) => Buffer.byteLength(JSON.stringify(entry) + ',', 'utf8');

function bundleTooLarge(maxBytes: number) {
  return Object.assign(new Error(`The debug bundle would exceed ${maxBytes} bytes even without traces.`), { statusCode: 413 });
}

export async function buildDebugBundle(
  project: FilmProject,
  rawOutput: string,
  options: BuildDebugBundleOptions = {},
): Promise<{ bundle: DebugBundle; filename: string }> {
  const { kind, id } = parseOutputSelector(rawOutput);
  const resolved = resolveProjectOutput(project, kind, id, options.traceId);

  // Project-scoped only (`includeShared: false`): never pull from `~/.studio/runs`.
  const chain = await lineage(project, resolved.nodeId, resolved.planId, { includeShared: false, frameId: kind === 'frame' ? id : undefined });
  const atGeneration = await readOutputLineage(project, resolved);

  const candidateTraceIds = new Set<string>();
  for (const tid of resolved.validTraceIds) {
    if (TRACE_ID_PATTERN.test(tid)) candidateTraceIds.add(tid);
  }
  for (const step of chain?.steps ?? []) {
    if (step.traceId && TRACE_ID_PATTERN.test(step.traceId)) candidateTraceIds.add(step.traceId);
    if (step.panel?.frameTraceId && TRACE_ID_PATTERN.test(step.panel.frameTraceId)) {
      candidateTraceIds.add(step.panel.frameTraceId);
    }
    collectNodeTraceIds(project, step.nodeId, step.panel?.id ?? (step.nodeId === resolved.nodeId ? resolved.planId : undefined), candidateTraceIds);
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

  const bundleBase: DebugBundle = {
    generatedAt: options.now ?? new Date().toISOString(),
    project: redact({ id: project.id, name: project.name }),
    output: redact({ kind, id, ...(resolved.traceId ? { traceId: resolved.traceId } : {}) }),
    note: DEBUG_BUNDLE_NOTE,
    lineage: sanitizeLineageForExport(chain, mode, project.projectRoot),
    lineageAtGeneration: null,
    traces: {},
    ratings,
    missing: [],
  };

  // Reserve up front the bytes of every manifest entry the bundle could end up with: one per candidate trace
  // (the longer `missing` reason) and one for `lineageAtGeneration` (its longest reason). Entries that are not
  // used leave slack, so the final bundle never exceeds `maxBytes`.
  let manifestReserve = Math.max(...LINEAGE_MISSING_REASONS.map(reason => entryBytes({ kind: 'lineageAtGeneration', reason })));
  for (const traceId of candidateTraceIds) manifestReserve += entryBytes({ traceId, reason: 'missing' });
  const baseBytes = Buffer.byteLength(JSON.stringify(bundleBase), 'utf8');
  if (baseBytes + manifestReserve > maxBytes) throw bundleTooLarge(maxBytes);

  let traceBytes = 0;
  let includedCount = 0;
  for (const traceId of candidateTraceIds) {
    if (includedCount >= maxTraces) {
      bundleBase.missing.push({ traceId, reason: 'limit' });
      continue;
    }
    const loaded = await loadTrace(project.projectRoot, traceId, { includeShared: false });
    if (!loaded) {
      bundleBase.missing.push({ traceId, reason: 'missing' });
      continue;
    }
    const tree = sanitizeStoredSpanTree(loaded.tree, mode);
    const sanitizedTrace = redact(mode === 'hashes'
      ? {
        summary: scrubPathsDeep({
          ...loaded.summary,
          // Error messages are free text, like the lineage summaries' errors: hashed, not shown.
          errors: loaded.summary.errors.map((error) => (error.message ? { ...error, message: hashPayloadValue(redactText(error.message)) } : error)),
        }, project.projectRoot),
        tree: scrubPathsDeep(tree, project.projectRoot),
      }
      : { ...loaded, tree });
    const bytes = Buffer.byteLength(JSON.stringify(traceId) + ':' + JSON.stringify(sanitizedTrace) + ',', 'utf8');
    if (baseBytes + manifestReserve + traceBytes + bytes > maxBytes) {
      bundleBase.missing.push({ traceId, reason: 'limit' });
      continue;
    }
    bundleBase.traces[traceId] = sanitizedTrace;
    traceBytes += bytes;
    includedCount += 1;
  }

  // Admit the snapshot last, only if the final serialized bundle (without its manifest entry) still fits.
  if (atGeneration.atGeneration) {
    bundleBase.lineageAtGeneration = sanitizeLineageForExport(atGeneration.atGeneration, mode, project.projectRoot);
    if (Buffer.byteLength(JSON.stringify(bundleBase), 'utf8') > maxBytes) {
      bundleBase.lineageAtGeneration = null;
      bundleBase.missing.push({ kind: 'lineageAtGeneration', reason: 'over_budget' });
    }
  } else {
    bundleBase.missing.push({ kind: 'lineageAtGeneration', reason: atGeneration.atGenerationMissing });
  }
  // Invariant guard, unreachable today: every addition above is admitted only if the bundle still fits. Kept so a
  // future change that skips that check fails with a 413 instead of returning an oversized bundle.
  if (Buffer.byteLength(JSON.stringify(bundleBase), 'utf8') > maxBytes) throw bundleTooLarge(maxBytes);

  const safeTarget = `${kind}-${id}`.replace(/[^A-Za-z0-9._-]+/g, '_');
  return {
    bundle: bundleBase,
    filename: `debug-bundle-${safeTarget}.json`,
  };
}
