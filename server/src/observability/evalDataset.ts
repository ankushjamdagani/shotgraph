import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { z } from 'zod';
import { isBlobRef, runsRoot, type StoredSpan } from './localSink.js';
import { log } from './logger.js';
import { LANGFUSE_RETRY_DELAYS_MS, langfuseTarget } from './otel.js';
import { latestRatingForTrace, outputRatingKey, readRatings, type RatedOutput, type RatingRecord } from './ratingLog.js';
import { redactText, sanitizeOutbound, scrubPaths } from './redact.js';
import { ATTR, recordEvent } from './trace.js';
import { findTraceFile, readTraceSpans } from './traceStore.js';
import { TRACE_ID_PATTERN } from '../domain/traceId.js';
import { atomicWrite, readOwnFile, serialized } from '../services/fileSafety.js';

/**
 * "Needs work" ratings → Langfuse eval dataset items (see docs/observability.md, "Eval dataset").
 *
 * Each output's latest persisted rating is reconciled against one dataset item with a stable id, through a
 * target-scoped intent log (`<project>/.studio/runs/eval-sync.json`) written before every send. A pending intent
 * survives crashes and outages and is retried by `reconcilePending()` (at startup and on a backoff timer).
 * Runs on its own per-output chain, independent of score mirroring.
 */

export const DEFAULT_EVAL_DATASET = 'studio-needs-work';
const OBSERVED_OUTPUT_MAX_CHARS = 2000;
const DEFAULT_SWEEP_BACKOFF_MS = [60_000, 5 * 60_000, 15 * 60_000];
const PRODUCER_KINDS = new Set(['llm', 'image', 'voice']);

export type EvalItemStatus = 'ACTIVE' | 'ARCHIVED';
export type EvalSyncOutcome = 'sent' | 'skipped' | 'failed' | 'noop';
type OutputRef = Pick<RatedOutput, 'kind' | 'id'>;

export interface EvalItemPayload {
  id: string;
  datasetName: string;
  status: EvalItemStatus;
  sourceTraceId: string;
  sourceObservationId?: string;
  input?: { prompt?: string; negativePrompt?: string; voiceText?: string; voiceDirection?: string };
  metadata: {
    projectId: string;
    outputKind: RatedOutput['kind'];
    outputId: string;
    provider?: string;
    model?: string;
    note?: string;
    ratedAt: string;
    observedOutput?: string;
  };
}

export interface EvalIntent {
  desired: EvalItemStatus;
  pending: boolean;
  everSent: boolean;
  /** `at` of the rating record this intent reconciles. */
  ratingAt: string;
  producer?: { sourceTraceId: string; sourceObservationId?: string };
  updatedAt: string;
}
type IntentLog = Record<string, Record<string, EvalIntent>>;

export interface EvalSyncOptions {
  env?: NodeJS.ProcessEnv;
  fetchFn?: typeof fetch;
  retryDelaysMs?: number[];
}
export interface EvalSyncConfig extends EvalSyncOptions {
  /** Retry sweep delays while any intent is pending; the last value repeats. */
  sweepBackoffMs?: number[];
}
export interface EvalProjectRef {
  projectRoot: string;
  projectId: string;
}

// ---------------------------------------------------------------- module state (reset by resetEvalSyncState)
let config: EvalSyncConfig = {};
const trackedProjects = new Map<string, string>(); // projectRoot → projectId
const chains = new Map<string, Promise<unknown>>();
const ensuredDatasets = new Set<string>();
let sweepTimer: NodeJS.Timeout | undefined;
let sweepAttempt = 0;
let sweepRunning: Promise<void> | undefined;

/** Set process-wide defaults (env, fetch, delays) used by rating-triggered syncs and the retry sweep. */
export function configureEvalSync(next: EvalSyncConfig) {
  config = { ...next };
}

function resolved(options: EvalSyncOptions = {}) {
  const env = options.env ?? config.env ?? process.env;
  return {
    env,
    fetchFn: options.fetchFn ?? config.fetchFn ?? fetch,
    retryDelaysMs: options.retryDelaysMs ?? config.retryDelaysMs ?? LANGFUSE_RETRY_DELAYS_MS,
  };
}

// ---------------------------------------------------------------- identity
export function evalTargetKey(target: { host: string; publicKey: string }, datasetName: string): string {
  return `${target.host}|${target.publicKey}|${datasetName}`;
}

