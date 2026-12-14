import fs from 'node:fs/promises';
import path from 'node:path';
import { log } from '../observability/logger.js';
import { serialized } from './fileSafety.js';
import { isMediaLedgerEntry, readLedger } from './generationLedger.js';

/**
 * Removes regenerable build output. Generations (ledger paths) are never touched.
 * - `.studio/motion-runtime/<uuid>` and `.studio/timeline-runtime/<uuid>` build roots that no live preview server
 *   uses and that are older than an hour.
 * - `.studio/assembly-cache` entries unused for 14 days (newest of atime/mtime; cache hits touch the file).
 * Voice previews keep their own 24 h / 25-file rule in `voiceGenerationService`.
 */

export const BUILD_ROOT_MAX_AGE_MS = 60 * 60 * 1000;
export const ASSEMBLY_CACHE_MAX_IDLE_MS = 14 * 24 * 60 * 60 * 1000;
const BUILD_ROOT_DIRS = ['.studio/motion-runtime', '.studio/timeline-runtime'];
const BUILD_ROOT_NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type LiveRootsProvider = () => Iterable<string>;
const liveRootProviders = new Set<LiveRootsProvider>();

/** Runtimes register their in-memory prepared build roots so pruning never removes a served build. */
export function registerLiveBuildRoots(provider: LiveRootsProvider) {
  liveRootProviders.add(provider);
}

function liveBuildRoots(): Set<string> {
  const roots = new Set<string>();
  for (const provider of liveRootProviders) for (const root of provider()) roots.add(path.resolve(root));
  return roots;
}

export interface PruneOptions {
  now?: number;
  /** Overrides the registered providers (tests). */
  liveRoots?: Iterable<string>;
}

export async function pruneProjectCaches(projectRoot: string, options: PruneOptions = {}): Promise<string[]> {
  return serialized(`cache-prune:${path.resolve(projectRoot)}`, async () => {
    const now = options.now ?? Date.now();
    const live = options.liveRoots ? new Set([...options.liveRoots].map(root => path.resolve(root))) : liveBuildRoots();
    const generated = (await readLedger(projectRoot)).filter(isMediaLedgerEntry).map(entry => path.resolve(projectRoot, entry.path));
    const holdsGeneration = (target: string) => generated.some(file => file === target || file.startsWith(target + path.sep));
    const removed: string[] = [];
    const remove = async (target: string) => {
      if (holdsGeneration(target)) return;
      await fs.rm(target, { recursive: true, force: true });
      removed.push(path.relative(projectRoot, target).split(path.sep).join('/'));
    };

    for (const dir of BUILD_ROOT_DIRS) {
      const parent = path.join(projectRoot, dir);
      for (const name of await fs.readdir(parent).catch(() => [] as string[])) {
        if (!BUILD_ROOT_NAME.test(name)) continue;
        const target = path.join(parent, name);
        if (live.has(path.resolve(target))) continue;
        const stat = await fs.stat(target).catch(() => undefined);
        if (!stat?.isDirectory() || now - stat.mtimeMs < BUILD_ROOT_MAX_AGE_MS) continue;
        await remove(target);
      }
    }

    const assemblyCache = path.join(projectRoot, '.studio/assembly-cache');
    for (const name of await fs.readdir(assemblyCache).catch(() => [] as string[])) {
      const target = path.join(assemblyCache, name);
      const stat = await fs.stat(target).catch(() => undefined);
      if (!stat?.isFile() || now - Math.max(stat.atimeMs, stat.mtimeMs) < ASSEMBLY_CACHE_MAX_IDLE_MS) continue;
      await remove(target);
    }
    return removed;
  });
}

/** Fire-and-forget pruning for build hooks and startup; failures are logged, never thrown. */
export function schedulePruneProjectCaches(projectRoot: string) {
  void pruneProjectCaches(projectRoot).catch(error => log.warn({ err: error, projectRoot }, 'Cache pruning failed'));
}
