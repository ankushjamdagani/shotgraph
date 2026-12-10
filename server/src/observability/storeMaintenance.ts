import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { isInside, readContainedFile } from '../services/fileSafety.js';
import { compactDraftLineage, draftLineageSnapshots } from './draftLineage.js';
import { LINEAGE_DIR, withLineageStoreLock } from './lineageSnapshot.js';
import { log } from './logger.js';
import { compactUsage } from './usageLedger.js';

/**
 * Keeps the per-project observability stores bounded (see docs/observability.md, "Retention"):
 * - `usage.jsonl`: rows older than the trace retention fold into exact per-model rollups (`compactUsage`).
 * - `runs/draft-lineage.jsonl`: latest entry per trace, none older than the trace retention (`compactDraftLineage`).
 * - `lineage/`: snapshots no longer referenced by the project, a saved history version or the draft map are deleted
 *   once older than a grace period (`pruneLineageSnapshots`).
 * Runs at startup and then daily for recent projects. Never throws.
 */

/** A snapshot this young is kept even when unreferenced: its reference may not be written yet. */
export const SNAPSHOT_GRACE_MS = 24 * 60 * 60 * 1000;
/** Project files are scanned for references; one larger than this stops the collection (nothing is deleted). */
export const MAX_REFERENCE_SCAN_BYTES = 256 * 1024 * 1024;
const MAINTENANCE_INTERVAL_MS = 24 * 60 * 60 * 1000;

const SNAPSHOT_FILE = /^([0-9a-f]{64})\.json$/;
const TEMP_FILE = /^[0-9a-f]{64}\.json\.[0-9a-f-]{36}\.tmp$/;
const HISTORY_FILE = /^[0-9a-f]{64}\.json$/;
// Every lineage ref is `{ snapshot, capturedAt }`; matching the raw text over-keeps at worst, never under-keeps.
const SNAPSHOT_REF = /"snapshot"\s*:\s*"([0-9a-f]{64})"/g;

function addRefs(text: string, into: Set<string>) {
  for (const match of text.matchAll(SNAPSHOT_REF)) into.add(match[1]!);
}

/**
 * Every snapshot digest referenced by the project file, a saved history version, or the draft map. Undefined when
 * any of them cannot be read: an unread reference cannot be ruled out, so nothing may be collected.
 */
export async function referencedSnapshots(projectRoot: string): Promise<Set<string> | undefined> {
  const refs = new Set<string>();
  const project = await readContainedFile(projectRoot, path.join('.studio', 'project.json'), { maxBytes: MAX_REFERENCE_SCAN_BYTES });
  if (project === undefined) {
    log.warn({ projectRoot }, 'lineage gc: project.json not readable; nothing collected');
    return undefined;
  }
  addRefs(project, refs);
  const historyDir = path.join('.studio', 'history');
  let names: string[];
  try {
    names = await fs.readdir(path.join(projectRoot, historyDir));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      log.warn({ err: error, projectRoot }, 'lineage gc: history not readable; nothing collected');
      return undefined;
    }
    names = [];
  }
  for (const name of names.filter(entry => HISTORY_FILE.test(entry))) {
    const text = await readContainedFile(projectRoot, path.join(historyDir, name), { maxBytes: MAX_REFERENCE_SCAN_BYTES });
    if (text === undefined) {
      log.warn({ projectRoot, history: name }, 'lineage gc: a history version is not readable; nothing collected');
      return undefined;
    }
    addRefs(text, refs);
  }
  const drafts = await draftLineageSnapshots(projectRoot);
  if (!drafts) return undefined;
  for (const sha of drafts) refs.add(sha);
  return refs;
}

/**
 * Delete snapshots (and leftover temp files) in `.studio/lineage/` that nothing references and that are older than
 * `graceMs`. The reference scan runs first; the age check and delete run under the lock saves take, and a save that
 * reuses a file refreshes its mtime, so a file adopted after the scan is always kept. Throws on I/O failure.
 */
export async function pruneLineageSnapshots(
  projectRoot: string,
  options: { now?: number; graceMs?: number } = {},
): Promise<{ removed: string[] }> {
  const dir = path.join(projectRoot, LINEAGE_DIR);
  const listed = await fs.readdir(dir).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  });
  if (!listed) return { removed: [] };
  if (!isInside(await fs.realpath(projectRoot), await fs.realpath(dir))) {
    log.warn({ projectRoot }, 'lineage gc: lineage dir resolves outside the project; nothing collected');
    return { removed: [] };
  }
  const refs = await referencedSnapshots(projectRoot);
  if (!refs) return { removed: [] };
  const graceMs = options.graceMs ?? SNAPSHOT_GRACE_MS;
  const removed: string[] = [];
  await withLineageStoreLock(projectRoot, async () => {
    const now = options.now ?? Date.now();
    for (const name of await fs.readdir(dir)) {
      const sha = SNAPSHOT_FILE.exec(name)?.[1];
      if (!(sha && !refs.has(sha)) && !TEMP_FILE.test(name)) continue;
      const file = path.join(dir, name);
      const stat = await fs.lstat(file).catch(() => undefined);
      if (!stat || !(stat.isFile() || stat.isSymbolicLink()) || now - stat.mtimeMs < graceMs) continue;
      await fs.rm(file, { force: true });
      removed.push(name);
    }
  });
  if (removed.length) log.info({ projectRoot, removed: removed.length }, 'lineage gc: removed unreferenced snapshots');
  return { removed };
}

/** Compact the ledgers, then collect snapshots (after the draft map dropped its expired entries). Never throws. */
export async function maintainObservabilityStores(projectRoot: string, options: { now?: number; retentionDays?: number; graceMs?: number } = {}) {
  const steps: [string, () => Promise<unknown>][] = [
    ['usage ledger compaction', () => compactUsage(projectRoot, options)],
    ['draft lineage compaction', () => compactDraftLineage(projectRoot, options)],
    ['lineage snapshot collection', () => pruneLineageSnapshots(projectRoot, options)],
  ];
  for (const [name, step] of steps) {
    try {
      await step();
    } catch (error) {
      log.warn({ err: error, projectRoot }, `${name} failed`);
    }
  }
}

let maintenanceTimer: NodeJS.Timeout | undefined;

/** Run maintenance for every project `listRoots` returns now, then daily. The timer is unref'd. Never throws. */
export function scheduleObservabilityMaintenance(listRoots: () => Promise<string[]>) {
  const run = async () => {
    try {
      for (const root of await listRoots()) await maintainObservabilityStores(root);
    } catch (error) {
      log.warn({ err: error }, 'observability store maintenance skipped');
    }
  };
  void run();
  if (maintenanceTimer) clearInterval(maintenanceTimer);
  maintenanceTimer = setInterval(() => { void run(); }, MAINTENANCE_INTERVAL_MS);
  maintenanceTimer.unref();
}

export function stopObservabilityMaintenance() {
  if (maintenanceTimer) clearInterval(maintenanceTimer);
  maintenanceTimer = undefined;
}
