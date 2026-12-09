import fs from 'node:fs/promises';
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
