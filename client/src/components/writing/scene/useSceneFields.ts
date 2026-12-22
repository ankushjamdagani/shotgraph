import { useEffect, useMemo, useRef, useState } from 'react';
import type { SceneContinuity, SceneEnvironment } from '../../../../../server/src/domain/scene';
import { apiFetch } from '../../../services/api';
import { toast } from '../../../services/toastService';
import type { FilmProject, VersionNode } from '../../../types';
import { useHudDraft } from '../../canvas/graph/HudDraftContext';
import { useSyncedDraft } from '../useSyncedDraft';
import { readSceneDraft, type SceneDraft } from './sceneFields';

export function useSceneFields({
  projectId,
  node,
  onUpdateProject,
}: {
  projectId: string;
  node: VersionNode;
  onUpdateProject: (project: FilmProject) => void;
}) {
  // Always read the newest scene node on save because PATCH replaces artifacts as a whole.
  const nodeRef = useRef(node);
  nodeRef.current = node;

  const saved = useMemo(() => readSceneDraft(node), [node]);
  const [draft, setDraft, { draftRef, draftSignature, isDirty, acceptSavedValue }] = useSyncedDraft(
    node.id,
    saved,
    projectId,
  );

  const [durationText, setDurationText] = useState(String(saved.targetDurationSec));
  useEffect(() => {
    setDurationText(String(draft.targetDurationSec));
  }, [draft.targetDurationSec]);

  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const patchDraft = (patch: Partial<SceneDraft>) => {
    setSaveError(null);
    setDraft((prev) => ({ ...prev, ...patch }));
  };

  const patchContinuity = (patch: Partial<SceneContinuity>) => {
    setSaveError(null);
    setDraft((prev) => ({ ...prev, continuity: { ...prev.continuity, ...patch } }));
  };

  const save = async (): Promise<boolean> => {
    const currentNode = nodeRef.current;
    const snapshot = draftRef.current;
    const normalized: SceneDraft = {
      ...snapshot,
      weather: snapshot.weather.trim(),
      sceneNotes: snapshot.sceneNotes.trim(),
    };
    const savingSignature = JSON.stringify(snapshot);
    setIsSaving(true);
    setSaveError(null);
    try {
      const environment: SceneEnvironment = {
        weather: normalized.weather,
        practicals: normalized.practicals,
      };
      const res = await apiFetch(`/api/projects/${projectId}/nodes/${currentNode.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          plannedDurationSec: normalized.targetDurationSec,
          lookShift: normalized.lookShift,
          artifacts: {
            ...currentNode.artifacts,
            environment,
            continuity: normalized.continuity,
            sceneNotes: normalized.sceneNotes,
          },
        }),
      });
      const data = await res.json();
      if (res.ok && data.project) {
        const updatedNode = data.project.nodes?.[currentNode.id];
        acceptSavedValue(
          currentNode.id,
          updatedNode ? readSceneDraft(updatedNode) : normalized,
          savingSignature,
        );
        onUpdateProject(data.project);
        return true;
      }
      const message = data.error || 'Could not save scene.';
      setSaveError(message);
      toast.error(message);
      return false;
    } catch (err) {
      console.error('Failed to save scene:', err);
      const message = 'Could not save scene.';
      setSaveError(message);
      toast.error(message);
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  useHudDraft(isDirty, save, { signature: draftSignature });

  return {
    saved,
    draft,
    durationText,
    setDurationText,
    patchDraft,
    patchContinuity,
    isDirty,
    isSaving,
    saveError,
    save,
  };
}
