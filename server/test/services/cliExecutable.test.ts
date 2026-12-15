import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { commandExists } from '../../src/services/cliExecutable.js';

describe('commandExists', () => {
  it('returns true for an executable on PATH and false for missing or non-executable files', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'cli-exec-'));
    try {
      const bin = join(dir, 'my-tool');
      await writeFile(bin, '#!/bin/sh\nexit 0\n');
      await chmod(bin, 0o755);

      const nonExec = join(dir, 'plain-file');
      await writeFile(nonExec, 'hello');
      await chmod(nonExec, 0o644);

      expect(await commandExists('my-tool', dir)).toBe(true);
      expect(await commandExists(bin, '')).toBe(true);
      expect(await commandExists('plain-file', dir)).toBe(false);
      expect(await commandExists('missing-tool', dir)).toBe(false);
      expect(await commandExists('', dir)).toBe(false);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
