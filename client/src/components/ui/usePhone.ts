import { useSyncExternalStore } from 'react';

/** Below it the film page shows one view at a time. The same width as the `sm:` classes. */
const query = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(max-width: 639px)') : undefined;

export const usePhone = () => useSyncExternalStore(
  (changed) => {
    query?.addEventListener('change', changed);
    return () => query?.removeEventListener('change', changed);
  },
  () => query?.matches ?? false,
  () => false,
);
