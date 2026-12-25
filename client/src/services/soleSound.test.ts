import { expect, it, vi } from 'vitest';
import { startAudition } from './audioAudition';
import { claimSound } from './soleSound';

const player = (extra: object = {}) => ({ muted: false, volume: 1, paused: false, closest: () => null, pause: vi.fn(), ...extra });

it('a player that starts pauses the one before it, and an audition pauses both', () => {
  const first = player(), second = player();
  claimSound(first);
  claimSound(second);
  expect(first.pause).toHaveBeenCalledTimes(1);
  expect(second.pause).not.toHaveBeenCalled();
  startAudition();
  expect(second.pause).toHaveBeenCalledTimes(1);
});
it('silent players and parts of a larger player leave the sound alone', () => {
  const run = startAudition();
  claimSound(player({ muted: true }));
  claimSound(player({ closest: () => ({}) }));
  expect(run.signal.aborted).toBe(false);
});
it('starting again does not pause itself', () => {
  const only = player();
  claimSound(only);
  claimSound(only);
  expect(only.pause).not.toHaveBeenCalled();
});
