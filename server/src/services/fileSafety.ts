import fs from 'node:fs/promises';
import { log } from '../observability/logger.js';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const pending = new Map<string, Promise<unknown>>();
export async function serialized<T>(key: string, action: () => Promise<T>): Promise<T> {
    const previous = pending.get(key) || Promise.resolve();
    const next = previous.catch(() => { }).then(action);
    pending.set(key, next);
    try {
        return await next;
    }
    finally {
        if (pending.get(key) === next)
            pending.delete(key);
    }
}
export async function atomicWrite(file: string, content: string) {
    const temporary = `${file}.${randomUUID()}.tmp`;
    try {
        await fs.writeFile(temporary, content, 'utf8');
        await fs.rename(temporary, file);
    }
    finally {
        await fs.rm(temporary, { force: true }).catch(() => { });
    }
}
export function containedPath(root: string, relative: string) {
    const full = path.resolve(root, relative);
    const rel = path.relative(path.resolve(root), full);
    if (!rel || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
        throw Object.assign(new Error('Path must stay inside the project'), { statusCode: 403 });
    }
    return full;
}
/** True when `child` is `parent` or lies below it. Both must already be canonical. */
export function isInside(parent: string, child: string) {
    const rel = path.relative(parent, child);
    return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}
/**
 * Read a file whose name came from data. The root, the target's directory and the target are all resolved
 * through symlinks and must stay inside the canonical root; the opened handle must be a regular file within
 * `maxBytes`. Returns undefined (never throws) for anything missing, escaping, oversized or not a file.
 */
export async function readContainedFile(root: string, relPath: string, opts: { maxBytes: number }): Promise<string | undefined> {
    let handle: Awaited<ReturnType<typeof fs.open>> | undefined;
    try {
        const canonicalRoot = await fs.realpath(root);
        const target = path.resolve(canonicalRoot, relPath);
        if (!isInside(canonicalRoot, target) || target === canonicalRoot) return undefined;
        const canonicalDir = await fs.realpath(path.dirname(target));
        if (!isInside(canonicalRoot, canonicalDir)) return undefined;
        const canonicalTarget = await fs.realpath(target);
        if (!isInside(canonicalRoot, canonicalTarget) || path.dirname(canonicalTarget) !== canonicalDir) return undefined;
        handle = await fs.open(canonicalTarget, 'r');
        const stat = await handle.stat();
        if (!stat.isFile() || stat.size > opts.maxBytes) return undefined;
        return await handle.readFile('utf8');
    }
    catch (error) {
        log.debug({ err: error, relPath }, 'readContainedFile: not readable');
        return undefined;
    }
    finally {
        await handle?.close().catch(() => { });
    }
}
/**
 * Move several files to the system Trash in one Finder call (one call per file costs seconds each).
 * Falls back to one call per file when the batch fails, so callers learn exactly which files were kept.
 */
export async function moveFilesToTrash(files: string[]): Promise<Array<{ file: string; error?: Error }>> {
  if (!files.length) return [];
  if (process.platform !== 'darwin') return files.map(file => ({ file, error: new Error('System Trash is unavailable. Files were kept.') }));
  const targets = files.map(file => path.resolve(file));
  try {
    await Promise.all(targets.map(target => fs.access(target)));
    const script = 'on run argv\nset targetItems to {}\nrepeat with targetPath in argv\nset end of targetItems to ((POSIX file (targetPath as text)) as alias)\nend repeat\ntell application "Finder" to delete targetItems\nend run';
    await promisify(execFile)('osascript', ['-e', script, ...targets]);
    return files.map(file => ({ file }));
  } catch {
    const results: Array<{ file: string; error?: Error }> = [];
    for (const file of files) {
      const exists = await fs.access(file).then(() => true, () => false);
      if (!exists) { results.push({ file }); continue; }
      try { await moveToTrash(file); results.push({ file }); } catch (error) { results.push({ file, error: error as Error }); }
    }
    return results;
  }
}
export async function moveToTrash(file: string) {
    // A failed recoverable delete must leave the file intact on every platform.
    if (process.platform !== 'darwin')
        throw new Error('System Trash is unavailable. Files were kept.');
    const target = path.resolve(file);
    await fs.access(target);
    // Resolve the POSIX path before entering Finder's terminology scope.
    // Passing an unresolved POSIX-file specifier to Finder fails with -1728.
    const script = 'on run argv\nset targetItem to (POSIX file (item 1 of argv)) as alias\ntell application "Finder" to delete targetItem\nend run';
    try {
        await promisify(execFile)('osascript', ['-e', script, target]);
    } catch (cause) {
        throw new Error('Could not move the project to Trash. Its files were kept. Check that Finder can access the folder, then try again.', { cause });
    }
}