/** Stable per-output item id. Langfuse item ids are unique per project across datasets, so the dataset is part of it. */
export function evalItemId(datasetName: string, projectId: string, output: OutputRef): string {
  return createHash('sha256').update(`eval-item\0${datasetName}\0${projectId}\0${output.kind}\0${output.id}`).digest('hex');
}

export function evalSyncFile(projectRoot: string): string {
  return path.join(runsRoot(projectRoot), 'eval-sync.json');
}

function targetOf(env: NodeJS.ProcessEnv) {
  const lf = langfuseTarget(env);
  if (!lf) return undefined;
  const datasetName = env.STUDIO_LANGFUSE_EVAL_DATASET?.trim() || DEFAULT_EVAL_DATASET;
  return { ...lf, datasetName, key: evalTargetKey({ host: lf.host, publicKey: env.LANGFUSE_PUBLIC_KEY! }, datasetName) };
}

// ---------------------------------------------------------------- intent log
const intentSchema = z.object({
  desired: z.enum(['ACTIVE', 'ARCHIVED']),
  pending: z.boolean(),
  everSent: z.boolean(),
  ratingAt: z.string().min(1),
  producer: z.object({ sourceTraceId: z.string().regex(TRACE_ID_PATTERN), sourceObservationId: z.string().min(1).optional() }).strict().optional(),
  updatedAt: z.string(),
}).strict();

/** Keep only well-formed `target → item → intent` entries; anything else is dropped with a warning. */
function validIntents(parsed: unknown, file: string): IntentLog {
  const out: IntentLog = {};
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    log.warn({ file }, 'eval-sync.json is not an object; ignoring its contents');
    return out;
  }
  let dropped = 0;
  for (const [targetKey, namespace] of Object.entries(parsed as Record<string, unknown>)) {
    if (!namespace || typeof namespace !== 'object' || Array.isArray(namespace)) { dropped += 1; continue; }
    const kept: Record<string, EvalIntent> = {};
    for (const [itemId, entry] of Object.entries(namespace as Record<string, unknown>)) {
      const result = intentSchema.safeParse(entry);
      if (result.success) kept[itemId] = result.data;
      else dropped += 1;
    }
    out[targetKey] = kept;
  }
  if (dropped) log.warn({ file, dropped }, 'Dropped invalid eval-sync.json entries');
  return out;
}

/** One small entry per rated output per target: tens of thousands of outputs fit. */
export const MAX_INTENT_LOG_BYTES = 16 * 1024 * 1024;

/**
 * Read the intent log. Unparseable JSON, or a file over `MAX_INTENT_LOG_BYTES`, reads as empty; with `quarantine`
 * (only under the write lock) the file is first renamed to `eval-sync.json.corrupt-<timestamp>` so the next write
 * cannot destroy it. The sweep then re-derives intents from the ratings.
 */
async function readIntentLog(projectRoot: string, options: { quarantine?: boolean } = {}): Promise<IntentLog> {
  const file = evalSyncFile(projectRoot);
  let parsed: unknown;
  try {
    const raw = await readOwnFile(file, MAX_INTENT_LOG_BYTES);
    if (raw === undefined || !raw.trim()) return {};
    parsed = JSON.parse(raw);
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code !== 'EFBIG' && !(err instanceof SyntaxError)) throw err;
    if (options.quarantine) {
      const aside = `${file}.corrupt-${new Date().toISOString().replace(/[:.]/g, '-')}`;
      await fs.rename(file, aside);
      log.warn({ err, file, movedTo: aside }, 'eval-sync.json was unreadable; moved it aside and started a new log');
    } else {
      log.warn({ err, file }, 'eval-sync.json is unreadable; treating it as empty');
    }
    return {};
  }
  return validIntents(parsed, file);
}

/** Read-modify-write one intent atomically (temp file + rename) under the per-file lock. */
async function writeIntent(projectRoot: string, targetKey: string, itemId: string, update: (prev: EvalIntent | undefined) => EvalIntent) {
  const file = evalSyncFile(projectRoot);
  await serialized(file, async () => {
    const current = await readIntentLog(projectRoot, { quarantine: true });
    const namespace = current[targetKey] ?? {};
    namespace[itemId] = update(namespace[itemId]);
    current[targetKey] = namespace;
    await fs.mkdir(path.dirname(file), { recursive: true });
    await atomicWrite(file, JSON.stringify(current, null, 2));
  });
}

