import { describe, expect, it } from 'vitest';
import { filterActiveShotJobs, type ShotJobLike } from '../../src/domain/shotVideoJobs.js';

const job = (over: Partial<ShotJobLike> & Pick<ShotJobLike, 'id' | 'startedAt'>): ShotJobLike => ({
  nodeId: 'shot_1',
  status: 'waiting',
  ...over,
});

describe('filterActiveShotJobs', () => {
  it('keeps preparing, submitting, and waiting jobs without takes, oldest first', () => {
    const jobs = [
      job({ id: 'j3', status: 'waiting', startedAt: 300 }),
      job({ id: 'j1', status: 'preparing', startedAt: 100 }),
      job({ id: 'j2', status: 'submitting', startedAt: 200 }),
      job({ id: 'done', status: 'complete', startedAt: 50 }),
      job({ id: 'fail', status: 'failed', startedAt: 60 }),
      job({ id: 'taken', status: 'waiting', startedAt: 150 }),
      job({ id: 'other', nodeId: 'shot_2', status: 'waiting', startedAt: 120 }),
    ];
    expect(filterActiveShotJobs(jobs, 'shot_1', (item) => item.id === 'taken').map((item) => item.id))
      .toEqual(['j1', 'j2', 'j3']);
  });

  it('keeps a lost job until a newer group is started after it', () => {
    const lost = job({ id: 'lost', status: 'submitting', error: 'unknown', startedAt: 100, group: 'g1' });
    const sameGroup = job({ id: 'g1_b', status: 'waiting', startedAt: 200, group: 'g1' });
    expect(filterActiveShotJobs([lost, sameGroup], 'shot_1', () => false).map((item) => item.id))
      .toEqual(['lost', 'g1_b']);

    const newerGroup = job({ id: 'g2_a', status: 'waiting', startedAt: 300, group: 'g2' });
    expect(filterActiveShotJobs([lost, sameGroup, newerGroup], 'shot_1', () => false).map((item) => item.id))
      .toEqual(['g1_b', 'g2_a']);
  });

  it('treats jobs without a group as a group of their own', () => {
    const lostUngrouped = job({ id: 'lost', status: 'submitting', error: 'unknown', startedAt: 100 });
    const nextUngrouped = job({ id: 'next', status: 'waiting', startedAt: 200 });
    expect(filterActiveShotJobs([lostUngrouped, nextUngrouped], 'shot_1', () => false).map((item) => item.id))
      .toEqual(['next']);
  });

  it('keeps a finished take nobody saved, but not one that was saved and deleted', () => {
    const jobs = [
      job({ id: 'unsaved', status: 'complete', startedAt: 100, group: 'g1' }),
      job({ id: 'deleted', status: 'complete', startedAt: 200, group: 'g1', saved: true }),
      job({ id: 'elsewhere', status: 'complete', startedAt: 300 }),
    ];
    expect(filterActiveShotJobs(jobs, 'shot_1', () => false).map((item) => item.id)).toEqual(['unsaved']);
  });
});
