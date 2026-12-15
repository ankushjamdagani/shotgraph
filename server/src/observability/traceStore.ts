import { resolvePlan } from '../domain/shotPlan.js';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { isTraceId } from '../domain/traceId.js';
import { isBlobRef, runsRoot, type StoredSpan } from './localSink.js';
import { readRatings, type RatingValue } from './ratingLog.js';
import { ATTR } from './trace.js';
import { isInside, readContainedFile } from '../services/fileSafety.js';
import { effectiveDirectionTrace, resolveHierarchyChain } from '../domain/direction.js';
import type { FilmProject, VersionNode } from '../services/projectService.js';

/** Reading side of the local trace store: list, load as a tree, and walk lineage from a node back to the idea. */

export interface SpanNode extends StoredSpan {
  children: SpanNode[];
}

export interface TraceSummary {
  traceId: string;
  name: string;
  action?: string;
  start: string;
  durationMs: number;
  status: 'ok' | 'error' | 'unset';
  /** A user stopped the run (not a failure). */
  cancelled: boolean;
  spanCount: number;
  errors: { span: string; message?: string; code?: string }[];
  llmCalls: number;
  imageCalls: number;
  nodeIds: string[];
  panelIds: string[];
  file: string;
}

async function datedDirs(root: string) {
  const entries = await fs.readdir(root, { withFileTypes: true }).catch(() => []);
  return entries.filter(entry => entry.isDirectory() && /^\d{4}-\d{2}-\d{2}$/.test(entry.name)).map(entry => entry.name).sort().reverse();
}

export async function findTraceFile(
  projectRoot: string | undefined,
  traceId: string,
  options: { includeShared?: boolean } = {},
): Promise<string | undefined> {
  if (!isTraceId(traceId)) return undefined;
  const includeShared = options.includeShared !== false;
  const roots = projectRoot
    ? [runsRoot(projectRoot), ...(includeShared ? [runsRoot(undefined)] : [])]
    : includeShared
      ? [runsRoot(undefined)]
      : [];
  for (const root of roots) {
    for (const dir of await datedDirs(root)) {
      const file = path.join(root, dir, `${traceId}.jsonl`);
      if (await fs.access(file).then(() => true, () => false)) return file;
    }
  }
  return undefined;
}

export async function readSpans(file: string): Promise<StoredSpan[]> {
  const text = await fs.readFile(file, 'utf8');
  return parseSpans(text);
}

function parseSpans(text: string): StoredSpan[] {
  return text.split('\n').filter(Boolean).flatMap(line => {
    try { return [JSON.parse(line) as StoredSpan]; } catch { return []; }
  });
}

export const MAX_BLOB_BYTES = 8 * 1024 * 1024;
export const MAX_TRACE_BYTES = 32 * 1024 * 1024;

/**
 * A runs root is trusted only when it is not a symlink escape: for a project it must resolve inside the
 * project's canonical root. Returns false when it cannot be verified.
 */
async function runsRootTrusted(runs: string, projectRoot: string | undefined): Promise<boolean> {
  if (!projectRoot) return true;
  try {
    return isInside(await fs.realpath(projectRoot), await fs.realpath(runs));
  } catch { return false; }
}

/**
 * Spans of one trace file given relative to the trusted runs root, read through canonical containment.
 * A trace file that is symlinked outside the root, oversized or missing yields no spans.
 */
export async function readTraceSpans(
  runs: string,
  traceFileRel: string,
  options: { maxBytes?: number; projectRoot?: string } = {},
): Promise<StoredSpan[]> {
  if (!await runsRootTrusted(runs, options.projectRoot)) return [];
  const text = await readContainedFile(runs, traceFileRel, { maxBytes: options.maxBytes ?? MAX_TRACE_BYTES });
  return text === undefined ? [] : parseSpans(text);
}

/** Which trusted runs root a trace file found by `findTraceFile` lives under. */
function runsRootOfFile(projectRoot: string | undefined, file: string) {
  if (projectRoot) {
    const own = path.resolve(runsRoot(projectRoot));
    if (isInside(own, path.resolve(file))) return { runs: own, projectRoot };
  }
  return { runs: path.resolve(runsRoot(undefined)), projectRoot: undefined };
}

/** `readTraceSpans` for a file located by `findTraceFile(projectRoot, ...)`. */
export async function readFoundTraceSpans(projectRoot: string | undefined, file: string): Promise<StoredSpan[]> {
  const { runs, projectRoot: root } = runsRootOfFile(projectRoot, file);
  return readTraceSpans(runs, path.relative(runs, path.resolve(file)), { projectRoot: root });
}

/** Forces the caller to decide: a project whose runs dir must stay inside it, or a root with no project to check against (global store). */
export type BlobTrust = { projectRoot: string } | { trustedRoot: true };

/**
 * Replace `{ $blob }` references with their content (spilled because they were over 32KB). `runs` is the
 * trusted runs root from the caller (never derived from the trace file); `projectRoot` is given for
 * project traces so a `.studio/runs` symlinked outside the project is refused.
 */
