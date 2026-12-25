import { useEffect, useRef, useState } from 'react';
import type { CastResult } from './castApi';

/** Saving trims a text, so spaces at its ends are no edit. */
export const isUnedited = (text: string, saved: string) => text.trim() === saved.trim();

/** Text that saves when you leave it or press Enter. What could not be saved stays, with the reason. */
export function useSavedText(saved: string, save: (text: string) => Promise<CastResult | 'later'>) {
  const [text, setText] = useState(saved);
  const [error, setError] = useState<string | null>(null);
  const base = useRef(saved);
  const now = useRef(text);
  const pending = useRef<Promise<boolean> | null>(null);

  const write = (next: string) => {
    now.current = next;
    setText(next);
  };
  // Changed elsewhere: shown unless something else is being typed here.
  useEffect(() => {
    if (isUnedited(now.current, base.current)) write(saved);
    base.current = saved;
  }, [saved]);

  const latest = useRef(save);
  latest.current = save;
  /** True once nothing is left to save. */
  const commit = async (): Promise<boolean> => {
    if (pending.current) await pending.current;
    const next = now.current.trim();
    if (next === base.current.trim()) {
      setError(null);
      return true;
    }
    const work = latest.current(next).then((result) => {
      if (result === 'later') return false;
      setError(result.ok ? null : result.message);
      if (result.ok) base.current = next;
      return result.ok;
    });
    pending.current = work;
    const ok = await work;
    if (pending.current === work) pending.current = null;
    return ok;
  };

  return {
    error,
    setError,
    commit,
    reset: () => { write(base.current); setError(null); },
    field: {
      value: text,
      'aria-invalid': error ? true : undefined,
      onChange: (event: { target: { value: string } }) => write(event.target.value),
      onBlur: () => void commit(),
    },
  };
}
