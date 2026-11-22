import { createContext, useContext, useEffect, useId, useRef } from 'react';

export interface HudDraft {
  dirty: () => boolean;
  save: () => Promise<boolean>;
}

export const HudDraftContext = createContext<((key: string, draft: HudDraft | undefined) => void) | undefined>(undefined);

export function useHudDraft(dirty: boolean, save: () => Promise<boolean>) {
  const register = useContext(HudDraftContext);
  const key = useId();
  const current = useRef({ dirty, save });
  current.current = { dirty, save };
  useEffect(() => {
    if (!register) return;
    register(key, { dirty: () => current.current.dirty, save: () => current.current.save() });
    return () => register(key, undefined);
  }, [key, register]);
  return Boolean(register);
}
