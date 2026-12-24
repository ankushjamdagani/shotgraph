import fs from 'node:fs/promises';
import path from 'node:path';
import { GENERATION_KINDS, ledgerEvents, readLedger, type GenerationKind } from './generationLedger.js';
import { projectEvents, type FilmProject } from './projectService.js';

/**
 * Project disk usage, split into generations (by kind), imported media, regenerable caches, traces, history and other.
 * Cached per project; invalidated by watcher events, project saves and ledger writes. `.studio` is not watched,
 * so a cached value is never older than {@link STORAGE_MAX_STALENESS_MS}.
 */

const STORAGE_MAX_STALENESS_MS = 60_000;

/** Folders whose files are generations. A file here without a ledger row is shown as unrecorded. */
const GENERATED_ROOTS: Array<{ prefix: string; kind: GenerationKind | ((relPath: string) => GenerationKind); directories?: boolean }> = [
  { prefix: 'assets/storyboard/', kind: 'frame' },
  { prefix: 'assets/generated/', kind: (relPath) => /\.(png|jpe?g|webp)$/i.test(relPath) ? 'image' : 'shotVideo' },
  { prefix: 'assets/motion/', kind: 'motionRender' },
  { prefix: 'compositions/motion/', kind: 'motionSource', directories: true },
  { prefix: 'assets/exports/', kind: 'export' },
  { prefix: 'assets/voice/takes/', kind: 'voiceTake' },
  { prefix: 'assets/voice/cache/', kind: 'voiceCache' },
  { prefix: 'assets/voice/samples/', kind: 'voiceSample' },
  { prefix: 'assets/sound/takes/', kind: 'soundTake' },
  { prefix: 'assets/audio/foley_', kind: 'foley' },
  { prefix: 'assets/overlays/', kind: 'overlay' },
  { prefix: 'assets/library/', kind: 'image' },
  { prefix: 'assets/places/', kind: 'place' },
];

const IMPORTED_ROOTS = ['raw_footage/', 'references/', 'assets/video_clips/'];
const CACHE_ROOTS = ['.studio/motion-runtime/', '.studio/timeline-runtime/', '.studio/assembly-cache/', '.studio/voice-preview/', '.studio/sound-tmp/'];
const TRACE_ROOTS = ['.studio/runs/'];
const HISTORY_ROOTS = ['.studio/history/'];
const SKIPPED_DIRS = new Set(['.git', 'node_modules']);

/** Kind for a path under a generated root; for directory roots, the generation is the first path segment below it. */
export function inferGeneration(relPath: string): { path: string; kind: GenerationKind } | undefined {
  for (const root of GENERATED_ROOTS) {
    if (!relPath.startsWith(root.prefix) || relPath.endsWith('.tmp')) continue;
    const rest = relPath.slice(root.prefix.length);
    if (!rest) continue;
    const generationPath = root.directories ? root.prefix + rest.split('/')[0] : relPath;
    // Hidden files (Finder's .DS_Store, editor swap files) are never generations.
    if (path.posix.basename(generationPath).startsWith('.')) return undefined;
    return { path: generationPath, kind: typeof root.kind === 'function' ? root.kind(relPath) : root.kind };
  }
  return undefined;
}

export interface FileStat { path: string; bytes: number; mtimeMs: number }

/** Every regular file in the project (symlinks and `.git`/`node_modules` skipped), project-relative POSIX paths. */
export async function walkProjectFiles(projectRoot: string): Promise<FileStat[]> {
  const files: FileStat[] = [];
  const walk = async (dir: string, prefix: string) => {
    const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const relative = prefix + entry.name;
      const absolute = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIPPED_DIRS.has(entry.name)) await walk(absolute, relative + '/');
      } else if (entry.isFile()) {
        const stat = await fs.stat(absolute).catch(() => undefined);
        if (stat) files.push({ path: relative, bytes: stat.size, mtimeMs: stat.mtimeMs });
      }
    }
  };
  await walk(projectRoot, '');
  return files;
}

export interface ProjectStorage {
  total: number;
  generated: { total: number; byKind: Partial<Record<GenerationKind, number>> };
  imported: number;
  caches: number;
  traces: number;
  history: number;
  other: number;
  computedAt: string;
}

const startsWithAny = (relPath: string, roots: string[]) => roots.some(root => relPath.startsWith(root));

export async function computeProjectStorage(projectRoot: string): Promise<ProjectStorage> {
  const [files, ledger] = await Promise.all([walkProjectFiles(projectRoot), readLedger(projectRoot)]);
  const ledgerKinds = new Map(ledger.flatMap(entry => ('path' in entry && entry.path ? [[entry.path, entry.kind] as const] : [])));
  const ledgerKindFor = (relPath: string) => {
    let current = relPath;
    while (current && current !== '.') {
      const kind = ledgerKinds.get(current);
      if (kind) return kind;
      current = path.posix.dirname(current);
    }
    return undefined;
  };
  const result: ProjectStorage = { total: 0, generated: { total: 0, byKind: {} }, imported: 0, caches: 0, traces: 0, history: 0, other: 0, computedAt: new Date().toISOString() };
  for (const file of files) {
    result.total += file.bytes;
    const kind = ledgerKindFor(file.path) ?? inferGeneration(file.path)?.kind;
    if (kind) {
      result.generated.total += file.bytes;
      result.generated.byKind[kind] = (result.generated.byKind[kind] ?? 0) + file.bytes;
    } else if (startsWithAny(file.path, IMPORTED_ROOTS)) result.imported += file.bytes;
    else if (startsWithAny(file.path, CACHE_ROOTS)) result.caches += file.bytes;
    else if (startsWithAny(file.path, TRACE_ROOTS)) result.traces += file.bytes;
    else if (startsWithAny(file.path, HISTORY_ROOTS)) result.history += file.bytes;
    else result.other += file.bytes;
  }
  // Stable key order for the client breakdown.
  result.generated.byKind = Object.fromEntries(GENERATION_KINDS.filter(kind => result.generated.byKind[kind]).map(kind => [kind, result.generated.byKind[kind]!]));
  return result;
}

const cache = new Map<string, { value?: ProjectStorage; at: number; pending?: Promise<ProjectStorage>; pendingGeneration?: number; generation: number }>();
const keyFor = (projectRoot: string) => path.resolve(projectRoot);

export function invalidateProjectStorage(projectRoot: string) {
  const entry = cache.get(keyFor(projectRoot));
  if (entry) { entry.value = undefined; entry.generation += 1; }
}

ledgerEvents.on('changed', (projectRoot: string) => invalidateProjectStorage(projectRoot));
projectEvents.on('saved', (project: FilmProject) => invalidateProjectStorage(project.projectRoot));

export async function getProjectStorage(projectRoot: string, now = Date.now()): Promise<ProjectStorage> {
  const key = keyFor(projectRoot);
  let entry = cache.get(key);
  if (!entry) { entry = { at: 0, generation: 0 }; cache.set(key, entry); }
  if (entry.value && now - entry.at < STORAGE_MAX_STALENESS_MS) return entry.value;
  if (entry.pending && entry.pendingGeneration === entry.generation) return entry.pending;
  const generation = entry.generation;
  const target = entry;
  target.pendingGeneration = generation;
  const pending = computeProjectStorage(projectRoot).then(value => {
    // A change during the walk leaves the cache empty so the next read recomputes.
    if (target.generation === generation) { target.value = value; target.at = now; }
    return value;
  }).finally(() => { if (target.pending === pending) target.pending = undefined; });
  target.pending = pending;
  return pending;
}