// ---------------------------------------------------------------- payload
/** The one generation span an item is built from: exactly one llm/image/voice span that did not fail. */
export function producerSpan(spans: StoredSpan[]): StoredSpan | undefined {
  const ok = spans.filter(span => PRODUCER_KINDS.has(String(span.attributes[ATTR.kind] ?? span.kind)) && span.status !== 'error');
  return ok.length === 1 ? ok[0] : undefined;
}

function inlineString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function inlineOutput(value: unknown): string | undefined {
  if (value === undefined || value === null || isBlobRef(value)) return undefined;
  if (typeof value === 'string') return value || undefined;
  if (typeof value === 'object' && '$blob' in (value as object)) return undefined; // malformed blob refs are never read
  try { return JSON.stringify(value); } catch { return undefined; }
}

function identifier(value: unknown, projectRoot: string): string | undefined {
  const text = inlineString(value);
  return text ? scrubPaths(redactText(text), projectRoot) : undefined;
}

export function buildEvalItem(args: {
  datasetName: string;
  projectId: string;
  projectRoot: string;
  record: RatingRecord;
  span?: StoredSpan;
  status: EvalItemStatus;
  env?: NodeJS.ProcessEnv;
}): EvalItemPayload {
  const { datasetName, projectId, projectRoot, record, span, status } = args;
  const env = args.env ?? process.env;
  const clean = (value: unknown, maxChars?: number) => {
    const text = typeof value === 'string' ? value : undefined;
    return text ? sanitizeOutbound(text, projectRoot, { env, maxChars }) : undefined;
  };
  const input: NonNullable<EvalItemPayload['input']> = {};
  if (span) {
    const kind = String(span.attributes[ATTR.kind] ?? span.kind);
    const attrs = span.attributes;
    const set = (key: keyof typeof input, value: unknown) => {
      const text = clean(inlineString(value));
      if (text) input[key] = text;
    };
    if (kind === 'llm' || kind === 'image') {
      set('prompt', attrs[ATTR.prompt]);
      set('negativePrompt', attrs[ATTR.negativePrompt]);
    }
    if (kind === 'voice') {
      set('voiceText', attrs[ATTR.voiceText]);
      set('voiceDirection', attrs[ATTR.voiceDirection]);
    }
  }
  const provider = span ? identifier(span.attributes[ATTR.provider], projectRoot) : undefined;
  const model = span ? identifier(span.attributes[ATTR.model], projectRoot) : undefined;
  const note = clean(record.note);
  const observedOutput = span ? clean(inlineOutput(span.attributes[ATTR.output]), OBSERVED_OUTPUT_MAX_CHARS) : undefined;
  return {
    id: evalItemId(datasetName, projectId, record.output),
    datasetName,
    status,
    sourceTraceId: record.output.traceId,
    ...(span ? { sourceObservationId: span.spanId } : {}),
    ...(Object.keys(input).length ? { input } : {}),
    metadata: {
      projectId,
      outputKind: record.output.kind,
      outputId: record.output.id,
      ...(provider ? { provider } : {}),
      ...(model ? { model } : {}),
      ...(note ? { note } : {}),
      ratedAt: record.at,
      ...(observedOutput ? { observedOutput } : {}),
    },
  };
}

// ---------------------------------------------------------------- HTTP
type Target = NonNullable<ReturnType<typeof targetOf>>;

/** One request with bounded retries on 5xx/429/409 and network errors. Never throws. */
async function request(target: Target, method: 'GET' | 'POST', urlPath: string, body: unknown, opts: ReturnType<typeof resolved>): Promise<number | undefined> {
  const delays = opts.retryDelaysMs;
  let status: number | undefined;
  for (let attempt = 0; attempt <= delays.length; attempt += 1) {
    try {
      const response = await opts.fetchFn(`${target.host}${urlPath}`, {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: target.authorization },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(4000),
      });
      status = response.status;
      await response.body?.cancel().catch(() => undefined);
      if (response.ok) return status;
      if (status < 500 && status !== 429 && status !== 409) return status;
    } catch {
      status = undefined;
    }
    if (attempt < delays.length) await new Promise(resolve => setTimeout(resolve, delays[attempt]));
  }
  return status;
}

const ok = (status: number | undefined) => status !== undefined && status >= 200 && status < 300;

