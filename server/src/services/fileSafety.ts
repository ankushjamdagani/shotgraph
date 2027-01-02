import fs from 'node:fs/promises';
import { constants as fsConstants } from 'node:fs';
import { createInterface } from 'node:readline';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { log } from '../observability/logger.js';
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
async function endsWithNewline(file: string): Promise<boolean> {
    let handle: Awaited<ReturnType<typeof fs.open>> | undefined;
    try {
        handle = await fs.open(file, 'r');
        const { size } = await handle.stat();
        if (size === 0) return true;
        const buffer = Buffer.alloc(1);
        await handle.read(buffer, 0, 1, size - 1);
        return buffer[0] === 0x0a;
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return true;
        throw error;
    } finally {
        await handle?.close();
    }
}
/**
 * Append one JSON line to `file`, serialized per file. A torn last line (no trailing newline) is closed first so
 * the new record starts on its own line. Throws on I/O failure; callers decide whether that is fatal.
 */
export async function appendJsonLine(file: string, value: unknown): Promise<void> {
    await serialized(file, async () => {
        await fs.mkdir(path.dirname(file), { recursive: true });
        const prefix = (await endsWithNewline(file)) ? '' : '\n';
        await fs.appendFile(file, `${prefix}${JSON.stringify(value)}\n`);
    });
}
/**
 * Read a fixed-name, app-owned file whole, refusing one over `maxBytes`. Undefined when the file is missing; throws
 * an `EFBIG` error when it is too large (an unknown size must not read as empty) and on any other I/O failure.
 */
export async function readOwnFile(file: string, maxBytes: number): Promise<string | undefined> {
    let handle: Awaited<ReturnType<typeof fs.open>>;
    try {
        handle = await fs.open(file, 'r');
    }
    catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
        throw error;
    }
    try {
        const tooLarge = () => Object.assign(new Error(`${path.basename(file)} is larger than ${maxBytes} bytes`), { code: 'EFBIG' });
        const stat = await handle.stat();
        if (!stat.isFile()) throw Object.assign(new Error(`${path.basename(file)} is not a regular file`), { code: stat.isDirectory() ? 'EISDIR' : 'ENOTFILE' });
        if (stat.size > maxBytes) throw tooLarge();
        const chunks: Buffer[] = [];
        let total = 0;
        // Read at most maxBytes + 1: a file that grew after fstat is refused rather than read whole.
        while (total <= maxBytes) {
            const chunk = Buffer.alloc(Math.min(1024 * 1024, maxBytes + 1 - total));
            const { bytesRead } = await handle.read(chunk, 0, chunk.length, null);
            if (!bytesRead) break;
            chunks.push(chunk.subarray(0, bytesRead));
            total += bytesRead;
        }
        if (total > maxBytes) throw tooLarge();
        return Buffer.concat(chunks).toString('utf8');
    }
    finally {
        await handle.close().catch(() => { });
    }
}
/**
 * Stream the non-blank lines of a fixed-name, app-owned file to `onLine`, so a large file is never held whole.
 * False when the file is missing; throws when it is not a regular file (a symlink included) or cannot be read.
 * Only for files whose name the app chose (`usage.jsonl`, `draft-lineage.jsonl`); data-named files go through
 * `readContainedFile`.
 */
export async function forEachOwnFileLine(file: string, onLine: (line: string) => void): Promise<boolean> {
    const stat = await fs.lstat(file).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return undefined;
        throw error;
    });
    if (!stat) return false;
    if (!stat.isFile()) throw Object.assign(new Error(`${file} is not a regular file`), { code: 'ENOTFILE' });
    const handle = await fs.open(file, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
    try {
        const reader = createInterface({ input: handle.createReadStream({ encoding: 'utf8', autoClose: false }), crlfDelay: Infinity });
        for await (const line of reader) if (line.trim()) onLine(line);
    }
    finally {
        await handle.close().catch(() => { });
    }
    return true;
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
 *
 * The resolved file must sit directly in the target's canonical directory: a file symlink inside the root that
 * points into a different directory (even one also inside the root) is rejected on purpose, so a data-named
 * path can never be redirected to another part of the tree.
 * The open is O_NONBLOCK | O_NOFOLLOW so a FIFO cannot hang a thread and a swap after realpath cannot be followed.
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
        handle = await fs.open(canonicalTarget, fsConstants.O_RDONLY | fsConstants.O_NONBLOCK | fsConstants.O_NOFOLLOW);
        const stat = await handle.stat();
        if (!stat.isFile() || stat.size > opts.maxBytes) return undefined;
        // Read at most maxBytes + 1: a file that grew after fstat is refused rather than read whole.
        const chunks: Buffer[] = [];
        let total = 0;
        while (total <= opts.maxBytes) {
            const chunk = Buffer.alloc(Math.min(1024 * 1024, opts.maxBytes + 1 - total));
            const { bytesRead } = await handle.read(chunk, 0, chunk.length, null);
            if (!bytesRead) break;
            chunks.push(chunk.subarray(0, bytesRead));
            total += bytesRead;
        }
        if (total > opts.maxBytes) return undefined;
        return Buffer.concat(chunks).toString('utf8');
    }
    catch (error) {
        log.debug({ err: error, relPath }, 'readContainedFile: not readable');
        return undefined;
    }
    finally {
        await handle?.close().catch(() => { });
    }
}
/** Finder can stop answering (a permission question nobody sees, a busy Mac). Nobody waits longer than this. */
const FINDER_TIMEOUT_MS = 30_000;
async function askFinder(script: string, targets: string[]) {
    await promisify(execFile)('osascript', ['-e', script, ...targets], { timeout: FINDER_TIMEOUT_MS, killSignal: 'SIGKILL' });
}
const finderTimedOut = (error: unknown) => Boolean((error as { killed?: boolean } | undefined)?.killed);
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
    await askFinder(script, targets);
    return files.map(file => ({ file }));
  } catch (cause) {
    // Asking again for each file would wait as long every time.
    if (finderTimedOut(cause)) return Promise.all(files.map(async file => await fs.access(file).then(() => true, () => false)
      ? { file, error: new Error('Finder did not answer, so the file was kept. Try again.', { cause }) } : { file }));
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
        await askFinder(script, [target]);
    } catch (cause) {
        if (finderTimedOut(cause)) throw new Error('Finder did not answer, so nothing was moved to Trash. Try again.', { cause });
        throw new Error('Could not move the project to Trash. Its files were kept. Check that Finder can access the folder, then try again.', { cause });
    }
}
