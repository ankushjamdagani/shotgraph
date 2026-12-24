import { useCallback, useState } from 'react';

/** Drawn by `[data-script-paper]` in index.css. */
export const SCRIPT_PAPERS = { Grain: 'grain', Laid: 'laid', Linen: 'linen', Wash: 'wash', Plain: 'plain' } as const;
export type ScriptPaper = (typeof SCRIPT_PAPERS)[keyof typeof SCRIPT_PAPERS];
export const SCRIPT_PAPER_KEY = 'shotgraph:script-paper';

/** The papers are on trial, so the choice exists only in development. A build uses the grain. */
export function useScriptPaper() {
  const [paper, setPaper] = useState<ScriptPaper>(() => {
    const saved = import.meta.env.DEV ? localStorage.getItem(SCRIPT_PAPER_KEY) : null;
    return Object.values(SCRIPT_PAPERS).find((name) => name === saved) ?? 'grain';
  });
  const change = useCallback((next: ScriptPaper) => {
    localStorage.setItem(SCRIPT_PAPER_KEY, next);
    setPaper(next);
  }, []);
  return [paper, change] as const;
}
