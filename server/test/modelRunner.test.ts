import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const execMock = vi.fn();
vi.mock('../src/runners/base.js', async (importOriginal) => ({ ...await importOriginal<typeof import('../src/runners/base.js')>(), executeProcess: execMock }));
vi.mock('../src/services/providerPreferences.js', () => ({
  requireProviderAccess: async () => {}, getProviderPreferences: async () => ({ defaults: { Text: 'engine:claude-cli' } }),
}));
const { runModelJson, takesPictures } = await import('../src/runners/modelRunner.js');

describe('pictures for a text model', () => {
  afterEach(() => { execMock.mockReset(); });

  it('go to Codex, each with its own flag', async () => {
    execMock.mockResolvedValue({ exitCode: 0, stdout: '{"ok":true}', stderr: '', durationMs: 1 });
    expect(await runModelJson('Look', 'codex-cli', { cwd: '/film', images: ['assets/a.png', 'assets/b.png'] })).toEqual({ ok: true });
    const args: string[] = execMock.mock.calls[0][1];
    expect(args.slice(args.indexOf('--image'), args.indexOf('--'))).toEqual(['--image', path.resolve('/film/assets/a.png'), '--image', path.resolve('/film/assets/b.png')]);
  });

  it('are refused before the call by an engine that takes none, also when it is the default', async () => {
    expect(takesPictures('claude-cli')).toBe(false);
    await expect(runModelJson('Look', 'ollama', { cwd: '/film', images: ['a.png'] })).rejects.toThrow('takes no pictures');
    await expect(runModelJson('Look', undefined, { cwd: '/film', images: ['a.png'] })).rejects.toThrow('takes no pictures');
    expect(execMock).not.toHaveBeenCalled();
  });

  it('never leave the project', async () => {
    await expect(runModelJson('Look', 'codex-cli', { cwd: '/film', images: ['../other/a.png'] })).rejects.toThrow('inside the project');
    await expect(runModelJson('Look', 'codex-cli', { images: ['a.png'] })).rejects.toThrow('folder');
    expect(execMock).not.toHaveBeenCalled();
  });
});
