import { describe, expect, it } from 'vitest';
import { fitPerformanceCue, settledTargetFrame } from '../../src/services/privateDirector/performanceCue.js';

describe('settledTargetFrame', () => {
  const away = [0.96, 0.73], toward = [0.72, 0.98];
  const criteria = { minimum: 3, threshold: 0.8, margin: 0.1 };
  it('finds the held change after a blink or brief false match', () => {
    const samples = [away, toward, null, away, toward, toward, toward];
    expect(settledTargetFrame({ ...criteria, samples })).toBe(4);
  });
  it('requires a visible starting pose after the last edit', () => {
    const samples = [away, away, toward, toward, toward];
    expect(settledTargetFrame({ ...criteria, samples, cuts: [2] })).toBeUndefined();
    expect(settledTargetFrame({ ...criteria, samples, cuts: [1] })).toBe(2);
    expect(() => settledTargetFrame({ ...criteria, samples, cuts: [5] })).toThrow();
  });
  it('reports insufficient evidence for ambiguous, partial or missing final poses', () => {
    for (const uncertain of [null, [0.85, 0.87], [0.2, 0.55]]) {
      expect(settledTargetFrame({ ...criteria, samples: [away, uncertain, toward, toward] })).toBeUndefined();
    }
  });
});

function example() {
  const samples = (n: number) => Array.from({ length: n }, () => ({ usable: true, motion: 1 as number | null }));
  const response = { sha: 'a'.repeat(64), fps: 24, samples: samples(16) };
  response.samples[3].motion = 21;
  const lead = {
    sha: 'b'.repeat(64), fps: 24, samples: samples(20),
    joins: [{ endExclusive: 19, difference: 2 }],
  };
  return {
    frames: 24, cue: 18, radius: 2, tolerance: 2, minimumPeak: 10,
    minDifference: 0.2, maxDifference: 6, response, leads: [lead],
  };
}

describe('fitPerformanceCue', () => {
  it('fits a continuous lead and response without changing the shot length', () => {
    const plan = example();
    expect(fitPerformanceCue(plan)).toEqual({
      parts: [
        { sha: plan.leads[0].sha, from: 4, frames: 15 },
        { sha: plan.response.sha, from: 0, frames: 9 },
      ],
      eventFrame: 18, deltaFrames: 0, difference: 2,
    });
  });

  it('chooses timing first and the least visible join for tied cues', () => {
    const plan = example();
    plan.leads[0].joins.push({ endExclusive: 14, difference: 0.5 }, { endExclusive: 17, difference: 1 });
    const best = fitPerformanceCue(plan)!;
    expect(best.parts[0]).toMatchObject({ from: 2, frames: 15 });
    expect(best.difference).toBe(1);
  });

  it('does not count movement across the splice as acting', () => {
    const plan = example();
    plan.leads[0].samples[17].motion = 99;
    plan.response.samples[0].motion = 95;
    expect(fitPerformanceCue(plan)?.eventFrame).toBe(18);
    plan.response.samples[3].motion = 2;
    expect(fitPerformanceCue(plan)).toBeUndefined();
  });

  it('can fall back inside the tolerance but never repeat a frame to stretch a short lead', () => {
    const plan = example();
    plan.leads[0].joins[0].endExclusive = 13;
    expect(fitPerformanceCue(plan)?.deltaFrames).toBe(-2);
    plan.leads[0].joins[0].endExclusive--;
    expect(fitPerformanceCue(plan)).toBeUndefined();
  });

  it('rejects missing evidence and failed checks anywhere in selected footage', () => {
    const plan = example();
    plan.leads[0].samples[0].usable = false;
    expect(fitPerformanceCue(plan)).toBeDefined();
    plan.leads[0].samples[13].usable = false;
    expect(fitPerformanceCue(plan)).toBeUndefined();
    plan.leads[0].samples[13].usable = true;
    plan.response.samples[0].usable = false;
    expect(fitPerformanceCue(plan)).toBeUndefined();
    plan.response.samples[0].usable = true;
    for (const s of plan.leads[0].samples) s.motion = null;
    expect(fitPerformanceCue(plan)).toBeUndefined();
  });

  it('does not approve a second peak as strong as the intended event', () => {
    const plan = example();
    plan.leads[0].samples[10].motion = 21;
    expect(fitPerformanceCue(plan)).toBeUndefined();
  });

  it('rejects gaps, duplicate sources, differing frame rates and invalid bounds', () => {
    const plan = example();
    const lead = plan.leads[0];
    for (const changes of [{ sha: plan.response.sha }, { fps: 25 },
      { joins: [] }, { joins: [{ endExclusive: 21, difference: 2 }] },
      { joins: [{ endExclusive: 17, difference: 0 }] },
      { joins: [{ endExclusive: 17, difference: 9 }] }]) {
      expect(fitPerformanceCue({ ...plan, leads: [{ ...lead, ...changes }] })).toBeUndefined();
    }
    for (const changes of [{ cue: 24 }, { radius: 0.5 }, { minimumPeak: 0 }, { minDifference: 7 }]) {
      expect(() => fitPerformanceCue({ ...plan, ...changes })).toThrow();
    }
  });
});
