import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FilmProject, VersionNode } from '../types';
import { apiJson } from './api';
import { previsAllPanels } from './previsAllPanels';

vi.mock('./api', () => ({
  projectRevision: () => 7,
  apiJson: vi.fn(),
}));

describe('previsAllPanels', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.resetAllMocks();
  });

  it('starts a server job, polls progress, and refreshes the project when the batch finishes', async () => {
    vi.useFakeTimers();
    const board = { id: 'board' } as VersionNode;
    const initial: FilmProject = {
      id: 'project', name: 'Film', projectRoot: '/test/film', revision: 1,
      aspectRatio: '16:9', fps: 24, targetDurationSec: 4,
      nodes: { board }, scenes: [], timelines: {}, styleTokens: {}, styleMarkdown: '',
    };
    const updated = { ...initial, revision: 8 };
    const job = { id: 'batch', projectId: initial.id, nodeId: board.id };
    vi.mocked(apiJson)
      .mockResolvedValueOnce({ job: { ...job, status: 'queued', panels: [
        { panelId: 'a', status: 'queued' }, { panelId: 'b', status: 'queued' },
      ] } })
      .mockResolvedValueOnce({ job: { ...job, status: 'running', panels: [
        { panelId: 'a', status: 'running' }, { panelId: 'b', status: 'queued' },
      ] } })
      .mockResolvedValueOnce({ job: { ...job, status: 'complete', panels: [
        { panelId: 'a', status: 'done' }, { panelId: 'b', status: 'skipped', reason: 'already.has_blocking' },
      ] } })
      .mockResolvedValueOnce(updated);
    const onProject = vi.fn();
    const onProgress = vi.fn();
    const result = previsAllPanels(initial, board, { aspectRatio: '16:9', onProject, onProgress });

    await vi.runAllTimersAsync();

    expect(await result).toBe(updated);
    expect(apiJson).toHaveBeenNthCalledWith(1, '/api/projects/project/nodes/board/previs-batch',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ revision: 7, aspectRatio: '16:9' }) }));
    expect(vi.mocked(apiJson).mock.calls.slice(1).map(([url]) => url)).toEqual([
      '/api/projects/project/previs-batch/batch',
      '/api/projects/project/previs-batch/batch',
      '/api/projects/project',
    ]);
    expect(onProgress.mock.calls.flat()).toEqual([
      { panelId: 'a', status: 'creating' }, { panelId: 'b', status: 'creating' },
      { panelId: 'a', status: 'blocking' }, { panelId: 'a', status: 'done' }, { panelId: 'b', status: 'done' },
    ]);
    expect(onProject).toHaveBeenCalledExactlyOnceWith(updated);
  });
});
