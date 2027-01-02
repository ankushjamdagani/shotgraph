import { describe, expect, it } from 'vitest';
import { classifyShotJobs, failureMessage, mergeJobs, waitingForSelection, type ShotVideoJob, type TakeJobFailure } from './takeJobs';

const job = (over: Partial<ShotVideoJob>): ShotVideoJob => ({
  id: 'j1', nodeId: 's1', status: 'waiting', startedAt: 1000, ...over,
});

const failure = (over: Partial<TakeJobFailure> = {}): TakeJobFailure => ({
  total: 1, message: 'Out of memory', asked: {}, ...over,
});

describe('takeJobs', () => {
  it('separates waiting, lost, and unsaved jobs', () => {
    const result = classifyShotJobs([
      job({ id: 'w', status: 'waiting' }),
      job({ id: 'p', status: 'preparing' }),
      job({ id: 's', status: 'submitting' }),
      job({ id: 'l', status: 'submitting', error: 'Connection reset' }),
      job({ id: 'u', status: 'complete', saved: false }),
    ], [failure()], new Set(['u']));

    expect(result.waiting.map((j) => j.id)).toEqual(['w', 'p', 's']);
    expect(result.lost.map((j) => j.jobId)).toEqual(['l']);
    expect(result.unsaved.map((j) => j.id)).toEqual(['u']);
    expect(result.owed).toBe(true);
    // Never offer Try again while a job is lost or unsaved.
    expect(result.failed).toEqual([]);
  });

  it('counts a finished one as on its way until saving it fails', () => {
    const done = job({ id: 'u', status: 'complete' });
    expect(classifyShotJobs([done], [])).toMatchObject({ waiting: [done], owed: false });
  });

  it('treats a start without an answer as lost, never as one to try again', () => {
    const result = classifyShotJobs([], [failure({ unclear: true, asked: { note: 'Slower' } }), failure({ total: 2 })]);
    expect(result).toMatchObject({ owed: true, failed: [], lost: [{ asked: { note: 'Slower' } }] });
  });

  it('keeps a job that was started while the list was on its way', () => {
    const [old, gone, fresh] = [job({ id: 'old' }), job({ id: 'gone' }), job({ id: 'fresh' })];
    expect(mergeJobs([old, gone, fresh], [old], new Set(['old', 'gone'])).map((j) => j.id)).toEqual(['old', 'fresh']);
  });

  it('surfaces failures when nothing is lost or unsaved', () => {
    const result = classifyShotJobs([job({ id: 'w', status: 'waiting' })], [failure({ total: 2 })]);
    expect(result.owed).toBe(false);
    expect(result.failed).toHaveLength(1);
    expect(failureMessage(result.failed)).toBe('1 of 2 takes was not made: Out of memory');
    expect(failureMessage([failure({ total: 1 })])).toBe('The take was not made: Out of memory');
  });

  it('matches waiting jobs to New take or the take they were asked from', () => {
    const waiting = [
      job({ id: 'n1' }),
      job({ id: 'a1', asked: { after: 't1' } }),
    ];
    expect(waitingForSelection(waiting, undefined).map((j) => j.id)).toEqual(['n1']);
    expect(waitingForSelection(waiting, 't1').map((j) => j.id)).toEqual(['a1']);
    expect(waitingForSelection(waiting, 't2')).toEqual([]);
  });
});
