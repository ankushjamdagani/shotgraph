import { useCallback, useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { projectRevision } from '../../services/api';
import { isUndone } from '../../services/undoneEdits';

export interface SyncedDraftMeta<T> {
  draftRef: MutableRefObject<T>;
  draftSignature: string;
  savedSignature: string;
  isDirty: boolean;
  acceptSavedValue: (
    savedNodeId: string | undefined,
    nextStored: T,
    savingSignature: string,
  ) => void;
}

/** Enough for the typing done while one save is on its way. */
const TYPED_KEPT = 200;

/**
 * Keeps a local editor draft synchronized with server-backed node state without
 * clobbering in-progress user edits during lazy first-node creation (`undefined -> id`)
 * or ignoring external updates (such as Writing Partner insertions) when the local
 * draft still matches the previous saved snapshot.
 */
export function useSyncedDraft<T>(
  nodeId: string | undefined,
  storedValue: T,
  projectId?: string,
): [T, Dispatch<SetStateAction<T>>, SyncedDraftMeta<T>] {
  const [draft, setDraft] = useState<T>(() => storedValue);
  const draftRef = useRef<T>(draft);
  draftRef.current = draft;

  const savedSignature = JSON.stringify(storedValue);
  const draftSignature = JSON.stringify(draft);
  const isDirty = draftSignature !== savedSignature;

  const prevProjectIdRef = useRef<string | undefined>(projectId);
  const prevNodeIdRef = useRef<string | undefined>(nodeId);
  const prevSavedSignatureRef = useRef<string>(savedSignature);

  /**
   * What was typed since the last settled save. The project can bring one of these back before that save
   * answers here; if the draft has moved on, even back to the old text, it is an echo and not news.
   */
  const typedRef = useRef<string[]>([]);
  useEffect(() => {
    if (isDirty) typedRef.current = [...typedRef.current, draftSignature].slice(-TYPED_KEPT);
  }, [isDirty, draftSignature]);

  useEffect(() => {
    const projectChanged = prevProjectIdRef.current !== projectId;
    const nodeChanged = prevNodeIdRef.current !== nodeId;
    const storedChanged =
      projectChanged || nodeChanged || savedSignature !== prevSavedSignatureRef.current;
    if (!storedChanged) return;

    const isFirstNodeAssignment =
      !projectChanged && prevNodeIdRef.current === undefined && nodeId !== undefined;
    const switchingActualNodes = projectChanged || (nodeChanged && !isFirstNodeAssignment);
    const localMatchesPrevSaved =
      JSON.stringify(draftRef.current) === prevSavedSignatureRef.current;

    prevProjectIdRef.current = projectId;
    prevNodeIdRef.current = nodeId;
    prevSavedSignatureRef.current = savedSignature;

    // An undo or redo may bring back exactly what was typed before, and then it is news.
    const echo = typedRef.current.includes(savedSignature) && !(projectId && isUndone(projectId, projectRevision(projectId)));
    if (switchingActualNodes || (localMatchesPrevSaved && !echo)) {
      typedRef.current = [];
      draftRef.current = storedValue;
      setDraft(storedValue);
    }
  }, [projectId, nodeId, savedSignature, storedValue]);

  const acceptSavedValue = useCallback(
    (savedNodeId: string | undefined, nextStored: T, savingSignature: string) => {
      const nextSignature = JSON.stringify(nextStored);
      prevNodeIdRef.current = savedNodeId;
      prevSavedSignatureRef.current = nextSignature;
      if (JSON.stringify(draftRef.current) === savingSignature) {
        typedRef.current = [];
        draftRef.current = nextStored;
        setDraft(nextStored);
      }
    },
    [],
  );

  return [
    draft,
    setDraft,
    {
      draftRef,
      draftSignature,
      savedSignature,
      isDirty,
      acceptSavedValue,
    },
  ];
}
