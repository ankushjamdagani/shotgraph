import { expect, it } from 'vitest';
import { changedSince, wayPatch, waysStore } from './waysStore';

const plan = { id: 'shot', action: 'She waits.', notes: '', lens: '50mm', shotType: 'MS' as const };
const way = { title: 'One face', action: 'She waits in silence.', notes: 'Low light', movement: 'Still', shotType: 'CU' as const, duration: 4 };

it('keeps answers per project, scene and shot and ignores cancelled or overtaken work', async () => {
  const store = waysStore('p', 'scene', 'shot');
  store.direct('quieter');
  const pending = store.ask(plan, async () => [way]);
  const signal = store.snapshot().running!.controller.signal;
  store.cancel();
  await pending;
  expect(signal.aborted).toBe(true);
  expect(store.snapshot().ways).toEqual([]);
  await Promise.all([store.ask(plan, async () => []), store.ask(plan, async () => [way])]);
  expect(waysStore('p', 'scene', 'shot').snapshot()).toMatchObject({ unseen: true, ways: [way] });
  for (const other of [waysStore('q', 'scene', 'shot'), waysStore('p', 'copy', 'shot'), waysStore('p', 'scene', 'other')]) {
    expect(other.snapshot().ways).toEqual([]);
  }
  store.seen();
  await store.ask(plan, async () => { throw new Error('Unavailable.'); });
  expect(store.snapshot()).toMatchObject({ direction: 'quieter', ways: [way], unseen: false, error: 'Unavailable.' });
});

it('recognises the original and suggested plans, including the original cast, place and lines', async () => {
  const store = waysStore('a', 'b', 'c');
  await store.ask(plan, async () => [way]);
  const taken = { ...plan, ...wayPatch(plan, way) };
  expect(taken.lens).toBeUndefined();
  expect(wayPatch(plan, { ...way, shotType: 'MS' })).not.toHaveProperty('lens');
  expect(wayPatch(plan, { ...way, shotType: 'MS', seenFrom: 'eyes' })).toHaveProperty('lens', undefined);
  for (const base of [plan, taken]) {
    expect(changedSince(store.snapshot(), base)).toBe(false);
    for (const change of [{ action: 'New' }, { notes: 'Night' }, { subjectAssetIds: ['m'] }, { locationId: 'l' },
      { shotType: 'WS' as const }, { movement: 'Follow' }, { duration: 5 }, { beatIds: ['line'] }]) {
      expect(changedSince(store.snapshot(), { ...base, ...change })).toBe(true);
    }
  }
});
