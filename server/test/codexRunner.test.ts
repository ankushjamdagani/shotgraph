import { afterEach, describe, expect, it, vi } from 'vitest';

const execMock = vi.fn();

vi.mock('../src/runners/base.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/runners/base.js')>();
  return {
    ...actual,
    executeProcess: execMock,
  };
});

const { buildCodexFolderArgs, runCodexFolder } = await import('../src/runners/codexRunner.js');

describe('codexRunner folder mode', () => {
  afterEach(() => {
    execMock.mockReset();
  });

  it('builds the expected argument list for a first call and a resume', () => {
    const first = buildCodexFolderArgs('build it', { cwd: '/tmp/work', model: 'o3' });
    expect(first).toEqual([
      '--ask-for-approval',
      'never',
      'exec',
      '--sandbox',
      'workspace-write',
      '--skip-git-repo-check',
      '--color',
      'never',
      '--cd',
      '/tmp/work',
      '--model',
      'o3',
      '--',
      'build it',
    ]);
    expect(first).not.toContain('--ephemeral');

    const resume = buildCodexFolderArgs('fix it', {
      cwd: '/tmp/work',
      sessionId: 'sess_123',
      images: ['/tmp/work/sheet.jpg', '/tmp/work/wide.jpg'],
    });
    expect(resume).toEqual([
      '--ask-for-approval',
      'never',
      'exec',
      '--sandbox',
      'workspace-write',
      '--skip-git-repo-check',
      '--color',
      'never',
      '--cd',
      '/tmp/work',
      'resume',
      'sess_123',
      '--image',
      '/tmp/work/sheet.jpg',
      '--image',
      '/tmp/work/wide.jpg',
      '--',
      'fix it',
    ]);
  });

  it('parses session id and token usage on success', async () => {
    execMock.mockResolvedValueOnce({
      exitCode: 0,
      stdout: 'Built world.json',
      stderr: 'session id: 0199-abc-def\nmodel: o3\ntokens used\n12,345\n',
      durationMs: 100,
    });

    const res = await runCodexFolder('build it', { cwd: '/tmp/work' });
    expect(res.text).toBe('Built world.json');
    expect(res.sessionId).toBe('0199-abc-def');
    expect(res.model).toBe('o3');
    expect(res.usage).toEqual({ total: 12345 });
  });

  it('surfaces usage-limit text in the thrown error', async () => {
    execMock.mockResolvedValueOnce({
      exitCode: 1,
      stdout: '',
      stderr: "You've hit your usage limit for Codex. Try again in 3 hours.",
      durationMs: 50,
    });

    await expect(runCodexFolder('build it', { cwd: '/tmp/work' })).rejects.toThrow(
      /usage limit/i,
    );
  });
});
