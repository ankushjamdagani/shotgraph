import { useSyncExternalStore } from 'react';

const browser = typeof window !== 'undefined' && Boolean(window.matchMedia);
/** Below it the film page shows one view at a time. The same width as the `sm:` classes. */
const narrow = browser ? window.matchMedia('(max-width: 639px)') : undefined;
const touched = browser ? window.matchMedia('(pointer: coarse)') : undefined;

/**
 * A narrow page, or a phone however it is held: turned on its side it is wider than one, and changing to the page of a
 * desktop then would take away what somebody is drawing or recording.
 */
export const isPhone = () => Boolean(narrow?.matches || (touched?.matches && Math.min(window.screen.width, window.screen.height) < 480));

/** For the `phone:` classes and the sheets in `index.css`. */
const mark = () => document.documentElement.toggleAttribute('data-phone', isPhone());
if (browser) {
  mark();
  window.addEventListener('resize', mark);
}

export const usePhone = () => useSyncExternalStore(
  (changed) => {
    window.addEventListener('resize', changed);
    return () => window.removeEventListener('resize', changed);
  },
  isPhone,
  () => false,
);
