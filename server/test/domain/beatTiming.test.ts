import { expect, it } from 'vitest';
import { beatsForPanel, panelForBeat, lineLengthSec, DIALOGUE_TRAILING_PAUSE_SEC, SILENCE_DEFAULT_SEC } from '../../src/domain/beatTiming.js';

it('resolves ordered beat identities, skips missing IDs and chooses the first covering panel', () => {
  const beats = ['a', 'b', 'c'].map(id => ({ kind: 'action' as const, id, description: id }));
  const panel = { id: 'one', action: '', notes: '', beatIds: ['b', 'gone', 'a'] };
  expect(beatsForPanel(panel, beats)).toEqual([beats[1], beats[0]]);
  expect(beatsForPanel({}, beats)).toEqual([]);
  expect(panelForBeat(beats[0], [panel, { ...panel, id: 'two' }])).toBe(panel);
  expect(panelForBeat(beats[2], [panel])).toBeUndefined();
});

it('counts speech separately from pauses', () => {
  expect(lineLengthSec({ line: 'Go' })).toBe(0.6);
  expect(lineLengthSec({ line: '  one  two three ' })).toBe(1.2);
  expect(lineLengthSec({ line: 'Go' }, { durationSec: 0.2 })).toBe(0.2);
  expect([DIALOGUE_TRAILING_PAUSE_SEC, SILENCE_DEFAULT_SEC]).toEqual([0.35, 1.5]);
});