async function ensureDataset(target: Target, opts: ReturnType<typeof resolved>): Promise<boolean> {
  if (ensuredDatasets.has(target.key)) return true;
  const got = await request(target, 'GET', `/api/public/v2/datasets/${encodeURIComponent(target.datasetName)}`, undefined, opts);
  if (got === 404) {
    if (!ok(await request(target, 'POST', '/api/public/v2/datasets', { name: target.datasetName }, opts))) return false;
  } else if (!ok(got)) {
    return false;
  }
  ensuredDatasets.add(target.key);
  return true;
}

async function sendItem(target: Target, payload: unknown, opts: ReturnType<typeof resolved>): Promise<boolean> {
  if (!await ensureDataset(target, opts)) return false;
  const status = await request(target, 'POST', '/api/public/dataset-items', payload, opts);
  // The dataset may have been deleted since it was cached: re-check (and recreate) it on the next attempt.
  if (status === 404) ensuredDatasets.delete(target.key);
  return ok(status);
}

// ---------------------------------------------------------------- reconcile
async function producerFor(projectRoot: string, traceId: string): Promise<{ readable: boolean; span?: StoredSpan }> {
  // Project-scoped lookup only, read through canonical containment with the trace size cap.
  const file = await findTraceFile(projectRoot, traceId, { includeShared: false }).catch(() => undefined);
  if (!file) return { readable: false };
  const runs = path.resolve(runsRoot(projectRoot));
  const spans = await readTraceSpans(runs, path.relative(runs, path.resolve(file)), { projectRoot });
  if (!spans.length) return { readable: false };
  return { readable: true, span: producerSpan(spans) };
}

/**
 * The current `down` rating cannot move the item (see the skips in `reconcileNow`). Finish the stored intent's own
 * pending send, if any, so it is not left pending forever. With `markHandled`, also record the current rating as
 * handled so the output stops being re-reconciled on every sweep; without it the rating stays stale and is tried
 * again by the next sweep (its trace may yet become readable), but nothing is left pending to keep the timer alive.
 */
async function settleSkipped(
  projectRoot: string,
  projectId: string,
  output: OutputRef,
  target: Target,
  opts: ReturnType<typeof resolved>,
  itemId: string,
  intent: EvalIntent,
  producerRef: NonNullable<EvalIntent['producer']>,
  record: RatingRecord,
  markHandled: boolean,
): Promise<EvalSyncOutcome> {
  const now = () => new Date().toISOString();
  let settled: Partial<EvalIntent> = {};
  // 'skipped' describes the current rating; a failed retry of the stored send reports 'failed' so the sweep re-arms.
  let outcome: EvalSyncOutcome = 'skipped';
  if (intent.pending) {
    let payload: unknown;
    if (intent.desired === 'ARCHIVED') {
      payload = { id: itemId, datasetName: target.datasetName, status: 'ARCHIVED' as const, sourceTraceId: producerRef.sourceTraceId };
    } else {
      // Rebuilt exactly as an ACTIVE send for the stored producer would be: its trace and the rating made on it.
      const producer = await producerFor(projectRoot, producerRef.sourceTraceId);
      const original = producer.readable ? await latestRatingForTrace(projectRoot, output, producerRef.sourceTraceId, 'down') : undefined;
      if (!producer.readable || !original) {
        log.warn({ outputKind: output.kind, outputId: output.id, itemTraceId: producerRef.sourceTraceId, reason: producer.readable ? 'rating not found' : 'trace unreadable' }, 'Eval dataset sync gave up a pending ACTIVE item');
        settled = { pending: false };
      } else {
        payload = buildEvalItem({ datasetName: target.datasetName, projectId, projectRoot, record: original, span: producer.span, status: 'ACTIVE', env: opts.env });
      }
    }
    if (payload) {
      if (await sendItem(target, payload, opts)) settled = { pending: false, everSent: true };
      else outcome = 'failed';
    }
  }
  if (markHandled || Object.keys(settled).length) {
    await writeIntent(projectRoot, target.key, itemId, prev => ({ ...prev!, ...settled, ...(markHandled ? { ratingAt: record.at } : {}), updatedAt: now() }));
  }
  return outcome;
}

