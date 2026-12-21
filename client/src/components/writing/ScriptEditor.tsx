import { ScreenplayTools } from './ScreenplayTools';
import { ScreenplayAssistant } from './ScreenplayAssistant';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus, Trash2 } from 'lucide-react';
import type {
  DialogueChannel,
  ScreenplayScene,
  ScriptBeat,
} from '../../../../server/src/domain/screenplay';
import type { FilmProject, ProjectAsset, VersionNode } from '../../types';
import { apiFetch, apiJson, decisionRequired, projectRevision } from '../../services/api';
import { toast } from '../../services/toastService';
import { useHudDraft } from '../canvas/graph/HudDraftContext';
import {
  SceneRemovalDialog,
  type SceneRemovalCandidate,
  type SceneRemovalDecision,
} from '../canvas/hud/SceneRemovalDialog';
import { useSyncedDraft } from './useSyncedDraft';
import {
  clearScriptDraft,
  resolveScriptDraftRecovery,
  saveScriptDraft,
  type DraftRecoveryResolution,
} from './scriptDraftStorage';
import {
  canAutoCreateFirstSceneLocation,
  collectUnresolvedAssets,
  findAssetByName,
  parseSluglineParts,
  reconcileConcurrentDraft,
  restoreRemovedScenes,
  validateScriptDraft,
} from './scriptDraftValidation';
import { createEmptyScreenplayScene, createScreenplayElement, makeWritingId } from './writingUtils';
import { StageActionsMenu } from './StageActionsMenu';

interface ScriptEditorProps {
  story?: VersionNode;
  project: FilmProject;
  scriptNode?: VersionNode;
  onUpdateProject: (updated: FilmProject) => void;
  onEnsureScriptNode: () => Promise<VersionNode | undefined>;
  selectedSceneIndex: number;
  onSelectSceneIndex: (index: number) => void;
  onRegisterElementTypeHandler?: (
    handler: ((elementId: string, kind: ScriptBeat['kind']) => void) | null,
  ) => void;
}

const ELEMENT_TYPES: Array<{ value: ScriptBeat['kind']; label: string }> = [
  { value: 'action', label: 'Action' },
  { value: 'dialogue', label: 'Dialogue' },
  { value: 'silence', label: 'Silence' },
  { value: 'cue', label: 'Cue' },
];

