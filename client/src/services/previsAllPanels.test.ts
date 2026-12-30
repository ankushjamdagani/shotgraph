import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FilmProject, VersionNode } from '../types';
import type { AiActionState } from '../components/ai/useAiAction';
import { apiJson } from './api';
import { previsAllPanels } from './previsAllPanels';

vi.mock('./api', () => ({
  projectRevision: () => 7,
  decisionRequired: () => undefined,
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
      aspectRatio: '16:9', fps: 24,
      nodes: { board }, scenes: [], timelines: {}, styleTokens: {}, styleMarkdown: '',
    };
    const updated = { ...initial, revision: 8 };
    const job = { id: 'batch', projectId: initial.id, nodeId: board.id };
    vi.mocked(apiJson)
      .mockResolvedValueOnce({ job: { ...job, status: 'queued', panels: [
        { planId: 'a', status: 'queued' }, { planId: 'b', status: 'queued' },
      ] } })
      .mockResolvedValueOnce({ job: { ...job, status: 'running', panels: [
        { planId: 'a', status: 'running' }, { planId: 'b', status: 'queued' },
      ] } })
      .mockResolvedValueOnce({ job: { ...job, status: 'complete', panels: [
        { planId: 'a', status: 'done' }, { planId: 'b', status: 'skipped', reason: 'already.has_changes' },
      ] } })
      .mockResolvedValueOnce(updated);
    const onProject = vi.fn();
    const onProgress = vi.fn();
    const result = previsAllPanels(initial, board, { aspectRatio: '16:9', sets: {} as AiActionState, onProject, onProgress });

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
      { planId: 'a', status: 'creating' }, { planId: 'b', status: 'creating' },
      { planId: 'a', status: 'blocking' }, { planId: 'a', status: 'done' }, { planId: 'b', status: 'skipped', reason: 'already.has_changes' },
    ]);
    expect(onProject).toHaveBeenCalledExactlyOnceWith(updated);
  });
});
