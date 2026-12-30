import { useSyncExternalStore } from 'react';

/** Below it the film page shows one view at a time. The same width as the `sm:` classes. */
const query = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(max-width: 639px)') : undefined;

const watching = new Set<() => void>();
let held = false;

/** A phone turned on its side is wider, but stays a phone from here on, until it is let go and upright again. */
export function holdPhone() {
  held = true;
  return () => {
    const release = () => {
      held = false;
      for (const changed of watching) changed();
    };
    // Turning what is on the screen into the page of a desktop is no answer to letting go of a button.
    if (query && !query.matches && window.matchMedia('(pointer: coarse)').matches) query.addEventListener('change', release, { once: true });
    else release();
  };
}

export const isPhone = () => held || (query?.matches ?? false);

export const usePhone = () => useSyncExternalStore(
  (changed) => {
    watching.add(changed);
    query?.addEventListener('change', changed);
    return () => { watching.delete(changed); query?.removeEventListener('change', changed); };
  },
  isPhone,
  () => false,
);
