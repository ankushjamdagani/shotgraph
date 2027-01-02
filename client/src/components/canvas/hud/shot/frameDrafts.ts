import { useSyncExternalStore } from 'react';
import type { FrameChange, FrameRefinement } from '../../../../../../server/src/domain/storyboard';

export type Notes = Omit<FrameChange, 'frameId'>;
export const emptyNotes: Notes = { notes: [] };

export function draftStore<T>() {
  const values = new Map<string, T>();
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  };
  function write(key: string, value?: T) {
    if (value) values.set(key, value);
    else values.delete(key);
    listeners.forEach(listener => listener());
  }
  return {
    write,
    read: (key: string) => values.get(key),
    useValue(key: string) { return useSyncExternalStore(subscribe, () => values.get(key)); },
    received(key: string, sent: T) { if (values.get(key) === sent) write(key); },
  };
}

export const changes = draftStore<Notes>();
export const directions = draftStore<FrameRefinement>();
