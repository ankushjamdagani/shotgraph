import { createContext, useContext, useEffect, useId, useRef } from 'react';
import { useProjectEditor } from '../../../services/projectEditing';

export interface HudDraft {
  dirty: () => boolean;
  save: () => Promise<boolean>;
  reviewOnClose?: boolean;
}
export interface HudDraftOptions {
  /** Changes whenever the draft changes, including edits made while already dirty. */
  signature?: string;
  valid?: boolean;
  reviewOnClose?: boolean;
  /** Saving writes only this change onto the newest project, so a newer project may arrive first. */
  rebases?: boolean;
}
export const HudDraftContext = createContext<((key: string, draft: HudDraft | undefined) => void) | undefined>(undefined);

export function useHudDraft(dirty: boolean, save: () => Promise<boolean>, options: HudDraftOptions = {}) {
  const register = useContext(HudDraftContext);
  const editor = useProjectEditor();
  const key = useId();
  const current = useRef({ dirty, save, valid: options.valid !== false, signature: options.signature });
  current.current = { dirty, save, valid: options.valid !== false, signature: options.signature };
  const savingSignature = useRef<string | undefined>(undefined);
  const activeSave = useRef<Promise<boolean> | undefined>(undefined);
  const commit = async (): Promise<boolean> => {
    if (activeSave.current) {
      const signature = savingSignature.current;
      const result = await activeSave.current;
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      if (result && current.current.dirty && current.current.signature !== signature) return commitRef.current();
      return result;
    }
    if (!current.current.dirty) return true;
    if (!current.current.valid) return false;
    savingSignature.current = current.current.signature;
    const pending = current.current.save();
    activeSave.current = pending;
    try { return await pending; }
    finally { activeSave.current = undefined; editor?.refresh(); }
  };
  const commitRef = useRef(commit);
  commitRef.current = commit;
  useEffect(() => {
    register?.(key, { dirty: () => current.current.dirty, save: () => commitRef.current(), reviewOnClose: options.reviewOnClose });
    editor?.register(key, {
      dirty: () => current.current.dirty,
      valid: () => current.current.valid,
      rebases: options.rebases,
      save: () => commitRef.current(),
      focus: () => document.querySelector<HTMLElement>('input:invalid, textarea:invalid, [aria-invalid="true"]')?.focus(),
    });
    return () => { register?.(key, undefined); editor?.register(key, undefined); };
  }, [key, register, editor, options.reviewOnClose, options.rebases]);
  useEffect(() => {
    editor?.refresh();
    // Drafts with a signature opt into automatic saving. Standalone stories retain explicit controls.
    if (!editor || !dirty || options.valid === false || options.signature === undefined
        || ['error', 'conflict'].includes(editor.getSnapshot().status)) return;
    const timer = setTimeout(() => { void commitRef.current().catch(() => {}); }, 750);
    return () => clearTimeout(timer);
  }, [dirty, options.signature, options.valid, editor]);
  return Boolean(register || editor);
}
