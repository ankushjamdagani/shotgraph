import { describe, expect, it } from 'vitest';
import { detectJobTransitions, formatElapsed, isActiveProjectJob, type ProjectJob } from './projectJobs';

const makeJob = (overrides: Partial<ProjectJob> & { id: string; status: ProjectJob['status'] }): ProjectJob => ({
  nodeId: 'node-1',
  startedAt: 1_000_000,
  ...overrides,
});

describe('detectJobTransitions', () => {
  it('fires nothing on first load even if jobs are already complete or failed', () => {
    const first = [
      makeJob({ id: 'j1', status: 'complete' }),
      makeJob({ id: 'j2', status: 'failed', error: 'Boom' }),
      makeJob({ id: 'j3', status: 'waiting' }),
    ];
    const { transitions, nextStatuses } = detectJobTransitions(null, first);
    expect(transitions).toEqual([]);
    expect(nextStatuses.get('j3')).toBe('waiting');
  });

  it('fires once when an active job transitions to complete', () => {
    const { nextStatuses: s1 } = detectJobTransitions(null, [makeJob({ id: 'j1', status: 'waiting' })]);

    const completed = [makeJob({ id: 'j1', status: 'complete' })];
    const r2 = detectJobTransitions(s1, completed);
    expect(r2.transitions).toEqual([{ type: 'complete', job: completed[0] }]);

    // Subsequent polls with the same completed job must not fire again.
    const r3 = detectJobTransitions(r2.nextStatuses, completed);
    expect(r3.transitions).toEqual([]);
  });

  it('fires once when an active job transitions to failed', () => {
    const { nextStatuses: s1 } = detectJobTransitions(null, [makeJob({ id: 'j1', status: 'submitting' })]);

    const failed = [makeJob({ id: 'j1', status: 'failed', error: 'Timeout' })];
    const r2 = detectJobTransitions(s1, failed);
    expect(r2.transitions).toEqual([{ type: 'failed', job: failed[0] }]);

    const r3 = detectJobTransitions(r2.nextStatuses, failed);
    expect(r3.transitions).toEqual([]);
  });

  it('does not fire for cancelled jobs', () => {
    const { nextStatuses: s1 } = detectJobTransitions(null, [makeJob({ id: 'j1', status: 'waiting' })]);
    const cancelled = [makeJob({ id: 'j1', status: 'cancelled' })];
    const r2 = detectJobTransitions(s1, cancelled);
    expect(r2.transitions).toEqual([]);
  });
});

describe('formatElapsed', () => {
  it('formats mm:ss from startedAt and clamps negative values to 00:00', () => {
    expect(formatElapsed(10_000, 10_000)).toBe('00:00');
    expect(formatElapsed(10_000, 15_500)).toBe('00:05');
    expect(formatElapsed(10_000, 10_000 + 125_000)).toBe('02:05');
    expect(formatElapsed(20_000, 10_000)).toBe('00:00');
  });
});

describe('isActiveProjectJob', () => {
  it('treats preparing, submitting, and waiting as active', () => {
    expect(isActiveProjectJob({ status: 'preparing' })).toBe(true);
    expect(isActiveProjectJob({ status: 'submitting' })).toBe(true);
    expect(isActiveProjectJob({ status: 'waiting' })).toBe(true);
    expect(isActiveProjectJob({ status: 'complete' })).toBe(false);
    expect(isActiveProjectJob({ status: 'failed' })).toBe(false);
    expect(isActiveProjectJob({ status: 'cancelled' })).toBe(false);
  });
});