export async function inlineBlobs(spans: StoredSpan[], runs: string, trust: BlobTrust): Promise<StoredSpan[]> {
  const trusted = await runsRootTrusted(runs, 'projectRoot' in trust ? trust.projectRoot : undefined);
  const load = async (value: unknown) => {
    if (!isBlobRef(value) || !trusted) return value;
    const text = await readContainedFile(runs, path.join('blobs', `${value.$blob}.txt`), { maxBytes: MAX_BLOB_BYTES });
    if (text === undefined) return value;
    try { return JSON.parse(text); } catch { return text; }
  };
  for (const span of spans) {
    for (const [key, value] of Object.entries(span.attributes)) span.attributes[key] = await load(value);
    for (const event of span.events) for (const [key, value] of Object.entries(event.attributes)) event.attributes[key] = await load(value);
  }
  return spans;
}

export function buildTree(spans: StoredSpan[]): SpanNode[] {
  const nodes = new Map(spans.map(span => [span.spanId, { ...span, children: [] as SpanNode[] }]));
  const roots: SpanNode[] = [];
  for (const node of nodes.values()) {
    const parent = node.parentSpanId ? nodes.get(node.parentSpanId) : undefined;
    if (parent) parent.children.push(node);
    else roots.push(node);
  }
  const sort = (list: SpanNode[]) => { list.sort((a, b) => a.start.localeCompare(b.start)); list.forEach(item => sort(item.children)); };
  sort(roots);
  return roots;
}

export function summarize(spans: StoredSpan[], file: string): TraceSummary | undefined {
  if (!spans.length) return undefined;
  const root = spans.find(span => !span.parentSpanId) ?? [...spans].sort((a, b) => a.start.localeCompare(b.start))[0]!;
  const ids = (key: string) => [...new Set(spans.map(span => span.attributes[key]).filter((value): value is string => typeof value === 'string'))];
  const start = spans.reduce((min, span) => (span.start < min ? span.start : min), root.start);
  const end = spans.reduce((max, span) => (span.end > max ? span.end : max), root.end);
  return {
    traceId: root.traceId,
    name: root.name,
    ...(typeof root.attributes[ATTR.action] === 'string' ? { action: root.attributes[ATTR.action] as string } : {}),
    start,
    durationMs: Math.round(Date.parse(end) - Date.parse(start)),
    status: spans.some(span => span.status === 'error') ? 'error' : root.status,
    cancelled: spans.some(span => span.attributes['studio.cancelled'] === true),
    spanCount: spans.length,
    errors: spans.filter(span => span.status === 'error').map(span => ({ span: span.name, message: span.statusMessage, code: span.attributes[ATTR.errorCode] as string | undefined })),
    llmCalls: spans.filter(span => span.kind === 'llm').length,
    imageCalls: spans.filter(span => span.kind === 'image').length,
    nodeIds: ids(ATTR.nodeId),
    panelIds: ids(ATTR.panelId),
    file,
  };
}

export async function loadTrace(
  projectRoot: string | undefined,
  traceId: string,
  options: { includeShared?: boolean; inlineBlobs?: boolean } = {},
) {
  const file = await findTraceFile(projectRoot, traceId, options);
  if (!file) return undefined;
  const { runs, projectRoot: root } = runsRootOfFile(projectRoot, file);
  const rawSpans = await readTraceSpans(runs, path.relative(runs, path.resolve(file)), { projectRoot: root });
  const spans = options.inlineBlobs === false
    ? rawSpans
    : await inlineBlobs(rawSpans, runs, root ? { projectRoot: root } : { trustedRoot: true });
  const summary = summarize(spans, file);
  return summary ? { summary, tree: buildTree(spans) } : undefined;
}

export async function readTraceBlob(
  projectRoot: string | undefined,
  traceId: string,
  blobId: string,
  options: { includeShared?: boolean } = {},
): Promise<string | undefined> {
  if (!/^[0-9a-f]{64}$/.test(blobId)) return undefined;
  const file = await findTraceFile(projectRoot, traceId, options);
  if (!file) return undefined;
  const { runs, projectRoot: root } = runsRootOfFile(projectRoot, file);
  if (!await runsRootTrusted(runs, root)) return undefined;
  return readContainedFile(runs, path.join('blobs', `${blobId}.txt`), { maxBytes: MAX_BLOB_BYTES });
}

