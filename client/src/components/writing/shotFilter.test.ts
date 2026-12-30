import { expect, it } from 'vitest';
import type { SceneShotEntry } from './pipelineFlowModel';
import { filterCounts, matches, scenesShown } from './shotFilter';

const done = { bestLayer: 'take', dots: { take: true }, status: {} } as SceneShotEntry;
const approved = { rehearsalState: 'approved', dots: {}, status: {} } as SceneShotEntry;
const skipped = { plan: { noCamera: true }, dots: {}, status: {} } as SceneShotEntry;
const planned = { rehearsalState: 'none', dots: {}, status: {} } as SceneShotEntry;
const scenes = [{ shots: [done, approved, skipped] }, { shots: [planned, planned] }, { shots: [] }];

it('counts every unfinished shot, including those still waiting for a camera, towards takes', () => {
  expect(filterCounts(scenes)).toEqual({ all: 5, waiting: 0, camera: 2, frame: 4, take: 4 });
  expect(filterCounts([])).toEqual({ all: 0, waiting: 0, camera: 0, frame: 0, take: 0 });
  expect(matches(done, 'all')).toBe(true);
  expect(matches(done, 'take')).toBe(false);
  expect(matches(skipped, 'camera')).toBe(false);
  expect(matches(planned, 'take')).toBe(true);
});

it('keeps whole scenes with a match and shows empty scenes only under All', () => {
  expect(scenesShown(scenes, 'all')).toEqual([true, true, true]);
  expect(scenesShown(scenes, 'camera')).toEqual([false, true, false]);
  expect(scenesShown(scenes, 'take')).toEqual([true, true, false]);
});

it('lists under Waiting for you only what a person has to decide', () => {
  const at = (over: object) => matches({ plan: { action: 'Waits.' }, rehearsalState: 'none', dots: {}, status: {}, ...over } as SceneShotEntry, 'waiting');
  expect([
    { rehearsalState: 'draft' }, { rehearsalState: 'stale' }, { rehearsalState: 'approved', hasFrames: true },
    { rehearsalState: 'approved', dots: { take: true } }, { frameJob: { state: 'failed' } },
  ].map(at)).toEqual([true, true, true, true, true]);
  expect([
    {}, { rehearsalState: 'approved' }, { rehearsalState: 'approved', dots: { keyframe: true } }, { takeJob: { state: 'working' } },
    { bestLayer: 'take', dots: { take: true } },
  ].map(at)).toEqual([false, false, false, false, false]);
});