async function reconcileNow(projectRoot: string, projectId: string, output: OutputRef, options: EvalSyncOptions): Promise<EvalSyncOutcome> {
  const opts = resolved(options);
  const target = targetOf(opts.env);
  if (!target) return 'skipped';
  trackedProjects.set(projectRoot, projectId);
  const record = (await readRatings(projectRoot))[outputRatingKey(output)];
  if (!record) return 'noop';
  const itemId = evalItemId(target.datasetName, projectId, output);
  const intent = (await readIntentLog(projectRoot))[target.key]?.[itemId];
  const now = () => new Date().toISOString();

  if (record.value === 'down') {
    if (intent && intent.desired === 'ACTIVE' && !intent.pending && intent.ratingAt === record.at) return 'noop';
    const producer = await producerFor(projectRoot, record.output.traceId);
    if (!producer.readable) {
      // Nothing to send for this rating, but an older pending intent must still settle, or the sweep never stops.
      if (intent?.pending && intent.producer) return settleSkipped(projectRoot, projectId, output, target, opts, itemId, intent, intent.producer, record, false);
      return 'skipped';
    }
    const payload = buildEvalItem({ datasetName: target.datasetName, projectId, projectRoot, record, span: producer.span, status: 'ACTIVE', env: opts.env });
    // Langfuse's upsert keeps omitted fields and ignores explicit nulls (verified on 4.86.0). Moving the item to a
    // new generation is safe only when the payload replaces the input (and so the observation); otherwise the item
    // would mix the new trace with the old generation's input and observation. Skip it.
    if (intent?.producer && intent.producer.sourceTraceId !== payload.sourceTraceId && !payload.input) {
      log.info({ outputKind: output.kind, outputId: output.id, traceId: payload.sourceTraceId, itemTraceId: intent.producer.sourceTraceId }, 'Eval dataset sync skipped: new generation has no inline input');
      return settleSkipped(projectRoot, projectId, output, target, opts, itemId, intent, intent.producer, record, true);
    }
    await writeIntent(projectRoot, target.key, itemId, prev => ({
      desired: 'ACTIVE',
      pending: true,
      everSent: prev?.everSent ?? false,
      ratingAt: record.at,
      producer: { sourceTraceId: payload.sourceTraceId, ...(payload.sourceObservationId ? { sourceObservationId: payload.sourceObservationId } : {}) },
      updatedAt: now(),
    }));
    if (!await sendItem(target, payload, opts)) return 'failed';
    await writeIntent(projectRoot, target.key, itemId, prev => ({ ...prev!, pending: false, everSent: true, updatedAt: now() }));
    return 'sent';
  }

  // `up`: archive only an item that was (or may have been, via a lost ack) created for this target.
  // `producer` is written only by ACTIVE intents (sent or pending), so it marks "an item may exist".
  if (!intent?.producer) return 'noop';
  if (intent.desired === 'ARCHIVED' && !intent.pending) {
    if (intent.ratingAt !== record.at) await writeIntent(projectRoot, target.key, itemId, prev => ({ ...prev!, ratingAt: record.at, updatedAt: now() }));
    return 'noop';
  }
  const producerRef = intent.producer;
  await writeIntent(projectRoot, target.key, itemId, prev => ({
    desired: 'ARCHIVED',
    pending: true,
    everSent: prev?.everSent ?? false,
    ratingAt: record.at,
    producer: producerRef,
    updatedAt: now(),
  }));
  // Never rebuilt from the `up` vote's trace: archiving must not replace the producer of the archived item.
  const payload = { id: itemId, datasetName: target.datasetName, status: 'ARCHIVED' as const, sourceTraceId: producerRef.sourceTraceId };
  if (!await sendItem(target, payload, opts)) return 'failed';
  await writeIntent(projectRoot, target.key, itemId, prev => ({ ...prev!, pending: false, everSent: true, updatedAt: now() }));
  return 'sent';
}

/**
 * Reconcile one output's Langfuse dataset item with its latest persisted rating. Serialized per output.
 * Never throws: bookkeeping failures resolve to 'failed' and leave the intent pending for the sweep.
 */
export function reconcileEvalItem(rawProjectRoot: string, projectId: string, output: OutputRef, options: EvalSyncOptions = {}): Promise<EvalSyncOutcome> {
  // One spelling per project so rating-triggered syncs and the sweep share a chain.
  const projectRoot = path.resolve(rawProjectRoot);
  const key = `${projectRoot}\0${projectId}\0${outputRatingKey(output)}`;
  const prev = chains.get(key) ?? Promise.resolve();
  const next = prev
    .catch(() => undefined)
    .then(() => reconcileNow(projectRoot, projectId, output, options))
    .catch((err): EvalSyncOutcome => {
      log.warn({ err, outputKind: output.kind, outputId: output.id }, 'Eval dataset sync failed');
      return 'failed';
    })
    .then(outcome => {
      recordEvent('rating.dataset_sync', { outcome, outputKind: output.kind, outputId: output.id });
      if (outcome === 'failed') scheduleSweep();
      return outcome;
    });
  const tail = next.finally(() => {
    if (chains.get(key) === tail) chains.delete(key);
  });
  chains.set(key, tail);
  return tail;
}

