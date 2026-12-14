import { describe, expect, it, vi } from 'vitest';
import { executeProcess } from '../../src/runners/base.js';
import { runCodexImage } from '../../src/runners/codexRunner.js';

vi.mock('../../src/runners/base.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../src/runners/base.js')>(),
  executeProcess: vi.fn(),
}));

describe('Codex image runner errors', () => {
  it('uses the terminal process error ahead of warnings', async () => {
    vi.mocked(executeProcess).mockResolvedValueOnce({
      exitCode: 1,
      durationMs: 10,
      stdout: '',
      stderr: 'WARN: approval policy does not allow prompting\nError: Image tool is disabled.\nWarning: shutting down',
    });
    await expect(runCodexImage('Draw a tree', {})).rejects.toThrow(/^Codex CLI failed\. Error: Image tool is disabled\.$/);
  });

  it('reports the resolved model and usage with the final image path', async () => {
    vi.mocked(executeProcess).mockResolvedValueOnce({
      exitCode: 0, durationMs: 10, stdout: 'assets/frame.png',
      stderr: 'model: gpt-image-agent\ntokens used\n2,000',
    });
    await expect(runCodexImage('Draw a tree', {})).resolves.toEqual({
      text: 'assets/frame.png', model: 'gpt-image-agent', usage: { total: 2000 },
    });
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
