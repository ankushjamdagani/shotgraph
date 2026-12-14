import { describe, expect, it, vi } from 'vitest';
import { executeProcess } from '../../src/runners/base.js';
import { runCodexImage } from '../../src/runners/codexRunner.js';

vi.mock('../../src/runners/base.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../src/runners/base.js')>(),
  executeProcess: vi.fn(),
}));

describe('Codex image runner errors', () => {
  it('uses the terminal error event ahead of process warnings', async () => {
    vi.mocked(executeProcess).mockResolvedValueOnce({
      exitCode: 1,
      durationMs: 10,
      stdout: JSON.stringify({ type: 'turn.failed', error: { message: 'Image tool is disabled.' } }),
      stderr: 'WARN: approval policy does not allow prompting',
    });
    await expect(runCodexImage('Draw a tree', {})).rejects.toThrow(/^Codex CLI failed\. Image tool is disabled\.$/);
  });

  it('finds the actual error line when the CLI emits plain text', async () => {
    vi.mocked(executeProcess).mockResolvedValueOnce({
      exitCode: 1,
      durationMs: 10,
      stdout: '',
      stderr: 'WARN: no approvals\nError: credentials expired\nWarning: shutting down',
    });
    await expect(runCodexImage('Draw a tree', {})).rejects.toThrow(/^Codex CLI failed\. Error: credentials expired$/);
  });
});
