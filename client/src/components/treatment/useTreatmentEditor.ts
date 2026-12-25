import { useEffect, useMemo, useRef, useState } from 'react';
import type { LookFields } from '../../../../server/src/domain/treatment';
import { apiJson } from '../../services/api';
import { toast } from '../../services/toastService.js';
import { isUndone } from '../../services/undoneEdits';
import type { FilmProject, VersionNode } from '../../types';
import { useHudDraft } from '../canvas/graph/HudDraftContext';

export function cleanTreatment(fields: LookFields): LookFields {
  return Object.fromEntries(
    Object.entries(fields)
      .map(([key, value]) => [
        key,
        typeof value === 'string'
          ? value.trim()
          : Array.isArray(value)
            ? value.map((item) => item.trim()).filter(Boolean)
            : value,
      ])
      .filter(
        ([, value]) =>
          value !== undefined && value !== '' && !(Array.isArray(value) && !value.length),
      )
      // Stable order: the server may return the same fields in another order.
      .sort(([a], [b]) => String(a).localeCompare(String(b))),
  );
}

export function shouldResetTreatmentDraft(
  prevNodeId: string,
  prevSerialized: string,
  nextNodeId: string,
  nextTreatment: LookFields | undefined,
): { reset: boolean; serialized: string } {
  const serialized = JSON.stringify(cleanTreatment(nextTreatment ?? {}));
  return {
    reset: prevNodeId !== nextNodeId || prevSerialized !== serialized,
    serialized,
  };
}

export function useTreatmentEditor({
  node,
  project,
  onUpdateProject,
  onBeforeSave,
}: {
  node: VersionNode;
  project: FilmProject;
  onUpdateProject: (project: FilmProject) => void;
  onBeforeSave?: () => Promise<boolean>;
}) {
  const initialTreatment = useMemo(() => cleanTreatment(node.treatment ?? {}), [node.treatment]);
  const [draft, setDraft] = useState<LookFields>(() => ({ ...(node.treatment ?? {}) }));
  const [saveFailed, setSaveFailed] = useState(false);

  const lastSentRef = useRef<string | undefined>(undefined);
  const prevNodeIdRef = useRef(node.id);
  const prevTreatmentSerializedRef = useRef(JSON.stringify(cleanTreatment(node.treatment ?? {})));

  useEffect(() => {
    const check = shouldResetTreatmentDraft(
      prevNodeIdRef.current,
      prevTreatmentSerializedRef.current,
      node.id,
      node.treatment,
    );
    const nodeChanged = prevNodeIdRef.current !== node.id;
    prevNodeIdRef.current = node.id;
    prevTreatmentSerializedRef.current = check.serialized;
    // The answer to our own save must not replace what was typed since.
    if (check.reset && (nodeChanged || check.serialized !== lastSentRef.current || isUndone(project.id, project.revision))) {
      setDraft({ ...(node.treatment ?? {}) });
    }
  }, [node.id, node.treatment]);

  const cleanedDraft = useMemo(() => cleanTreatment(draft), [draft]);
  const isDirty = useMemo(
    () => JSON.stringify(cleanedDraft) !== JSON.stringify(initialTreatment),
    [cleanedDraft, initialTreatment],
  );

  useEffect(() => {
    if (!isDirty) setSaveFailed(false);
  }, [isDirty]);

  const projectRef = useRef(project);
  projectRef.current = project;

  const sendDraft = async () => {
    lastSentRef.current = JSON.stringify(cleanedDraft);
    if (onBeforeSave && !(await onBeforeSave())) {
      setSaveFailed(true);
      return false;
    }
    try {
      const data = await apiJson<{ success: boolean; project?: FilmProject }>(
        `/api/projects/${projectRef.current.id}/nodes/${node.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ treatment: cleanedDraft }),
        },
      );
      if (data.project) {
        projectRef.current = data.project;
        setSaveFailed(false);
        onUpdateProject(data.project);
        return true;
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to save the look');
    }
    setSaveFailed(true);
    return false;
  };

  const pendingSave = useRef<Promise<boolean> | undefined>(undefined);
  const handleSave = () => {
    // Autosave and Generate may both ask to save the same draft; send it once.
    if (pendingSave.current && lastSentRef.current === JSON.stringify(cleanedDraft)) {
      return pendingSave.current;
    }
    const pending = sendDraft().finally(() => {
      if (pendingSave.current === pending) pendingSave.current = undefined;
    });
    pendingSave.current = pending;
    return pending;
  };

  // Latest draft state for work that waits for a save.
  const latest = useRef({ isDirty, handleSave, onBeforeSave });
  latest.current = { isDirty, handleSave, onBeforeSave };
  const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  const flushDraft = async (): Promise<boolean> => {
    await pendingSave.current;
    await nextFrame();
    if (latest.current.isDirty) {
      if (!(await latest.current.handleSave())) return false;
    } else if (latest.current.onBeforeSave) {
      if (!(await latest.current.onBeforeSave())) return false;
    }
    await nextFrame();
    return true;
  };

  useHudDraft(isDirty, handleSave, { signature: JSON.stringify(cleanedDraft) });

  const retry = () => handleSave();

  return {
    draft,
    setDraft,
    cleanedDraft,
    flushDraft,
    saveFailed,
    retry,
    projectRef,
  };
}
