import { useEffect, useState } from 'react';
import type { ProjectSaveSnapshot, ProjectSaveStatus } from './projectSaveState';

/** How long a save may take before the label mentions it. */
const LONG_MS = 2000;

/** What the save label shows. `actual` is the state as it is. */
export type ShownSaveState = ProjectSaveSnapshot & { actual: ProjectSaveStatus };

const underWay = ({ status }: ProjectSaveSnapshot) => status === 'saving' || status === 'dirty';

/** An ordinary save passes without a word. Only what takes long, waits for a button or went wrong is worth saying. */
export function calmSaveState(state: ProjectSaveSnapshot, long: boolean): ShownSaveState {
  const actual = state.status;
  if (!underWay(state)) return { ...state, actual };
  return { ...state, actual, status: !long ? 'saved' : actual === 'dirty' && state.byHand > 0 ? 'dirty' : 'saving' };
}

export function useCalmSaveState(state: ProjectSaveSnapshot): ShownSaveState {
  const busy = underWay(state);
  const [long, setLong] = useState(false);
  useEffect(() => {
    if (!busy) return;
    const timer = setTimeout(() => setLong(true), LONG_MS);
    return () => { clearTimeout(timer); setLong(false); };
  }, [busy]);
  return calmSaveState(state, long);
}
