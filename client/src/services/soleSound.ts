import { useEffect, useRef } from 'react';
import { startAudition } from './audioAudition';

/** For a player made of several parts: takes the sound while it runs, and stops when something else takes it. */
export function useSoleSound(playing: boolean, stop: () => void) {
  const latest = useRef(stop);
  latest.current = stop;
  useEffect(() => {
    if (!playing) return;
    const run = startAudition();
    const pause = () => latest.current();
    run.signal.addEventListener('abort', pause, { once: true });
    return () => {
      run.signal.removeEventListener('abort', pause);
      run.abort();
    };
  }, [playing]);
}

type Player = Pick<HTMLMediaElement, 'muted' | 'volume' | 'paused' | 'pause' | 'addEventListener'> & { closest(selector: string): unknown };
let holder: { media: Player; signal: AbortSignal } | undefined;

/** A player on the page starts to sound. Inside `data-sound-part` the player around it answers for it. */
export function claimSound(media: Player) {
  if (media.paused || media.muted || media.volume === 0 || media.closest('[data-sound-part]')) return;
  if (holder?.media === media && !holder.signal.aborted) return;
  const { signal } = startAudition();
  holder = { media, signal };
  const silence = () => media.pause();
  // A closed panel's player must not be kept. It also pauses when it leaves the page or ends.
  const release = () => {
    signal.removeEventListener('abort', silence);
    if (holder?.media === media) holder = undefined;
  };
  signal.addEventListener('abort', silence, { once: true });
  media.addEventListener('pause', release, { once: true });
}

/** Media events do not bubble, so they are caught on the way down. */
export function watchMediaSound(target: Document) {
  const claim = (event: Event) => { if (event.target instanceof HTMLMediaElement) claimSound(event.target); };
  target.addEventListener('play', claim, true);
  target.addEventListener('volumechange', claim, true);
}