/** Outputs whose latest rating is not yet reconciled for the current target, plus every pending intent. */
async function staleOutputs(projectRoot: string, projectId: string, target: Target): Promise<OutputRef[]> {
  const ratings = await readRatings(projectRoot).catch(() => ({} as Record<string, RatingRecord>));
  const namespace = (await readIntentLog(projectRoot).catch(() => ({} as IntentLog)))[target.key] ?? {};
  const stale: OutputRef[] = [];
  for (const record of Object.values(ratings)) {
    const intent = namespace[evalItemId(target.datasetName, projectId, record.output)];
    const needs = intent ? intent.pending || intent.ratingAt !== record.at : record.value === 'down';
    if (needs) stale.push({ kind: record.output.kind, id: record.output.id });
  }
  return stale;
}

async function anyPending(target: Target): Promise<boolean> {
  for (const [projectRoot] of trackedProjects) {
    const namespace = (await readIntentLog(projectRoot).catch(() => ({} as IntentLog)))[target.key] ?? {};
    if (Object.values(namespace).some(intent => intent.pending)) return true;
  }
  return false;
}

/**
 * Retry sweep: for every tracked project (plus `options.projects`), reconcile each output whose latest rating is
 * newer than its intent (or has no intent while `down`) and every pending intent. Then keeps a backoff timer
 * (1 → 5 → 15 min) running while any intent is pending. Never throws.
 */
export async function reconcilePending(options: EvalSyncOptions & { projects?: EvalProjectRef[] } = {}): Promise<void> {
  for (const project of options.projects ?? []) trackedProjects.set(path.resolve(project.projectRoot), project.projectId);
  await runSweep(options, false);
}

function runSweep(options: EvalSyncOptions, fromTimer: boolean): Promise<void> {
  const run: Promise<void> = (async () => {
    const opts = resolved(options);
    const target = targetOf(opts.env);
    if (!target) return;
    for (const [projectRoot, projectId] of [...trackedProjects]) {
      try {
        const stale = await staleOutputs(projectRoot, projectId, target);
        await Promise.all(stale.map(output => reconcileEvalItem(projectRoot, projectId, output, options)));
      } catch (err) {
        log.warn({ err, projectRoot }, 'Eval dataset sweep skipped a project');
      }
    }
    if (await anyPending(target)) {
      // Replace any timer the failures above armed: a timer-driven sweep that still fails backs off further.
      if (sweepTimer) clearTimeout(sweepTimer);
      sweepTimer = undefined;
      if (fromTimer) sweepAttempt += 1;
      scheduleSweep();
    } else {
      stopEvalSyncTimer();
    }
  })()
    .catch(err => { log.warn({ err }, 'Eval dataset sweep failed'); })
    .finally(() => { if (sweepRunning === run) sweepRunning = undefined; });
  sweepRunning = run;
  return run;
}

function scheduleSweep() {
  if (sweepTimer) return;
  const backoff = config.sweepBackoffMs?.length ? config.sweepBackoffMs : DEFAULT_SWEEP_BACKOFF_MS;
  const delay = backoff[Math.min(sweepAttempt, backoff.length - 1)]!;
  sweepTimer = setTimeout(() => {
    sweepTimer = undefined;
    void runSweep({}, true);
  }, delay);
  sweepTimer.unref();
}

/** Stop the retry timer (tests, shutdown). */
export function stopEvalSyncTimer() {
  if (sweepTimer) clearTimeout(sweepTimer);
  sweepTimer = undefined;
  sweepAttempt = 0;
}

/** Wait for queued dataset syncs and a running sweep to settle (tests). */
export async function flushEvalSync(): Promise<void> {
  while (chains.size > 0 || sweepRunning) {
    await Promise.allSettled([...chains.values(), ...(sweepRunning ? [sweepRunning] : [])]);
  }
}

/** Forget all in-memory state, as after a process restart (tests). The intent log on disk is kept. */
export function resetEvalSyncState() {
  stopEvalSyncTimer();
  config = {};
  trackedProjects.clear();
  chains.clear();
  ensuredDatasets.clear();
  sweepRunning = undefined;
}