export const ScriptEditor: React.FC<ScriptEditorProps> = ({
  project,
  scriptNode,
  onUpdateProject,
  onEnsureScriptNode,
  story,
  selectedSceneIndex,
  onSelectSceneIndex,
  onRegisterElementTypeHandler,
}) => {
  const initialScenes = useMemo<ScreenplayScene[]>(
    () => (Array.isArray(scriptNode?.artifacts?.scenes) ? scriptNode.artifacts.scenes : []),
    [scriptNode?.artifacts?.scenes],
  );

  const [
    scenes,
    setScenes,
    {
      draftRef: scenesRef,
      draftSignature: scenesSignature,
      savedSignature,
      isDirty,
      acceptSavedValue,
    },
  ] = useSyncedDraft(scriptNode?.id, initialScenes, project.id);
  const projectRef = useRef(project);
  projectRef.current = project;
  const scriptNodeRef = useRef(scriptNode);
  scriptNodeRef.current = scriptNode;

  const [focusedElementId, setFocusedElementId] = useState<string | null>(null);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [recoveryState, setRecoveryState] = useState<DraftRecoveryResolution>({
    status: 'none',
    draft: null,
  });
  const [serverChangedDuringEdit, setServerChangedDuringEdit] = useState(false);
  const [confirmedAssetKeys, setConfirmedAssetKeys] = useState<Set<string>>(() => new Set());
  const [removalCandidates, setRemovalCandidates] = useState<SceneRemovalCandidate[] | null>(null);
  const [savingRemoval, setSavingRemoval] = useState(false);
  const decisionRevision = useRef<number | undefined>(undefined);
  const preRemovalScenesRef = useRef<ScreenplayScene[]>(initialScenes);
  const saving = useRef(false);
  const lastOwnSaveSignatureRef = useRef<string | null>(null);
  const prevScopeRef = useRef<{ projectId: string; scriptId?: string; savedSignature: string }>({
    projectId: '',
    scriptId: undefined,
    savedSignature: '',
  });
  const elementRefs = useRef<Record<string, HTMLTextAreaElement | HTMLInputElement | null>>({});

  const safeIdx = Math.min(Math.max(0, selectedSceneIndex), Math.max(0, scenes.length - 1));
  const activeScene = scenes[safeIdx];

  const initialKey = 'new-' + (story?.id ?? project.id);
  const storageId = scriptNode?.id ?? initialKey;
  const [storageFailed, setStorageFailed] = useState(false);
  const [loadedId, setLoadedId] = useState('');
  const validation = useMemo(() => validateScriptDraft(scenes), [scenes]);
  const unresolvedAssets = useMemo(
    () => collectUnresolvedAssets(scenes, project.assets),
    [scenes, project.assets],
  );
  const unconfirmedAssets = useMemo(
    () => unresolvedAssets.filter((asset) => !confirmedAssetKeys.has(asset.key)),
    [unresolvedAssets, confirmedAssetKeys],
  );
  const firstSceneAuto = useMemo(
    () =>
      canAutoCreateFirstSceneLocation({
        initialScenes,
        scenes,
        unresolvedAssets,
      }),
    [initialScenes, scenes, unresolvedAssets],
  );
  const needsAssetConfirmation = unconfirmedAssets.length > 0 && !firstSceneAuto;
  const canPersistToServer =
    loadedId === storageId &&
    validation.valid &&
    !needsAssetConfirmation &&
    !removalCandidates &&
    !serverChangedDuringEdit &&
    recoveryState.status !== 'stale_conflict';

  useEffect(() => {
    setLoadedId(storageId);
    const prev = prevScopeRef.current;
    const projectChanged = prev.projectId !== project.id;
    const isFirstNodeAssignment =
      !projectChanged && prev.scriptId === undefined && scriptNode?.id !== undefined;
    const switchedScript =
      projectChanged || (prev.scriptId !== scriptNode?.id && !isFirstNodeAssignment);

    if (switchedScript) {
      prevScopeRef.current = { projectId: project.id, scriptId: scriptNode?.id, savedSignature };
      lastOwnSaveSignatureRef.current = null;
      setServerChangedDuringEdit(false);
      setConfirmedAssetKeys(new Set());
      setRemovalCandidates(null);
      decisionRevision.current = undefined;

      preRemovalScenesRef.current = initialScenes;
      const resolution = resolveScriptDraftRecovery(project.id, storageId, savedSignature);
      setRecoveryState(resolution);
      if (resolution.status === 'recovered' && resolution.draft) {
        setScenes(resolution.draft.scenes);
      }
      return;
    }

    if (prev.savedSignature !== savedSignature) {
      const isOwnSave = lastOwnSaveSignatureRef.current === savedSignature;
      lastOwnSaveSignatureRef.current = null;
      prevScopeRef.current = { projectId: project.id, scriptId: scriptNode?.id, savedSignature };
      if (!saving.current && !isOwnSave && JSON.stringify(scenesRef.current) !== savedSignature) {
        setServerChangedDuringEdit(true);
      }
    } else if (isFirstNodeAssignment) {
      prevScopeRef.current = { projectId: project.id, scriptId: scriptNode?.id, savedSignature };
    }
  }, [project.id, scriptNode?.id, savedSignature, setScenes, scenesRef, storageId, initialScenes]);

  useEffect(() => {
    if (
      loadedId !== storageId ||
      recoveryState.status === 'stale_conflict' ||
      serverChangedDuringEdit ||
      scenes !== scenesRef.current
    )
      return;
    if (scenesSignature !== savedSignature) {
      setStorageFailed(
        !saveScriptDraft({
          projectId: project.id,
          scriptId: storageId,
          scenes,
          baseSavedSignature: savedSignature,
          baseRevision: project.revision,
          updatedAt: new Date().toISOString(),
        }),
      );
    } else {
      setStorageFailed(false);
      clearScriptDraft(project.id, storageId);
      setServerChangedDuringEdit(false);
      setRecoveryState((prev) =>
        prev.status === 'recovered' ? { status: 'none', draft: null } : prev,
      );
    }
  }, [
    project.id,
    project.revision,
    scriptNode?.id,
    scenes,
    scenesSignature,
    savedSignature,
    recoveryState.status,
    loadedId,
    storageId,
    serverChangedDuringEdit,
    scenesRef,
  ]);

  const resolveOrCreateAsset = async (
    currentProject: FilmProject,
    name: string,
    category: 'environment' | 'character',
  ): Promise<{ asset: ProjectAsset; project: FilmProject }> => {
    const clean = name.trim();
    const existing = findAssetByName(currentProject.assets, clean, category);
    if (existing) return { asset: existing, project: currentProject };

    const created = await apiJson<{ asset: ProjectAsset; project: FilmProject }>(
      `/api/projects/${currentProject.id}/assets`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: clean,
          category,
          revision: projectRevision(currentProject.id),
        }),
      },
    );
    return { asset: created.asset, project: created.project };
  };

  const saveScript = async (
    removedScenes?: Record<string, SceneRemovalDecision>,
  ): Promise<boolean> => {
    const snapshot = scenesRef.current;
    if (!validateScriptDraft(snapshot).valid) {
      return false;
    }
    const pendingAssets = collectUnresolvedAssets(snapshot, projectRef.current.assets);
    const activeConfirmed = confirmedAssetKeys;
    const allowFirstSceneAuto = canAutoCreateFirstSceneLocation({
      initialScenes,
      scenes: snapshot,
      unresolvedAssets: pendingAssets,
    });
    if (!allowFirstSceneAuto && pendingAssets.some((asset) => !activeConfirmed.has(asset.key))) {
      return false;
    }

    const savingSignature = JSON.stringify(snapshot);
    if (saving.current) return false;
    saving.current = true;
    const wasInitialCreation = !scriptNodeRef.current;
    try {
      let currentProject = projectRef.current;
      let targetNode = scriptNodeRef.current;
      if (!targetNode) {
        targetNode = await onEnsureScriptNode();
        if (!targetNode) return false;
        currentProject = projectRef.current;
      }

      const resolvedScenes: ScreenplayScene[] = [];
      for (let i = 0; i < snapshot.length; i += 1) {
        const scene = snapshot[i];
        const parts = parseSluglineParts(scene.slugline);
        let locationId = scene.locationId;
        if (!locationId || !currentProject.assets?.[locationId]) {
          const locRes = await resolveOrCreateAsset(
            currentProject,
            parts.locationName,
            'environment',
          );
          locationId = locRes.asset.id;
          currentProject = locRes.project;
        }

        const cleanedElements: ScriptBeat[] = [];
        for (const el of scene.elements ?? []) {
          if (el.kind === 'action') {
            cleanedElements.push({
              id: el.id || makeWritingId('el'),
              kind: 'action',
              description: el.description.trim(),
            });
          } else if (el.kind === 'dialogue') {
            const speakerName = el.speaker.trim();
            let speakerId = el.speakerId;
            let canonicalSpeaker = speakerName.toUpperCase();
            if (!speakerId || !currentProject.assets?.[speakerId]) {
              const charRes = await resolveOrCreateAsset(currentProject, speakerName, 'character');
              speakerId = charRes.asset.id;
              canonicalSpeaker = charRes.asset.name.trim().toUpperCase();
              currentProject = charRes.project;
            }
            cleanedElements.push({
              id: el.id || makeWritingId('el'),
              kind: 'dialogue',
              speakerId,
              speaker: canonicalSpeaker,
              line: el.line.trim(),
              ...(el.delivery?.trim() ? { delivery: el.delivery.trim() } : {}),
              channel: (el.channel || 'on_screen') as DialogueChannel,
              ...(el.voice ? { voice: el.voice } : {}),
            });
          } else if (el.kind === 'silence') {
            cleanedElements.push({
              id: el.id || makeWritingId('el'),
              kind: 'silence',
              beatNote: el.beatNote.trim(),
            });
          } else if (el.kind === 'cue') {
            cleanedElements.push({
              id: el.id || makeWritingId('el'),
              kind: 'cue',
              cueType: el.cueType || 'sound',
              description: el.description.trim(),
            });
          }
        }

        resolvedScenes.push({
          id: scene.id || makeWritingId('sc'),
          setting: parts.setting,
          locationId,
          timeOfDay: parts.timeOfDay,
          slugline:
            scene.slugline.trim() ||
            `${parts.setting}. ${parts.locationName.toUpperCase()}${parts.timeOfDay ? ` - ${parts.timeOfDay}` : ''}`,
          objective: scene.objective.trim(),
          elements: cleanedElements,
        });
      }

      const res = await apiFetch(`/api/projects/${currentProject.id}/nodes/${targetNode.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(removedScenes && decisionRevision.current !== undefined
            ? { 'x-project-revision': String(decisionRevision.current) }
            : {}),
        },
        body: JSON.stringify({
          artifacts: {
            ...(targetNode.artifacts ?? {}),
            scenes: resolvedScenes,
          },
          ...(removedScenes ? { removedScenes } : {}),
        }),
        errorToast: false,
      });
      const data = await res.json();
      if (res.ok && data.success && data.project) {
        const savedNode = data.project.nodes?.[targetNode.id];
        const normalized = Array.isArray(savedNode?.artifacts?.scenes)
          ? savedNode.artifacts.scenes
          : resolvedScenes;
        const nextSavedSig = JSON.stringify(normalized);
        lastOwnSaveSignatureRef.current = nextSavedSig;

        const hadConcurrentEdits = JSON.stringify(scenesRef.current) !== savingSignature;
        acceptSavedValue(targetNode.id, normalized, savingSignature);
        if (wasInitialCreation) clearScriptDraft(currentProject.id, initialKey);
        if (hadConcurrentEdits) {
          const reconciled = reconcileConcurrentDraft(scenesRef.current, normalized);
          scenesRef.current = reconciled;
          setScenes(reconciled);
          saveScriptDraft({
            projectId: currentProject.id,
            scriptId: targetNode.id,
            scenes: reconciled,
            baseSavedSignature: nextSavedSig,
            baseRevision: data.project.revision,
            updatedAt: new Date().toISOString(),
          });
        } else {
          clearScriptDraft(currentProject.id, targetNode.id);

          setRecoveryState({ status: 'none', draft: null });
          setServerChangedDuringEdit(false);
          setConfirmedAssetKeys(new Set());
        }
        decisionRevision.current = undefined;
        onUpdateProject(data.project);
        return true;
      }
      toast.error(data.error || 'Could not save script');
      return false;
    } catch (err) {
      const needsDecision = decisionRequired<SceneRemovalCandidate>(err);
      if (needsDecision) {
        decisionRevision.current =
          projectRevision(projectRef.current.id) || projectRef.current.revision || 0;
        setRemovalCandidates(needsDecision);
        return false;
      }
      toast.error(err instanceof Error ? err.message : 'Failed to save script');
      return false;
    } finally {
      saving.current = false;
    }
  };

  useHudDraft(isDirty && canPersistToServer, () => saveScript(), {
    signature: scenesSignature,
    valid: canPersistToServer,
  });

  const handleConfirmRemoval = async (removedScenes: Record<string, SceneRemovalDecision>) => {
    setSavingRemoval(true);
    try {
      if (await saveScript(removedScenes)) {
        setRemovalCandidates(null);
      }
    } finally {
      setSavingRemoval(false);
    }
  };

  const handleCancelRemoval = () => {
    if (removalCandidates) {
      const restored = restoreRemovedScenes(
        scenesRef.current,
        preRemovalScenesRef.current,
        removalCandidates,
      );
      setScenes(restored);
    }
    decisionRevision.current = undefined;
    setRemovalCandidates(null);
  };

  const handleDiscardLocalDraft = () => {
    clearScriptDraft(project.id, storageId);
    setScenes(initialScenes);
    setRecoveryState({ status: 'none', draft: null });
    setServerChangedDuringEdit(false);
    setConfirmedAssetKeys(new Set());
  };

  const handleConfirmAssetsAndSave = () => {
    if (!validation.valid) {
      toast.warning(validation.reason || 'Complete all scenes and beats before saving.');
      return;
    }
    const nextKeys = new Set(confirmedAssetKeys);
    for (const asset of unresolvedAssets) {
      nextKeys.add(asset.key);
    }
    setConfirmedAssetKeys(nextKeys);
  };

  const updateScene = (index: number, updater: (scene: ScreenplayScene) => ScreenplayScene) => {
    setScenes((prev) => prev.map((sc, idx) => (idx === index ? updater(sc) : sc)));
  };

  const goToScene = (index: number) => {
    onSelectSceneIndex(index);
    requestAnimationFrame(() =>
      document
        .querySelector('[data-scene-index="' + index + '"]')
        ?.scrollIntoView({ block: 'start' }),
    );
  };

  const addScene = () => {
    const newScene = createEmptyScreenplayScene(scenes.length);
    setScenes((prev) => [...prev, newScene]);
    goToScene(scenes.length);
    setFocusedElementId(newScene.elements[0]?.id ?? null);
  };

  const insertElementAfter = (afterIndex: number, kind: ScriptBeat['kind']) => {
    if (!activeScene) return;
    const nextEl = createScreenplayElement(kind);
    updateScene(safeIdx, (sc) => {
      const next = [...sc.elements];
      next.splice(afterIndex + 1, 0, nextEl);
      return { ...sc, elements: next };
    });
    setFocusedElementId(nextEl.id);
    requestAnimationFrame(() => {
      elementRefs.current[nextEl.id]?.focus();
    });
  };

  const changeElementTypeRef = useRef<(elementId: string, newKind: ScriptBeat['kind']) => void>(
    () => {},
  );

  const changeElementType = (elementId: string, newKind: ScriptBeat['kind']) => {
    if (!activeScene) return;
    updateScene(safeIdx, (sc) => ({
      ...sc,
      elements: sc.elements.map((el) => {
        if (el.id !== elementId || el.kind === newKind) return el;
        const text =
          el.kind === 'action'
            ? el.description
            : el.kind === 'dialogue'
              ? el.line
              : el.kind === 'silence'
                ? el.beatNote
                : el.description;
        if (newKind === 'action') return { id: el.id, kind: 'action', description: text };
        if (newKind === 'dialogue') {
          return {
            id: el.id,
            kind: 'dialogue',
            speakerId: '',
            speaker: '',
            line: text,
            channel: 'on_screen',
          };
        }
        if (newKind === 'silence') return { id: el.id, kind: 'silence', beatNote: text };
        return { id: el.id, kind: 'cue', cueType: 'sound', description: text };
      }),
    }));
  };

  changeElementTypeRef.current = changeElementType;

  useEffect(() => {
    if (!onRegisterElementTypeHandler) return;
    onRegisterElementTypeHandler((elementId, kind) => {
      changeElementTypeRef.current(elementId, kind);
    });
    return () => onRegisterElementTypeHandler(null);
  }, [onRegisterElementTypeHandler]);

  const [quiet, setQuiet] = useState(false);
  const names = Array.from(
    new Set([
      ...Object.values(project.assets ?? {})
        .filter((a) => a.category === 'character')
        .map((a) => a.name.toUpperCase()),
      ...scenes.flatMap((s) =>
        s.elements.flatMap((b) =>
          b.kind === 'dialogue' && b.id !== focusedElementId && b.speaker
            ? [b.speaker.toUpperCase()]
            : [],
        ),
      ),
    ]),
  );
  const format = (kind: ScriptBeat['kind']) => {
    if (!activeScene) return;
    if (!focusedElement) {
      insertElementAfter(activeScene.elements.length - 1, kind);
      return;
    }
    changeElementType(focusedElement.id, kind);
    requestAnimationFrame(() => {
      const field = elementRefs.current[focusedElement.id];
      if (kind === 'dialogue') field?.parentElement?.querySelector('input')?.focus();
      else field?.focus();
    });
  };
  const focusedElement = activeScene?.elements.find((e) => e.id === focusedElementId);
  const currentElementKind: ScriptBeat['kind'] = focusedElement?.kind ?? 'action';

  const handleElementKeyDown = (
    e: React.KeyboardEvent<HTMLTextAreaElement | HTMLInputElement>,
    idx: number,
    el: ScriptBeat,
  ) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault();
      const position = ELEMENT_TYPES.findIndex((t) => t.value === el.kind);
      format(
        ELEMENT_TYPES[
          (position + (e.shiftKey ? -1 : 1) + ELEMENT_TYPES.length) % ELEMENT_TYPES.length
        ].value,
      );
      return;
    }
    if (e.key === 'Escape') {
      e.currentTarget.blur();
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      insertElementAfter(idx, 'action');
    } else if (e.key === 'Backspace' && activeScene && activeScene.elements.length > 1) {
      const isEmpty =
        el.kind === 'action'
          ? !el.description
          : el.kind === 'dialogue'
            ? !el.line && !el.speaker
            : el.kind === 'silence'
              ? !el.beatNote
              : !el.description;
      if (isEmpty) {
        e.preventDefault();
        const prevEl = activeScene.elements[Math.max(0, idx - 1)];
        updateScene(safeIdx, (sc) => ({
          ...sc,
          elements: sc.elements.filter((item) => item.id !== el.id),
        }));
        if (prevEl && prevEl.id !== el.id) {
          setFocusedElementId(prevEl.id);
          requestAnimationFrame(() => elementRefs.current[prevEl.id]?.focus());
        }
      }
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-transparent text-text-primary">
      {/* Warm Ivory Screenplay Page */}
      <div
        className={
          quiet
            ? 'fixed inset-0 z-50 overflow-y-auto bg-surface px-3 pb-24'
            : 'px-3 pt-5 pb-12 sm:px-8'
        }
        onKeyDown={(e) => {
          if (e.key === 'Escape' && !actionsOpen && !document.querySelector('dialog[open]'))
            setQuiet(false);
        }}
      >
        <div
          data-writing-editor="script"
          className="group/doc relative mx-auto w-full max-w-[820px]"
        >
          {recoveryState.status === 'stale_conflict' && recoveryState.draft && (
            <div
              role="status"
              data-script-draft-status="stale-conflict"
              className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-950/50 px-3.5 py-2 text-xs text-amber-100"
            >
              <span>
                Recovered local draft found, but the project script changed on the server.
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (!recoveryState.draft) return;
                    setScenes(recoveryState.draft.scenes);
                    setRecoveryState({ status: 'recovered', draft: recoveryState.draft });
                  }}
                  className="rounded-md border border-amber-400/40 bg-amber-500/20 px-2.5 py-1 font-medium text-amber-50 transition hover:bg-amber-500/30"
                >
                  Restore local draft
                </button>
                <button
                  type="button"
                  onClick={handleDiscardLocalDraft}
                  className="rounded-md border border-white/15 px-2.5 py-1 font-medium text-text-muted transition hover:bg-white/10 hover:text-text-primary"
                >
                  Discard local draft
                </button>
              </div>
            </div>
          )}

          {serverChangedDuringEdit && (
            <div
              role="status"
              data-script-draft-status="server-changed"
              className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-950/50 px-3.5 py-2 text-xs text-amber-100"
            >
              <span>The project script changed on the server while you had local edits.</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setServerChangedDuringEdit(false);
                  }}
                  className="rounded-md border border-amber-400/40 bg-amber-500/20 px-2.5 py-1 font-medium text-amber-50 transition hover:bg-amber-500/30"
                >
                  Keep my draft &amp; save
                </button>
                <button
                  type="button"
                  onClick={handleDiscardLocalDraft}
                  className="rounded-md border border-white/15 px-2.5 py-1 font-medium text-text-muted transition hover:bg-white/10 hover:text-text-primary"
                >
                  Discard local changes
                </button>
              </div>
            </div>
          )}

          {recoveryState.status !== 'stale_conflict' &&
            !serverChangedDuringEdit &&
            (recoveryState.status === 'recovered' || (isDirty && !canPersistToServer)) && (
              <div
                role="status"
                data-script-draft-status={
                  recoveryState.status === 'recovered' ? 'local-recovery' : 'local-draft'
                }
                className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-subtle bg-card/90 px-3.5 py-2 text-xs text-text-primary"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-200">
                    {recoveryState.status === 'recovered'
                      ? 'Local recovery — not saved to project'
                      : 'Local draft — not saved to project'}
                  </span>
                  {needsAssetConfirmation ? (
                    <span className="text-text-muted">
                      Confirm new{' '}
                      {unconfirmedAssets
                        .map(
                          (a) =>
                            `${a.category === 'character' ? 'character' : 'location'} "${a.name}"`,
                        )
                        .join(', ')}
                    </span>
                  ) : (
                    !validation.valid &&
                    validation.reason && (
                      <span className="text-text-muted">{validation.reason}</span>
                    )
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {needsAssetConfirmation && validation.valid && (
                    <button
                      type="button"
                      onClick={() => void handleConfirmAssetsAndSave()}
                      className="rounded-md border border-emerald-500/40 bg-emerald-500/20 px-2.5 py-1 font-medium text-emerald-100 transition hover:bg-emerald-500/30"
                    >
                      Create &amp; save
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleDiscardLocalDraft}
                    className="rounded-md border border-subtle px-2.5 py-1 font-medium text-text-muted transition hover:bg-surface hover:text-text-primary"
                  >
                    Discard
                  </button>
                </div>
              </div>
            )}

          {storageFailed && isDirty && (
            <p role="alert">
              Local storage is unavailable. Keep this window open until the screenplay saves to the
              project.
            </p>
          )}
          <datalist id="screenplay-characters">
            {names.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
          <div className="sticky top-0 z-20 flex flex-wrap items-center gap-x-4 gap-y-2 [&>button]:rounded [&>button]:py-1 [&>button:hover]:underline rounded-t-lg border border-subtle bg-card px-3 py-2 text-xs shadow-sm [&_button:disabled]:opacity-40">
            {activeScene && (
              <>
                <ScreenplayTools
                  scenes={scenes}
                  index={safeIdx}
                  jump={goToScene}
                  move={(from, to) => {
                    if (from === to) return;
                    const reordered = [...scenes];
                    reordered.splice(to, 0, ...reordered.splice(from, 1));
                    setScenes(reordered);
                    onSelectSceneIndex(to);
                    setFocusedElementId(null);
                  }}
                />
                <button type="button" onClick={addScene}>
                  + Scene
                </button>
                <ScreenplayAssistant
                  key={activeScene.id}
                  project={project}
                  story={story}
                  scenes={scenes}
                  index={safeIdx}
                  focused={focusedElementId}
                  onApply={(next) => updateScene(safeIdx, () => next)}
                />
                <button type="button" onClick={() => setQuiet(!quiet)}>
                  {quiet ? 'Exit focus' : 'Focus script'}
                </button>
                <div
                  className="order-last flex w-full flex-wrap items-center gap-1 border-t border-subtle pt-2"
                  role="group"
                  aria-label="Line format"
                >
                  {ELEMENT_TYPES.map((t) => (
                    <button
                      type="button"
                      key={t.value}
                      aria-pressed={focusedElement?.kind === t.value}
                      onClick={() => format(t.value)}
                      className="rounded-md px-2 py-1 hover:bg-surface aria-pressed:bg-text-primary aria-pressed:text-surface"
                    >
                      {t.label}
                    </button>
                  ))}
                  <small className="ml-2 text-text-muted">
                    Tab cycles formats · Enter adds action
                  </small>
                </div>
              </>
            )}
            <div className="ml-auto">
              <StageActionsMenu
                label="Script actions"
                open={actionsOpen}
                onOpenChange={setActionsOpen}
              >
                <div className="space-y-3">
                  <div className="space-y-1">
                    <span className="block px-1 text-[11px] font-medium text-text-muted">
                      Scene navigation
                    </span>
                    <div className="flex items-center gap-1 rounded-xl border border-subtle bg-card p-1">
                      <button
                        type="button"
                        disabled={safeIdx <= 0}
                        onClick={() => goToScene(Math.max(0, safeIdx - 1))}
                        aria-label="Previous scene"
                        className="flex size-7 shrink-0 items-center justify-center rounded-lg text-text-muted transition hover:bg-surface hover:text-text-primary disabled:opacity-30 focus-visible:outline-2 focus-visible:outline-focus"
                      >
                        <ChevronLeft className="size-3.5" aria-hidden="true" />
                      </button>
                      <label htmlFor="write-script-scene-nav" className="sr-only">
                        Select scene
                      </label>
                      <select
                        id="write-script-scene-nav"
                        value={scenes.length > 0 ? String(safeIdx) : ''}
                        onChange={(e) => goToScene(Number(e.target.value))}
                        disabled={scenes.length === 0}
                        className="h-7 min-w-0 flex-1 bg-transparent px-1 text-xs text-text-primary focus:outline-none"
                      >
                        {scenes.length === 0 ? (
                          <option value="" className="bg-surface">
                            No scenes
                          </option>
                        ) : (
                          scenes.map((sc, i) => (
                            <option
                              key={sc.id}
                              value={String(i)}
                              className="bg-surface text-text-primary"
                            >
                              {i + 1}. {sc.slugline || `Scene ${i + 1}`}
                            </option>
                          ))
                        )}
                      </select>
                      <button
                        type="button"
                        disabled={safeIdx >= scenes.length - 1}
                        onClick={() => goToScene(Math.min(scenes.length - 1, safeIdx + 1))}
                        aria-label="Next scene"
                        className="flex size-7 shrink-0 items-center justify-center rounded-lg text-text-muted transition hover:bg-surface hover:text-text-primary disabled:opacity-30 focus-visible:outline-2 focus-visible:outline-focus"
                      >
                        <ChevronRight className="size-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="write-script-element-type"
                      className="block px-1 text-[11px] font-medium text-text-muted"
                    >
                      Element type
                    </label>
                    <select
                      id="write-script-element-type"
                      aria-label="Screenplay element type"
                      value={currentElementKind}
                      disabled={!activeScene}
                      onChange={(e) => {
                        const kind = e.target.value as ScriptBeat['kind'];
                        if (focusedElement) {
                          changeElementType(focusedElement.id, kind);
                        } else if (activeScene) {
                          insertElementAfter(activeScene.elements.length - 1, kind);
                        }
                      }}
                      className="h-8 w-full rounded-xl border border-subtle bg-card px-2.5 text-xs text-text-primary transition hover:bg-surface focus:outline-none focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-40"
                    >
                      {ELEMENT_TYPES.map((t) => (
                        <option
                          key={t.value}
                          value={t.value}
                          className="bg-surface text-text-primary"
                        >
                          {t.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        addScene();
                        setActionsOpen(false);
                      }}
                      className="inline-flex h-8 items-center justify-center gap-1 rounded-xl border border-subtle bg-card px-2.5 text-xs font-medium text-text-primary transition hover:bg-surface focus-visible:outline-2 focus-visible:outline-focus"
                    >
                      <Plus className="size-3.5" aria-hidden="true" />
                      <span>Scene</span>
                    </button>

                    <button
                      type="button"
                      disabled={!activeScene}
                      onClick={() => {
                        if (!activeScene) return;
                        insertElementAfter(activeScene.elements.length - 1, currentElementKind);
                        setActionsOpen(false);
                      }}
                      className="inline-flex h-8 items-center justify-center gap-1 rounded-xl border border-subtle bg-card px-2.5 text-xs font-medium text-text-primary transition hover:bg-surface disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-focus"
                    >
                      <Plus className="size-3.5" aria-hidden="true" />
                      <span>Element</span>
                    </button>
                  </div>

                  <div className="px-1 text-[11px] text-text-muted/75">Enter: next element</div>
                </div>
              </StageActionsMenu>
            </div>
          </div>

          {!activeScene ? (
            <div
              data-art-exclusion
              className="mx-auto flex max-w-[820px] flex-col items-center justify-center rounded-sm bg-[#F7F3E9] px-12 py-24 text-center text-[#111111] shadow-2xl"
            >
              <p
                style={{ fontFamily: '"Courier Prime", "Courier New", Courier, monospace' }}
                className="mb-5 text-[17px] text-[#333333]"
              >
                Where does the first scene take place?
              </p>
              <button
                type="button"
                onClick={addScene}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#111111] px-5 py-2.5 text-xs font-semibold text-[#F7F3E9] transition hover:bg-[#262626] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#111111]"
              >
                <Plus className="size-3.5" />
                <span>Add first scene</span>
              </button>
            </div>
          ) : (
            scenes.map((activeScene, sceneIndex) => (
              <div
                key={activeScene.id}
                data-scene-index={sceneIndex}
                onFocusCapture={() => onSelectSceneIndex(sceneIndex)}
                onPointerDownCapture={() => onSelectSceneIndex(sceneIndex)}
                data-art-exclusion
                style={{ fontFamily: '"Courier Prime", "Courier New", Courier, monospace' }}
                className="mx-auto scroll-mt-40 w-full max-w-[820px] bg-[#F7F3E9] px-5 pb-5 pt-7 text-[#111111] last:pb-24 sm:px-14"
              >
                {/* Screenplay Page Number */}
                <div className="mb-5 flex justify-end pr-10">
                  <span
                    aria-label={`Scene number ${sceneIndex + 1}`}
                    className="text-xs font-medium tabular-nums text-[#525252]"
                  >
                    SCENE {sceneIndex + 1}
                  </span>
                </div>

                {/* Scene Heading (Slugline) */}
                <div className="mb-7 border-b border-[#111111]/15 pb-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor={`slugline-${activeScene.id}`} className="sr-only">
                      Scene heading
                    </label>
                    <input
                      id={`slugline-${activeScene.id}`}
                      type="text"
                      value={activeScene.slugline}
                      onChange={(e) =>
                        updateScene(sceneIndex, (sc) => ({
                          ...sc,
                          slugline: e.target.value.toUpperCase(),
                          locationId: '',
                        }))
                      }
                      placeholder="INT. LOCATION - DAY"
                      className="w-full bg-transparent text-[17px] font-bold uppercase tracking-wide text-[#111111] placeholder:text-[#737373] focus:outline-none focus-visible:ring-1 focus-visible:ring-[#111111]/40"
                    />
                    {scenes.length > 1 && (
                      <button
                        type="button"
                        aria-label="Delete scene"
                        onClick={() => {
                          preRemovalScenesRef.current = scenesRef.current;
                          setScenes((prev) => prev.filter((_, i) => i !== sceneIndex));
                          goToScene(Math.max(0, sceneIndex - 1));
                        }}
                        className="rounded p-1 text-[#525252] hover:bg-black/10 hover:text-[#111111] focus-visible:outline-2 focus-visible:outline-[#111111]"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    )}
                  </div>
                  <label htmlFor={`objective-${activeScene.id}`} className="sr-only">
                    Scene objective
                  </label>
                  <input
                    id={`objective-${activeScene.id}`}
                    type="text"
                    value={activeScene.objective}
                    onChange={(e) =>
                      updateScene(sceneIndex, (sc) => ({ ...sc, objective: e.target.value }))
                    }
                    placeholder="Scene objective (optional note)…"
                    className="mt-1.5 w-full bg-transparent text-xs italic text-[#525252] placeholder:text-transparent focus:placeholder:text-[#737373] focus:outline-none"
                  />
                </div>

                {/* Screenplay Elements with Industry Indents (17px Courier) */}
                <div className="space-y-5 text-[17px] leading-[1.55]">
                  {activeScene.elements.map((el, idx) => {
                    if (el.kind === 'action') {
                      return (
                        <div key={el.id} className="w-full">
                          <textarea
                            ref={(node) => {
                              elementRefs.current[el.id] = node;
                            }}
                            rows={1}
                            style={{ fieldSizing: 'content' } as React.CSSProperties}
                            value={el.description}
                            aria-label={`Action line ${idx + 1}`}
                            data-script-element-id={el.id}
                            data-script-element-kind={el.kind}
                            onFocus={() => setFocusedElementId(el.id)}
                            onKeyDown={(e) => handleElementKeyDown(e, idx, el)}
                            onChange={(e) =>
                              updateScene(sceneIndex, (sc) => ({
                                ...sc,
                                elements: sc.elements.map((item) =>
                                  item.id === el.id
                                    ? { ...item, description: e.target.value }
                                    : item,
                                ),
                              }))
                            }
                            placeholder="Action description…"
                            className="w-full resize-none bg-transparent text-[#111111] placeholder:text-[#666666] focus:outline-none focus-visible:bg-black/[0.03] rounded px-1"
                          />
                        </div>
                      );
                    }

                    if (el.kind === 'dialogue') {
                      return (
                        <div key={el.id} className="space-y-1">
                          {/* Character Name: Industry Indent (~35%) */}
                          <input
                            type="text"
                            list="screenplay-characters"
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                                e.preventDefault();
                                elementRefs.current[el.id]?.focus();
                              }
                            }}
                            value={el.speaker}
                            aria-label={`Character name ${idx + 1}`}
                            data-script-element-id={el.id}
                            data-script-element-kind={el.kind}
                            onFocus={() => setFocusedElementId(el.id)}
                            onChange={(e) =>
                              updateScene(sceneIndex, (sc) => ({
                                ...sc,
                                elements: sc.elements.map((item) =>
                                  item.id === el.id
                                    ? {
                                        ...item,
                                        speaker: e.target.value.toUpperCase(),
                                        speakerId: '',
                                      }
                                    : item,
                                ),
                              }))
                            }
                            placeholder="CHARACTER"
                            className="ml-[35%] w-[45%] bg-transparent text-[17px] font-bold uppercase text-[#111111] placeholder:text-[#8a8a8a] focus:outline-none focus-visible:bg-black/[0.03] rounded px-1"
                          />
                          {/* Parenthetical: Industry Indent (~26%) */}
                          <input
                            type="text"
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                elementRefs.current[el.id]?.focus();
                              }
                            }}
                            value={el.delivery ?? ''}
                            aria-label={`Parenthetical ${idx + 1}`}
                            data-script-element-id={el.id}
                            data-script-element-kind={el.kind}
                            onFocus={() => setFocusedElementId(el.id)}
                            onChange={(e) =>
                              updateScene(sceneIndex, (sc) => ({
                                ...sc,
                                elements: sc.elements.map((item) =>
                                  item.id === el.id ? { ...item, delivery: e.target.value } : item,
                                ),
                              }))
                            }
                            placeholder="(beat / delivery)"
                            className="ml-[26%] w-[48%] bg-transparent text-[15px] text-[#333333] placeholder:text-transparent focus:placeholder:text-[#737373] focus:outline-none focus-visible:bg-black/[0.03] rounded px-1"
                          />
                          {/* Dialogue Block: Industry Indent (~17% margins) */}
                          <textarea
                            ref={(node) => {
                              elementRefs.current[el.id] = node;
                            }}
                            rows={1}
                            style={{ fieldSizing: 'content' } as React.CSSProperties}
                            value={el.line}
                            aria-label={`Dialogue line ${idx + 1}`}
                            data-script-element-id={el.id}
                            data-script-element-kind={el.kind}
                            onFocus={() => setFocusedElementId(el.id)}
                            onKeyDown={(e) => handleElementKeyDown(e, idx, el)}
                            onChange={(e) =>
                              updateScene(sceneIndex, (sc) => ({
                                ...sc,
                                elements: sc.elements.map((item) =>
                                  item.id === el.id ? { ...item, line: e.target.value } : item,
                                ),
                              }))
                            }
                            placeholder="Dialogue…"
                            className="ml-[17%] w-[66%] resize-none bg-transparent text-[#111111] placeholder:text-[#8a8a8a] focus:outline-none focus-visible:bg-black/[0.03] rounded px-1"
                          />
                        </div>
                      );
                    }

                    if (el.kind === 'silence') {
                      return (
                        <div key={el.id} className="ml-[12%] w-[76%]">
                          <input
                            ref={(node) => {
                              elementRefs.current[el.id] = node;
                            }}
                            type="text"
                            value={el.beatNote}
                            aria-label={`Silence beat ${idx + 1}`}
                            data-script-element-id={el.id}
                            data-script-element-kind={el.kind}
                            onFocus={() => setFocusedElementId(el.id)}
                            onKeyDown={(e) => handleElementKeyDown(e, idx, el)}
                            onChange={(e) =>
                              updateScene(sceneIndex, (sc) => ({
                                ...sc,
                                elements: sc.elements.map((item) =>
                                  item.id === el.id ? { ...item, beatNote: e.target.value } : item,
                                ),
                              }))
                            }
                            placeholder="(Silence / pause…)"
                            className="w-full bg-transparent italic text-[#333333] placeholder:text-[#8a8a8a] focus:outline-none focus-visible:bg-black/[0.03] rounded px-1"
                          />
                        </div>
                      );
                    }

                    return (
                      <div key={el.id} className="ml-[45%] w-[55%] text-right">
                        <input
                          ref={(node) => {
                            elementRefs.current[el.id] = node;
                          }}
                          type="text"
                          value={el.description}
                          aria-label={`Cue ${idx + 1}`}
                          data-script-element-id={el.id}
                          data-script-element-kind={el.kind}
                          onFocus={() => setFocusedElementId(el.id)}
                          onKeyDown={(e) => handleElementKeyDown(e, idx, el)}
                          onChange={(e) =>
                            updateScene(sceneIndex, (sc) => ({
                              ...sc,
                              elements: sc.elements.map((item) =>
                                item.id === el.id ? { ...item, description: e.target.value } : item,
                              ),
                            }))
                          }
                          placeholder="SFX / CUE:"
                          className="w-full bg-transparent text-right text-[15px] font-semibold uppercase text-[#111111] placeholder:text-[#8a8a8a] focus:outline-none focus-visible:bg-black/[0.03] rounded px-1"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
      <SceneRemovalDialog
        candidates={removalCandidates}
        busy={savingRemoval}
        onCancel={handleCancelRemoval}
        onConfirm={(removedScenes) => void handleConfirmRemoval(removedScenes)}
      />
    </div>
  );
};
