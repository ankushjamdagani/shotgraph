import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';

const { execFile } = vi.hoisted(() => ({
  // What Node reports for a command that was stopped at its timeout.
  execFile: vi.fn((...args: unknown[]) => (args.at(-1) as (error: Error) => void)(Object.assign(new Error('stopped'), { killed: true }))),
}));
vi.mock('node:child_process', async (original) => ({ ...(await original<typeof import('node:child_process')>()), execFile }));
vi.mock('child_process', async (original) => ({ ...(await original<typeof import('node:child_process')>()), execFile }));

it.runIf(process.platform === 'darwin')('asks a Finder that does not answer only once, and keeps the files', async () => {
  const { moveFilesToTrash, moveToTrash } = await import('../../src/services/fileSafety.js');
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-finder-'));
  try {
    const files = ['a.png', 'b.png'].map((name) => path.join(root, name));
    for (const file of files) await fs.writeFile(file, 'keep');
    const results = await moveFilesToTrash(files);
    expect(results.map(({ error }) => String(error))).toEqual(Array(2).fill(expect.stringContaining('did not answer')));
    expect(execFile).toHaveBeenCalledTimes(1);
    expect(execFile.mock.calls[0][2]).toMatchObject({ timeout: expect.any(Number) });
    await expect(moveToTrash(files[0])).rejects.toThrow('did not answer');
    expect(await fs.readFile(files[0], 'utf8')).toBe('keep');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
