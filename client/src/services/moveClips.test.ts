import { describe, expect, it, vi } from 'vitest';
import type { RehearsalSnapshot } from '../../../server/src/services/projectService';
import type { FilmProject } from '../types';
import { ApiError } from './api';
import { captureMoveClips, getMoveClipState, moveClipKey } from './moveClips';

/** Answers as `apiFetch` does: it throws whatever the server refused. */
const json = (body: unknown, status = 200) => {
  if (status >= 400) throw new ApiError((body as { error?: string }).error ?? 'Refused', status, undefined, undefined, true, body);
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
};

function makeRehearsal(id = 'reh_1'): RehearsalSnapshot {
  return {
    id,
    durationSec: 1,
    aspectRatio: '16:9',
    fps: 24,
    detailLevel: 'look',
    camera: { cameraMovement: 'static' },
  };
}

function makeProject(id = 'proj_1'): FilmProject {
  return { id, nodes: {}, revision: 1 } as unknown as FilmProject;
}

describe('moveClips queue', () => {
  it('runs captures one at a time in queue order and clears state on finish', async () => {
    const order: string[] = [];
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => { releaseFirst = resolve; });

    const apiFetch = vi.fn(async (url: string) => {
      if (url.endsWith('/encode')) return json({ clips: { standInsUrl: 'a.mp4', cleanUrl: 'b.mp4', fps: 24, durationSec: 1, capturedAt: 'now' } });
      if (url.endsWith('/attach')) return json({ project: makeProject() });
      return json({ success: true });
    });
    const onUpdateProject = vi.fn();

    const p1 = captureMoveClips({
      projectId: 'proj_1',
      previsId: 'previs_1',
      planId: 'plan_1',
      rehearsal: makeRehearsal('r1'),
      transform: 'aces_filmic',
      apiFetch,
      onUpdateProject,
      renderClips: async (_r, _t, opts) => {
        order.push('start:plan_1');
        await firstGate;
        await opts?.onFrames?.({ from: 0, standIns: ['s0'], clean: ['c0'], done: 1, total: 1 });
        order.push('end:plan_1');
        return { count: 1, fps: 24, durationSec: 1 / 24 };
      },
    });

    const p2 = captureMoveClips({
      projectId: 'proj_1',
      previsId: 'previs_1',
      planId: 'plan_2',
      rehearsal: makeRehearsal('r2'),
      transform: 'aces_filmic',
      apiFetch,
      onUpdateProject,
      renderClips: async (_r, _t, opts) => {
        order.push('start:plan_2');
        await opts?.onFrames?.({ from: 0, standIns: ['s0'], clean: ['c0'], done: 1, total: 1 });
        order.push('end:plan_2');
        return { count: 1, fps: 24, durationSec: 1 / 24 };
      },
    });

    expect(getMoveClipState(moveClipKey('proj_1', 'previs_1', 'plan_2'))).toEqual({ kind: 'waiting' });
    releaseFirst();
    await Promise.all([p1, p2]);

    expect(order).toEqual(['start:plan_1', 'end:plan_1', 'start:plan_2', 'end:plan_2']);
    expect(getMoveClipState(moveClipKey('proj_1', 'previs_1', 'plan_1'))).toBeUndefined();
    expect(getMoveClipState(moveClipKey('proj_1', 'previs_1', 'plan_2'))).toBeUndefined();
    expect(onUpdateProject).toHaveBeenCalledTimes(2);
  });

  it('aborts and replaces an active capture for the same key', async () => {
    let firstSignal: AbortSignal | undefined;
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => { releaseFirst = resolve; });

    const apiFetch = vi.fn(async (url: string) => {
      if (url.endsWith('/encode')) return json({ clips: { standInsUrl: 'a.mp4', cleanUrl: 'b.mp4', fps: 24, durationSec: 1, capturedAt: 'now' } });
      if (url.endsWith('/attach')) return json({ project: makeProject() });
      return json({ success: true });
    });
    const onUpdateProject = vi.fn();

    const p1 = captureMoveClips({
      projectId: 'proj_1',
      previsId: 'previs_1',
      planId: 'plan_replace',
      rehearsal: makeRehearsal('r1'),
      transform: 'aces_filmic',
      apiFetch,
      onUpdateProject,
      renderClips: async (_r, _t, opts) => {
        firstSignal = opts?.signal;
        await firstGate;
        if (opts?.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        return { count: 1, fps: 24, durationSec: 1 / 24 };
      },
    });

    const p2 = captureMoveClips({
      projectId: 'proj_1',
      previsId: 'previs_1',
      planId: 'plan_replace',
      rehearsal: makeRehearsal('r2'),
      transform: 'aces_filmic',
      apiFetch,
      onUpdateProject,
      renderClips: async (_r, _t, opts) => {
        await opts?.onFrames?.({ from: 0, standIns: ['s0'], clean: ['c0'], done: 1, total: 1 });
        return { count: 1, fps: 24, durationSec: 1 / 24 };
      },
    });

    expect(firstSignal?.aborted).toBe(true);
    releaseFirst();
    await Promise.all([p1, p2]);
    expect(onUpdateProject).toHaveBeenCalledTimes(1);
    expect(getMoveClipState(moveClipKey('proj_1', 'previs_1', 'plan_replace'))).toBeUndefined();
  });

  it('retries failed batch or encode twice before succeeding', async () => {
    let frameAttempts = 0;
    let encodeAttempts = 0;
    const apiFetch = vi.fn(async (url: string) => {
      if (url.endsWith('/frames')) {
        frameAttempts += 1;
        if (frameAttempts <= 2) return json({ error: 'transient' }, 500);
        return json({ success: true });
      }
      if (url.endsWith('/encode')) {
        encodeAttempts += 1;
        if (encodeAttempts <= 2) return json({ error: 'transient' }, 500);
        return json({ clips: { standInsUrl: 'a.mp4', cleanUrl: 'b.mp4', fps: 24, durationSec: 1, capturedAt: 'now' } });
      }
      return json({ project: makeProject() });
    });
    const onUpdateProject = vi.fn();

    await captureMoveClips({
      projectId: 'proj_1',
      previsId: 'previs_1',
      planId: 'plan_retry',
      rehearsal: makeRehearsal(),
      transform: 'aces_filmic',
      apiFetch,
      onUpdateProject,
      retryDelayMs: 0,
      renderClips: async (_r, _t, opts) => {
        await opts?.onFrames?.({ from: 0, standIns: ['s0'], clean: ['c0'], done: 1, total: 1 });
        return { count: 1, fps: 24, durationSec: 1 / 24 };
      },
    });

    expect(frameAttempts).toBe(4); // 2 failures + 1 success for standIns, then 1 success for clean
    expect(encodeAttempts).toBe(3);
    expect(onUpdateProject).toHaveBeenCalledTimes(1);
    expect(getMoveClipState(moveClipKey('proj_1', 'previs_1', 'plan_retry'))).toBeUndefined();
  });

  it('stops silently without failed state when server returns 409 for replaced approval', async () => {
    const apiFetch = vi.fn(async (url: string) => {
      if (url.endsWith('/encode')) return json({ error: 'The approved rehearsal changed.', approvalReplaced: true }, 409);
      return json({ success: true });
    });
    const onUpdateProject = vi.fn();

    await captureMoveClips({
      projectId: 'proj_1',
      previsId: 'previs_1',
      planId: 'plan_409',
      rehearsal: makeRehearsal(),
      transform: 'aces_filmic',
      apiFetch,
      onUpdateProject,
      retryDelayMs: 0,
      renderClips: async (_r, _t, opts) => {
        await opts?.onFrames?.({ from: 0, standIns: ['s0'], clean: ['c0'], done: 1, total: 1 });
        return { count: 1, fps: 24, durationSec: 1 / 24 };
      },
    });

    expect(onUpdateProject).not.toHaveBeenCalled();
    expect(getMoveClipState(moveClipKey('proj_1', 'previs_1', 'plan_409'))).toBeUndefined();
  });

  it('keeps trying to attach when the project moved on meanwhile, without marking it as in conflict', async () => {
    const attaches: Array<{ rebases?: boolean }> = [];
    const onUpdateProject = vi.fn();
    await captureMoveClips({
      projectId: 'proj_1', previsId: 'previs_1', planId: 'plan_moved_on',
      rehearsal: makeRehearsal(), transform: 'aces_filmic', onUpdateProject, retryDelayMs: 0,
      apiFetch: async (url, init) => {
        if (!url.endsWith('/attach')) return json({ clips: { standInsUrl: 'a.mp4', cleanUrl: 'b.mp4', fps: 24, durationSec: 1, capturedAt: 'now' } });
        attaches.push({ rebases: init?.rebases });
        return attaches.length < 5 ? json({ error: 'Project revision conflict.' }, 409) : json({ project: makeProject() });
      },
      renderClips: async () => ({ count: 1, fps: 24, durationSec: 1 / 24 }),
    });
    expect(attaches).toEqual(Array(5).fill({ rebases: true }));
    expect(onUpdateProject).toHaveBeenCalledTimes(1);
    expect(getMoveClipState(moveClipKey('proj_1', 'previs_1', 'plan_moved_on'))).toBeUndefined();
  });
});
