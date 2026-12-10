import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { readContainedFile, readOwnFile } from '../../src/services/fileSafety.js';

const dirs: string[] = [];
async function tmp(prefix = 'fs-safety-') {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}
afterEach(async () => { await Promise.all(dirs.splice(0).map(dir => fs.rm(dir, { recursive: true, force: true }))); });

describe('readContainedFile', () => {
  it('reads a regular file inside the root', async () => {
    const root = await tmp();
    await fs.mkdir(path.join(root, 'sub'));
    await fs.writeFile(path.join(root, 'sub', 'a.txt'), 'hello');
    expect(await readContainedFile(root, 'sub/a.txt', { maxBytes: 100 })).toBe('hello');
  });

  it('refuses traversal, missing files, directories and oversized files without throwing', async () => {
    const root = await tmp();
    const outside = await tmp('outside-');
    await fs.writeFile(path.join(outside, 'secret.txt'), 'secret');
    await fs.mkdir(path.join(root, 'dir'));
    await fs.writeFile(path.join(root, 'big.txt'), 'x'.repeat(50));
    const rel = path.relative(root, path.join(outside, 'secret.txt'));
    expect(await readContainedFile(root, rel, { maxBytes: 100 })).toBeUndefined();
    expect(await readContainedFile(root, 'nope.txt', { maxBytes: 100 })).toBeUndefined();
    expect(await readContainedFile(root, 'dir', { maxBytes: 100 })).toBeUndefined();
    expect(await readContainedFile(root, '.', { maxBytes: 100 })).toBeUndefined();
    expect(await readContainedFile(root, 'big.txt', { maxBytes: 10 })).toBeUndefined();
    expect(await readContainedFile(path.join(root, 'missing-root'), 'a', { maxBytes: 10 })).toBeUndefined();
  });

  it('refuses a file symlinked outside the root and a directory symlinked outside the root', async () => {
    const root = await tmp();
    const outside = await tmp('outside-');
    await fs.writeFile(path.join(outside, 'secret.txt'), 'secret');
    await fs.symlink(path.join(outside, 'secret.txt'), path.join(root, 'link.txt'));
    await fs.symlink(outside, path.join(root, 'linkdir'));
    expect(await readContainedFile(root, 'link.txt', { maxBytes: 100 })).toBeUndefined();
    expect(await readContainedFile(root, 'linkdir/secret.txt', { maxBytes: 100 })).toBeUndefined();
  });

  it('follows symlinks that stay inside the root', async () => {
    const root = await tmp();
    await fs.writeFile(path.join(root, 'real.txt'), 'ok');
    await fs.symlink(path.join(root, 'real.txt'), path.join(root, 'alias.txt'));
    expect(await readContainedFile(root, 'alias.txt', { maxBytes: 100 })).toBe('ok');
  });

  it('rejects an in-root file symlink that points into a different directory', async () => {
    const root = await tmp();
    await fs.mkdir(path.join(root, 'a'));
    await fs.mkdir(path.join(root, 'b'));
    await fs.writeFile(path.join(root, 'b', 'f.txt'), 'in b');
    await fs.symlink(path.join(root, 'b', 'f.txt'), path.join(root, 'a', 'f.txt'));
    expect(await readContainedFile(root, 'a/f.txt', { maxBytes: 100 })).toBeUndefined();
  });

  it.skipIf(process.platform === 'win32')('returns undefined for a FIFO without hanging', async () => {
    const root = await tmp();
    execFileSync('mkfifo', [path.join(root, 'pipe.txt')]);
    expect(await readContainedFile(root, 'pipe.txt', { maxBytes: 100 })).toBeUndefined();
  });

  it('reads a file exactly at the cap', async () => {
    const root = await tmp();
    await fs.writeFile(path.join(root, 'edge.txt'), 'x'.repeat(10));
    expect(await readContainedFile(root, 'edge.txt', { maxBytes: 10 })).toBe('x'.repeat(10));
  });
});

describe('readOwnFile', () => {
  it('reads a file within the cap, is undefined when missing, and refuses one over the cap with EFBIG', async () => {
    const root = await tmp();
    const file = path.join(root, 'ledger.jsonl');
    expect(await readOwnFile(file, 10)).toBeUndefined();
    await fs.writeFile(file, '0123456789');
    expect(await readOwnFile(file, 10)).toBe('0123456789');
    await fs.appendFile(file, 'x');
    await expect(readOwnFile(file, 10)).rejects.toMatchObject({ code: 'EFBIG' });
  });

  it('throws on a directory instead of reading it as empty', async () => {
    const root = await tmp();
    await expect(readOwnFile(root, 10)).rejects.toMatchObject({ code: 'EISDIR' });
  });
});
