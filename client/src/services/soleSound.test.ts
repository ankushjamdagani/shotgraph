import { expect, it, vi } from 'vitest';
import { startAudition } from './audioAudition';
import { claimSound } from './soleSound';

const player = (extra: object = {}) => {
  const events = new EventTarget();
  return {
    muted: false, volume: 1, paused: false, closest: () => null,
    pause: vi.fn(() => { events.dispatchEvent(new Event('pause')); }),
    addEventListener: events.addEventListener.bind(events) as HTMLMediaElement['addEventListener'],
    ...extra,
  };
};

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
it('a player that was paused is let go, and takes the sound again when it plays on', () => {
  const first = player(), second = player();
  claimSound(first);
  first.pause();
  claimSound(second);
  expect(first.pause).toHaveBeenCalledTimes(1);
  claimSound(first);
  expect(second.pause).toHaveBeenCalledTimes(1);
});