export async function listTraces(projectRoot: string, filter: { nodeId?: string; panelId?: string; limit?: number; status?: 'error'; includeCancelled?: boolean; rating?: RatingValue } = {}): Promise<TraceSummary[]> {
  const limit = Math.min(Math.max(filter.limit ?? 50, 1), 500);
  const ratedTraceIds = filter.rating
    ? new Set(Object.values(await readRatings(projectRoot)).filter(r => r.value === filter.rating).map(r => r.output.traceId))
    : undefined;
  if (ratedTraceIds && ratedTraceIds.size === 0) return [];
  const root = runsRoot(projectRoot);
  const out: TraceSummary[] = [];
  for (const dir of await datedDirs(root)) {
    const files = await fs.readdir(path.join(root, dir)).catch(() => []);
    const stats = await Promise.all(files.filter(file => file.endsWith('.jsonl')).map(async file => {
      const full = path.join(root, dir, file);
      return { full, mtime: (await fs.stat(full).catch(() => undefined))?.mtimeMs ?? 0 };
    }));
    for (const { full } of stats.sort((a, b) => b.mtime - a.mtime)) {
      const summary = summarize(await readSpans(full), full);
      if (!summary) continue;
      if (filter.nodeId && !summary.nodeIds.includes(filter.nodeId)) continue;
      if (filter.panelId && !summary.panelIds.includes(filter.panelId)) continue;
      if (filter.status && summary.status !== filter.status && !(filter.includeCancelled && summary.cancelled)) continue;
      if (ratedTraceIds && !ratedTraceIds.has(summary.traceId)) continue;
      out.push(summary);
      if (out.length >= limit) return out;
    }
  }
  return out;
}

export interface LineageStep {
  nodeId: string;
  stage: string;
  title?: string;
  /** Trace that last generated this node's content, if any. */
  traceId?: string;
  traceAt?: string;
  skillId?: string;
  trace?: TraceSummary;
  /** Present for the starting storyboard node when a panel was asked for. */
  panel?: { id: string; frameTraceId?: string; frameTrace?: TraceSummary; prompt?: string; frameId?: string };
}

function stepFor(node: VersionNode): LineageStep {
  const metadata = node.artifacts?.metadata ?? {};
  return {
    nodeId: node.id,
    stage: node.stage,
    ...(node.title ? { title: node.title } : {}),
    ...(typeof metadata.lastTraceId === 'string' ? { traceId: metadata.lastTraceId } : {}),
    ...(typeof metadata.lastTraceAt === 'string' ? { traceAt: metadata.lastTraceAt } : {}),
    ...(typeof metadata.lastSkillId === 'string' ? { skillId: metadata.lastSkillId } : {}),
  };
}

/**
 * Pure part of `lineage`: the target-first chain back to the idea, the effective direction with its field
 * sources, and the direction nodes outside the chain that supplied fields. Undefined for an unknown node.
 */
export function lineageChain(project: FilmProject, nodeId: string) {
  const target = project.nodes[nodeId];
  if (!target) return undefined;
  const chain = resolveHierarchyChain(project, target).reverse();
  const direction = effectiveDirectionTrace(project, target);
  const directionNodes = [...new Set(direction.fields.map(field => field.nodeId).filter((id): id is string => Boolean(id) && !chain.some(node => node.id === id)))]
    .map(id => project.nodes[id]).filter((node): node is VersionNode => Boolean(node));
  return { target, chain, direction, directionNodes };
}

/**
 * From a node (and optionally one storyboard panel) back to the idea: every upstream node with the trace that
 * last generated it, plus the direction nodes that supplied the effective look/mood/notes.
 */
export async function lineage(
  project: FilmProject,
  nodeId: string,
  panelId?: string,
  options: { includeShared?: boolean; frameId?: string } = {},
) {
  const resolved = lineageChain(project, nodeId);
  if (!resolved) return undefined;
  const { target, chain, direction } = resolved;
  const summaryOf = async (traceId?: string) => {
    if (!traceId) return undefined;
    const file = await findTraceFile(project.projectRoot, traceId, options);
    return file ? summarize(await readFoundTraceSpans(project.projectRoot, file), file) : undefined;
  };
  const steps: LineageStep[] = [];
  for (const node of chain) {
    const step = stepFor(node);
    step.trace = await summaryOf(step.traceId);
    if (node.id === target.id && node.keyframes) {
      const keys = node.keyframes;
      const plan = resolvePlan(project.nodes, node.id)?.plan;
      const frame = keys.takes.find(t => t.id === options.frameId) ?? keys.takes.find(t => t.traceId && t.traceId === step.traceId) ?? keys.takes.find(t => t.id === keys.selection.startFrameId);
      if (plan && (!panelId || panelId === plan.id)) step.panel = { id: plan.id, frameId: frame?.id, frameTraceId: frame?.traceId, frameTrace: await summaryOf(frame?.traceId), prompt: frame?.prompt };
    } else if (node.id === target.id && panelId) {
      const panel = node.storyboardPanels?.find(entry => entry.id === panelId);
      if (panel) step.panel = { id: panel.id, frameId: panel.frame?.id, frameTraceId: panel.frame?.traceId, frameTrace: await summaryOf(panel.frame?.traceId), prompt: panel.frame?.prompt };
    }
    steps.push(step);
  }
  const directionNodes = resolved.directionNodes.map(stepFor);
  return { nodeId, panelId, steps, direction, directionNodes };
}
