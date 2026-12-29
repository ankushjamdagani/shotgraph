import { PAGE_COLUMN, RAIL_FROM } from './pageGrid';
import { CARD, CARD_ACTION, CARD_ACTIONS, CARD_NOTE, CARD_TITLE, SCREENPLAY_FONT } from './sceneCard';
import { Button } from '../ui/button';
import { cn } from '../ui/cn';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { ScreenplayAssistant } from './ScreenplayAssistant';
import type { ScriptDraftNoticeSummary } from '../project/WorkspaceHeader';
import React, { Suspense, lazy, useDeferredValue, useEffect, useMemo, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ToolPlay } from './FloatingTools';
import { sceneReadSteps } from './sceneRead';
import { CostNote, CueSoundControl, isSoundCue, LineVoiceControl, LineVoiceRow, OldCueSound } from './ScriptSoundControls';
import { withoutVoices, wordsOf } from './scriptVoices';
import { useScriptSound } from './useScriptSound';
import { useScriptPaper } from './useScriptPaper';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Plus,
  Trash2,
} from 'lucide-react';
import type {
  DialogueChannel,
  ScreenplayScene,
  ScriptBeat,
} from '../../../../server/src/domain/screenplay';
import type { FilmProject, ProjectAsset, VersionNode } from '../../types';
import { formatSlugline } from '../../../../server/src/domain/assetReferences';
import { likelyAsset, suggestNames } from '../../../../server/src/domain/nameSuggestions';
import { CamerasStay, withCameraMoves } from '../../services/cameraMoves';
import { ApiError, apiJson, decisionRequired, latestProject, projectRevision } from '../../services/api';
import { useProjectEditor } from '../../services/projectEditing';
import { rebasedWrite } from '../../services/rebasedWrite';
import { toast } from '../../services/toastService';
import { useHudDraft } from '../canvas/graph/HudDraftContext';
import {
  SceneRemovalDialog,
  type SceneRemovalCandidate,
  type SceneRemovalDecision,
} from '../canvas/hud/SceneRemovalDialog';
import { AssetFace } from '../cast/AssetFace'; import { FaceLink, MentionTextarea, SceneFaces, useCastLinks } from '../cast/castLinks'; import { ScenePlace } from '../cast/ScenePlace'; import { useHoverCards, type NamePlace } from '../cast/hoverCards'; import { nameGroups } from '../cast/nameChecks'; import { useSceneNames } from '../cast/useSceneNames'; import { useSyncedDraft } from './useSyncedDraft';
import {
  clearScriptDraft,
  resolveScriptDraftRecovery,
  saveScriptDraft,
  type DraftRecoveryResolution,
} from './scriptDraftStorage';
import {
  assetConfirmationKey,
  canAutoCreateFirstSceneLocation,
  collectScriptDraftIssues,
  collectUnresolvedAssets,
  findAssetByName,
  parseSluglineParts,
  withSavedPlaces,
  reconcileConcurrentDraft,
  restoreRemovedScenes,
  validateScriptDraft,
  type ScriptValidationIssue,
  type ScriptValidationResult,
} from './scriptDraftValidation';
import {
  createEmptyScreenplayScene,
  createScreenplayElement,
  makeWritingId,
} from './writingUtils';

/** `blocked`: a new name to confirm, a scene removal to decide, invalid text or a conflict. */
export type ScriptDraftState = 'saved' | 'saveable' | 'blocked';

/** What the rest of the page may ask of the draft. */
export interface ScriptTools {
  /** Sets a scene in another place; null leads to its heading. */
  setPlace: (sceneId: string, assetId: string | null) => void;
  /** The draft as it is written now. */
  scenes: () => readonly ScreenplayScene[];
  /** Goes to the first name to check and asks about it. */
  checkNames: () => void;
}

interface ScriptEditorProps {
  story?: VersionNode;
  project: FilmProject;
  scriptNode?: VersionNode;
  onUpdateProject: (updated: FilmProject) => void;
  onEnsureScriptNode: () => Promise<VersionNode | undefined>;
  /** Where the scenes' cards go, beside the page. The film stage places and sizes them. */
  railHost: HTMLElement | null;
  selectedSceneIndex: number;
  onSelectSceneIndex: (index: number) => void;
  onRegisterElementTypeHandler?: (
    handler: ((elementId: string, kind: ScriptBeat['kind']) => void) | null,
  ) => void;
  onRegisterTools?: (tools: ScriptTools | null) => void;
  /** How many questions there are about names. */
  onNamesToCheck?: (count: number) => void;
  /** Saving everything else says nothing about a script draft that cannot be saved yet: read this first. */
  onRegisterDraftState?: (read: (() => ScriptDraftState) | undefined) => void;
  /** What Play in the side tools does here. */
  onPlayChange?: (play: ToolPlay | undefined) => void;
  onDraftNoticeChange?: (notice: ScriptDraftNoticeSummary | null) => void;
  /** Adds the first scene to an empty script as it opens. `onStarted` says that is done. */
  startBlank?: boolean;
  onStarted?: () => void;
  /** Writes the whole script from the story, offered while there is none. */
  onGenerate: () => void;
  generating?: boolean;
  /** Why the last try to write it failed. */
  generateError?: string;
}

const ELEMENT_TYPES: Array<{ value: ScriptBeat['kind']; label: string }> = [
  { value: 'action', label: 'Action' },
  { value: 'dialogue', label: 'Dialogue' },
  { value: 'silence', label: 'Silence' },
  { value: 'cue', label: 'Cue' },
];

/** Leaving an unfinished line shows a warning in it, which would move a button away from under the click. */
const keepFocus = (event: React.MouseEvent) => event.preventDefault();

/** The field an issue is about, as `fresh` names it. */
function issueKey(issue: ScriptValidationIssue, scenes: ScreenplayScene[]): string {
  return issue.elementId ?? `slugline-${scenes[issue.sceneIndex ?? 0]?.id}`;
}

// Vite drops this import from a build, and Leva with it.
const ScriptPaperPanel = import.meta.env.DEV && import.meta.env.VITE_LAYOUT_PANEL !== 'off'
  ? lazy(() => import('./ScriptPaperPanel'))
  : null;

export const ScriptEditor: React.FC<ScriptEditorProps> = ({
  project,
  scriptNode,
  onUpdateProject,
  onEnsureScriptNode,
  story,
  railHost,
  selectedSceneIndex,
  onSelectSceneIndex,
  onRegisterElementTypeHandler,
  onRegisterTools,
  onNamesToCheck,
  onPlayChange,
  onDraftNoticeChange,
  onRegisterDraftState,
  startBlank,
  onStarted,
  onGenerate,
  generating = false,
  generateError,
}) => {
  const initialScenes = useMemo<ScreenplayScene[]>(
    () => (Array.isArray(scriptNode?.artifacts?.scenes) ? withoutVoices(scriptNode.artifacts.scenes) : []),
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
  const [recoveryState, setRecoveryState] = useState<DraftRecoveryResolution>({
    status: 'none',
    draft: null,
  });
  const [paper, setPaper] = useScriptPaper();
  const [serverChangedDuringEdit, setServerChangedDuringEdit] = useState(false);
  const [confirmedAssetKeys, setConfirmedAssetKeys] = useState<Set<string>>(() => new Set());
  const [removalCandidates, setRemovalCandidates] = useState<SceneRemovalCandidate[] | null>(null);
  const [savingRemoval, setSavingRemoval] = useState(false);
  const decisionRevision = useRef<number | undefined>(undefined);
  const preRemovalScenesRef = useRef<ScreenplayScene[]>([]);
  const saving = useRef(false);
  const lastOwnSaveSignatureRef = useRef<string | null>(null);
  /** What this editor just saved, until the project on screen has it. */
  const ownSaveRef = useRef<{ scriptId: string; words: string; revision: number } | null>(null);
  useEffect(() => {
    const own = ownSaveRef.current;
    if (own && (own.scriptId !== scriptNode?.id || (project.revision ?? 0) >= own.revision)) ownSaveRef.current = null;
  }, [project, scriptNode?.id]);
  const prevScopeRef = useRef<{ projectId: string; scriptId?: string; savedSignature: string }>({
    projectId: '',
    scriptId: undefined,
    savedSignature: '',
  });
  const elementRefs = useRef<Record<string, HTMLTextAreaElement | HTMLInputElement | null>>({});
  const speakerRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const sluglineRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});
  // Only a phone has no room for cards; each scene then keeps its heading on the page.
  const [wide, setWide] = useState(false);
  useLayoutEffect(() => {
    if (!railHost) return;
    const measure = () => setWide(railHost.clientWidth >= RAIL_FROM);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(railHost);
    return () => observer.disconnect();
  }, [railHost]);
  const rail = wide ? railHost : null;

  const safeIdx = Math.min(Math.max(0, selectedSceneIndex), Math.max(0, scenes.length - 1));
  const activeScene = scenes[safeIdx];

  const initialKey = 'new-' + (story?.id ?? project.id);
  const storageId = scriptNode?.id ?? initialKey;
  const [storageFailed, setStorageFailed] = useState(false);
  const [loadedId, setLoadedId] = useState('');
  const allIssues = useMemo( () => collectScriptDraftIssues(scenes, project.assets, story?.id), [scenes, project.assets, story?.id], );
  const validation: ScriptValidationResult = useMemo(
    () => (allIssues[0] ? { valid: false, ...allIssues[0] } : { valid: true }),
    [allIssues],
  );
  // Fields added a moment ago are still being filled in, so their gaps are not pointed out until they are left.
  const [fresh, setFresh] = useState<ReadonlySet<string>>(() => new Set());
  /** The line or heading being written in, which is not faulted until it is left. */
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const validationIssues = useMemo(
    () =>
      allIssues.filter((issue) => {
        const key = issueKey(issue, scenes);
        return key !== editingKey && !fresh.has(key);
      }),
    [allIssues, editingKey, fresh, scenes],
  );
  const shownIssue = validationIssues[0];
  const stillWriting = allIssues.length > 0 && validationIssues.length === 0;
  const markFresh = (...keys: string[]) => setFresh((prev) => new Set([...prev, ...keys]));
  const fieldKey = (field: EventTarget) => {
    if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return undefined;
    return field.id.startsWith('slugline-')
      ? field.id
      : field.closest<HTMLElement>('[data-script-element-id]')?.dataset.scriptElementId;
  };
  const enterField = (event: React.FocusEvent) => setEditingKey(fieldKey(event.target) ?? null);
  const leaveField = (event: React.FocusEvent) => {
    // Switching windows is not leaving the field.
    if (!document.hasFocus()) return;
    const key = fieldKey(event.target);
    if (!key) return;
    // Moving between the parts of one line, such as a name and its dialogue, stays in it.
    const next = event.relatedTarget instanceof Element ? event.relatedTarget.closest<HTMLElement>('[data-script-element-id]') : null;
    if (next?.dataset.scriptElementId === key) return;
    setEditingKey(null);
    if (fresh.has(key)) setFresh((prev) => new Set([...prev].filter((item) => item !== key)));
  };
  const unresolvedAssets = useMemo(
    () => collectUnresolvedAssets(scenes, project.assets),
    [scenes, project.assets],
  );
  const unconfirmedAssets = useMemo(
    () => unresolvedAssets.filter((asset) => !confirmedAssetKeys.has(asset.key)),
    [unresolvedAssets, confirmedAssetKeys],
  );
  /** New names that are probably someone or somewhere the project already has. */
  const likely = useMemo(
    () => unconfirmedAssets.flatMap((pending) => {
      const asset = likelyAsset(pending.name, Object.values(project.assets ?? {}).filter(({ category }) => category === pending.category));
      return asset ? [{ pending, asset }] : [];
    }),
    [unconfirmedAssets, project.assets],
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

  const draftState = useRef<ScriptDraftState>('saved');
  draftState.current =
    recoveryState.status === 'stale_conflict' || serverChangedDuringEdit || (isDirty && !canPersistToServer)
      ? 'blocked'
      : isDirty
        ? 'saveable'
        : 'saved';
  useEffect(() => {
    onRegisterDraftState?.(() => draftState.current);
    return () => onRegisterDraftState?.(undefined);
  }, [onRegisterDraftState]);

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

      preRemovalScenesRef.current = [];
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
    step: string,
  ): Promise<{ asset: ProjectAsset; project: FilmProject }> => {
    const clean = name.trim();
    const existing = findAssetByName(currentProject.assets, clean, category, story?.id);
    if (existing) return { asset: existing, project: currentProject };

    const created = await apiJson<{ asset: ProjectAsset; project: FilmProject }>(
      `/api/projects/${currentProject.id}/assets`,
      {
        method: 'POST',
        step,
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
    if (!validateScriptDraft(snapshot, projectRef.current.assets, story?.id).valid) {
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
    const savedWords = savedSignature;
    if (saving.current) return false;
    saving.current = true;
    const wasInitialCreation = !scriptNodeRef.current;
    let scriptMoved = false;
    let sentRevision: number | undefined;
    // New people and places are undone together with the text that named them.
    const step = crypto.randomUUID();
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
            step,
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
              const charRes = await resolveOrCreateAsset(currentProject, speakerName, 'character', step);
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

      let node: VersionNode = targetNode;
      const base = wasInitialCreation ? wordsOf(targetNode) : savedWords;
      /** The draft was made from these words. Anything else in the script is somebody's newer work. */
      const isBase = (script: VersionNode | undefined) => {
        const words = wordsOf(script);
        const own = ownSaveRef.current;
        return Boolean(script) && (words === base || (own?.scriptId === script?.id && words === own?.words));
      };
      const data = await withCameraMoves((moveCameras) => rebasedWrite(
        currentProject.id,
        (_revision, rebases) => apiJson<{ success?: boolean; error?: string; project?: FilmProject }>(
          `/api/projects/${currentProject.id}/nodes/${node.id}`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            step,
            // Other requests move the known revision on without the script on screen, so the version
            // this is sent as made from has to be one whose words were compared.
            prepare: () => {
              const known = latestProject(currentProject.id) ?? currentProject;
              if (!isBase(known.nodes[node.id])) {
                throw new ApiError('The script was changed elsewhere.', 409);
              }
              sentRevision = known.revision ?? 0;
              // What to do with removed scenes was decided about one version. On a newer one the server asks again.
              const decided = removedScenes && decisionRevision.current === sentRevision;
              return {
                revision: sentRevision,
                body: JSON.stringify({
                  artifacts: { ...(known.nodes[node.id] ?? node).artifacts, scenes: resolvedScenes },
                  ...(decided ? { removedScenes } : {}),
                  ...(moveCameras ? { moveCameras } : {}),
                }),
              };
            },
            errorToast: false,
            rebases,
          },
        ),
        (fresh) => {
          const newest = fresh.nodes[node.id];
          if (!isBase(newest)) {
            scriptMoved = true;
            onUpdateProject(fresh);
            return false;
          }
          node = newest;
          return true;
        },
      ));
      if (data.project) {
        const savedNode = data.project.nodes[targetNode.id];
        const normalized = withoutVoices(
          Array.isArray(savedNode?.artifacts?.scenes) ? savedNode.artifacts.scenes : resolvedScenes,
        );
        const nextSavedSig = JSON.stringify(normalized);
        lastOwnSaveSignatureRef.current = nextSavedSig;
        ownSaveRef.current = { scriptId: targetNode.id, words: nextSavedSig, revision: data.project.revision ?? 0 };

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
        if (!hadConcurrentEdits) preRemovalScenesRef.current = [];
        onUpdateProject(data.project);
        return true;
      }
      toast.error(data.error || 'Could not save script');
      return false;
    } catch (err) {
      if (err instanceof CamerasStay) {
        const restored = withSavedPlaces(scenesRef.current, scriptNodeRef.current?.artifacts?.scenes, err.left);
        scenesRef.current = restored;
        setScenes(restored);
        return false;
      }
      const needsDecision = decisionRequired<SceneRemovalCandidate>(err);
      if (needsDecision) {
        decisionRevision.current = sentRevision;
        if (removedScenes) toast.info('The project changed meanwhile. Look at the scenes again and choose.');
        setRemovalCandidates(needsDecision);
        return false;
      }
      if (scriptMoved) {
        setRemovalCandidates(null);
        setServerChangedDuringEdit(true);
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
    rebases: true,
  });
  const editor = useProjectEditor();
  const saveFirst = async () => {
    if (draftState.current === 'blocked') {
      toast.warning(allIssues[0]?.reason ?? 'Settle what the script asks about first.');
      return undefined;
    }
    if (editor?.hasUnsavedChanges() && !(await editor.save(async () => {}))) return undefined;
    // The saved script is on the page with the next frame.
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    return scriptNodeRef.current?.id;
  };
  const sound = useScriptSound({ project, scriptNode, scene: activeScene, storyId: story?.id, onUpdateProject, saveFirst });
  const reading = Boolean(sound.sounding?.reading);
  const readingId = sound.sounding?.reading ? sound.sounding.id : undefined;
  const canRead = Boolean(activeScene?.elements.some((beat) => beat.kind === 'dialogue' ? beat.line.trim() : sound.itemOf(beat)));
  const toggleReading = useRef(() => {});
  toggleReading.current = () => {
    if (reading) sound.stop();
    else if (activeScene) void sound.play(sceneReadSteps(activeScene.elements, sound.voiceOf, sound.itemOf), true);
  };
  useEffect(() => {
    onPlayChange?.(canRead || reading
      ? { label: reading ? 'Stop reading' : 'Play the scene', playing: reading, run: () => toggleReading.current() }
      : undefined);
  }, [canRead, reading, onPlayChange]);
  useEffect(() => () => onPlayChange?.(undefined), [onPlayChange]);
  useEffect(() => {
    if (!readingId) return;
    document.querySelector(`[data-beat-id="${CSS.escape(readingId)}"]`)?.scrollIntoView({
      block: 'nearest',
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  }, [readingId]);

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
    preRemovalScenesRef.current = [];
    decisionRevision.current = undefined;
    setRemovalCandidates(null);
  };

  const handleDiscardLocalDraft = () => {
    clearScriptDraft(project.id, storageId);
    setScenes(initialScenes);
    preRemovalScenesRef.current = [];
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

  /** Links every line or heading with a new name to an asset. Saving then writes the asset's own name there. */
  const linkExisting = (key: string) => {
    const found = likely.find(({ pending }) => pending.key === key);
    if (!found) return;
    const { pending, asset } = found;
    const same = (name: string) => assetConfirmationKey(pending.category, name) === key;
    setScenes((prev) => prev.map((sc) => (pending.category === 'environment'
      ? !project.assets?.[sc.locationId] && same(parseSluglineParts(sc.slugline).locationName) ? { ...sc, locationId: asset.id } : sc
      : {
          ...sc,
          elements: sc.elements.map((el) =>
            (el.kind === 'dialogue' && !project.assets?.[el.speakerId] && same(el.speaker) ? { ...el, speakerId: asset.id } : el)),
        })));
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

  const insertSceneAt = (insertIdx: number) => {
    const newScene = createEmptyScreenplayScene(insertIdx);
    markFresh(`slugline-${newScene.id}`, ...newScene.elements.map((el) => el.id));
    setScenes((prev) => {
      const next = [...prev];
      next.splice(insertIdx, 0, newScene);
      return next;
    });
    goToScene(insertIdx);
    setFocusedElementId(newScene.elements[0]?.id ?? null);
    requestAnimationFrame(() => {
      sluglineRefs.current[newScene.id]?.focus({ preventScroll: true });
      sluglineRefs.current[newScene.id]?.select();
    });
  };

  const addScene = () => insertSceneAt(scenes.length);

  useEffect(() => {
    // Once this script's own draft is loaded, so a kept one is not written over.
    if (!startBlank || loadedId !== storageId) return;
    if (scenesRef.current.length === 0) insertSceneAt(0);
    onStarted?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startBlank, loadedId, storageId]);

  const moveScene = (from: number, to: number) => {
    if (from === to || to < 0 || to >= scenes.length) return;
    const reordered = [...scenes];
    reordered.splice(to, 0, ...reordered.splice(from, 1));
    setScenes(reordered);
    onSelectSceneIndex(to);
    setFocusedElementId(null);
  };

  const deleteScene = (index: number) => {
    // Kept from the first of several deletions until they are saved, so cancelling can bring all of them back.
    if (preRemovalScenesRef.current.length === 0) preRemovalScenesRef.current = scenesRef.current;
    setScenes((prev) => prev.filter((_, i) => i !== index));
    goToScene(Math.max(0, index - 1));
  };

  /** One line of text that may wrap. */
  const headField = (
    scene: ScreenplayScene,
    index: number,
    field: 'slugline' | 'objective',
    props: React.TextareaHTMLAttributes<HTMLTextAreaElement>,
  ) => (
    <>
      <label htmlFor={`${field}-${scene.id}`} className="sr-only">
        {field === 'slugline' ? 'Scene heading' : 'Scene objective'}
      </label>
      <textarea
        ref={(node) => {
          if (field === 'slugline') sluglineRefs.current[scene.id] = node;
        }}
        id={`${field}-${scene.id}`}
        rows={1}
        value={scene[field]}
        onChange={(e) => {
          const box = e.target;
          const line = box.value.replace(/\s*\n\s*/g, ' ');
          const text = field === 'slugline' ? line.toUpperCase() : line;
          if (box.value !== text) {
            // Changed in the box first, or React's own write would send the cursor to the end.
            const at = box.selectionStart - (box.value.length - text.length);
            box.value = text;
            box.setSelectionRange(at, at);
          }
          updateScene(index, (sc) =>
            field === 'slugline'
              ? { ...sc, slugline: text, locationId: '' }
              : { ...sc, objective: text },
          );
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.preventDefault();
        }}
        placeholder={field === 'slugline' ? 'INT. LOCATION - DAY' : 'Scene objective (optional note)…'}
        {...props}
        style={{ fieldSizing: 'content', ...props.style } as React.CSSProperties}
      />
    </>
  );

  /** Makes every voice the scene in hand still lacks, with what that costs. */
  const sceneVoices = (scene: ScreenplayScene, index: number) => {
    const missingCount = sound.missingVoices.length;
    if (index !== safeIdx || (!missingCount && !sound.makingScene)) return null;
    const voiceLabel = missingCount > 0
      ? `Make ${missingCount} ${missingCount === 1 ? 'voice' : 'voices'}`
      : 'Making voices…';
    const costId = `${scene.id}-voice-cost`;
    return (
      <div className="flex basis-full flex-wrap items-center gap-x-2 gap-y-0.5 pt-1">
        <Button
          size="sm"
          variant="secondary"
          loading={sound.makingScene}
          disabled={Boolean(sound.missingCost.unavailable)}
          aria-describedby={sound.missingCost.text ? costId : undefined}
          onClick={() => void sound.makeMissing()}
        >
          {voiceLabel}
        </Button>
        {sound.missingCost.text && <CostNote id={costId} cost={sound.missingCost} />}
      </div>
    );
  };

  const sceneActions = (scene: ScreenplayScene, index: number) => {
    return (
      <>
        <ScreenplayAssistant
          key={scene.id}
          project={project}
          story={story}
          scenes={scenes}
          index={index}
          focused={safeIdx === index ? focusedElementId : null}
          onApply={(next) => updateScene(index, () => next)}
          className={CARD_ACTION}
        />
        {scenes.length > 1 && (
          <>
            <button
              type="button"
              aria-label={`Move scene ${index + 1} up`}
              title="Move scene up"
              disabled={index === 0}
              onClick={() => moveScene(index, index - 1)}
              className={cn(CARD_ACTION, 'card-tool ml-auto')}
            >
              <ArrowUp className="size-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label={`Move scene ${index + 1} down`}
              title="Move scene down"
              disabled={index === scenes.length - 1}
              onClick={() => moveScene(index, index + 1)}
              className={cn(CARD_ACTION, 'card-tool')}
            >
              <ArrowDown className="size-3.5" aria-hidden="true" />
            </button>
          </>
        )}
        <button
          type="button"
          aria-label={`Delete scene ${index + 1}`}
          title="Delete scene"
          onClick={() => deleteScene(index)}
          className={cn(CARD_ACTION, 'card-tool', scenes.length === 1 && 'ml-auto')}
        >
          <Trash2 className="size-3.5" aria-hidden="true" />
        </button>
      </>
    );
  };

  /** Everyone or everywhere a shared name could mean, to pick from. */
  const choices = (issue: ScriptValidationIssue) => {
    const sceneIndex = issue.sceneIndex;
    if (!issue.candidates || sceneIndex === undefined) return null;
    const pick = (asset: ProjectAsset) =>
      updateScene(sceneIndex, (sc) =>
        issue.elementId
          ? {
              ...sc,
              elements: sc.elements.map((el) =>
                el.id === issue.elementId && el.kind === 'dialogue' ? { ...el, speakerId: asset.id } : el),
            }
          : { ...sc, locationId: asset.id });
    return (
      <span className="flex flex-wrap items-center gap-1.5">
        {issue.candidates.flatMap((id) => project.assets?.[id] ?? []).map((asset) => (
          <button
            key={asset.id}
            type="button"
            onClick={() => pick(asset)}
            className="inline-flex items-center gap-1.5 rounded-md border border-warning/40 bg-surface py-0.5 pl-0.5 pr-2 font-medium text-text-primary hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus"
          >
            <AssetFace project={project} asset={asset} className="size-6 text-xs" />
            {[asset.name, asset.tags?.[0] ?? asset.coreDescription.slice(0, 32)].filter(Boolean).join(' · ')}
          </button>
        ))}
      </span>
    );
  };

  const sluglineProblem = (issue: ScriptValidationIssue) => (
    <div
      role="alert"
      className="flex shrink-0 flex-wrap items-center gap-1.5 border-t border-warning/25 bg-warning/15 px-2.5 py-1 font-sans text-xs font-medium text-warning"
    >
      <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
      <span>{issue.reason}</span>
      {choices(issue)}
    </div>
  );

  const insertElementAt = (sceneIdx: number, atIndex: number, kind: ScriptBeat['kind']) => {
    const targetScene = scenes[sceneIdx];
    if (!targetScene) return;
    const nextEl = createScreenplayElement(kind);
    markFresh(nextEl.id);
    updateScene(sceneIdx, (sc) => {
      const next = [...sc.elements];
      next.splice(atIndex, 0, nextEl);
      return { ...sc, elements: next };
    });
    onSelectSceneIndex(sceneIdx);
    setFocusedElementId(nextEl.id);
    requestAnimationFrame(() => {
      if (kind === 'dialogue') {
        speakerRefs.current[nextEl.id]?.focus();
      } else {
        elementRefs.current[nextEl.id]?.focus();
      }
    });
  };

  const insertElementAfter = (afterIndex: number, kind: ScriptBeat['kind']) => {
    insertElementAt(safeIdx, afterIndex + 1, kind);
  };

  const changeElementTypeRef = useRef<(elementId: string, newKind: ScriptBeat['kind']) => void>(
    () => {},
  );

  const changeElementType = (elementId: string, newKind: ScriptBeat['kind'], sceneIdx = safeIdx) => {
    if (!scenes[sceneIdx]) return;
    updateScene(sceneIdx, (sc) => ({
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

  const namesOf = useSceneNames(project, scriptNode);
  const placeOf = (sceneIndex: number, elementId: string): NamePlace | undefined =>
    scriptNode && { scriptId: scriptNode.id, sceneId: scenes[sceneIndex].id, elementId, sceneIndex };
  const setPlace: ScriptTools['setPlace'] = (sceneId, assetId) => {
    const index = scenesRef.current.findIndex((scene) => scene.id === sceneId);
    if (index < 0) return;
    if (assetId === null) {
      goToScene(index);
      requestAnimationFrame(() => {
        sluglineRefs.current[sceneId]?.focus({ preventScroll: true });
        sluglineRefs.current[sceneId]?.select();
      });
      return;
    }
    updateScene(index, (scene) => {
      const { setting, timeOfDay } = parseSluglineParts(scene.slugline);
      const place = { setting, timeOfDay: timeOfDay || scene.timeOfDay, locationId: assetId };
      return { ...scene, ...place, slugline: formatSlugline(place, projectRef.current.assets) };
    });
  };
  const castLinks = useCastLinks();
  const cards = useHoverCards();
  const nameList = castLinks?.names;
  const settled = useDeferredValue(scenes);
  const groups = useMemo(() => (nameList ? nameGroups(settled, nameList, namesOf) : []), [settled, nameList, namesOf]);
  useEffect(() => {
    onNamesToCheck?.(groups.length);
    return () => onNamesToCheck?.(0);
  }, [groups.length, onNamesToCheck]);
  const answered = useRef<{ key: string; at: number } | null>(null);
  const checkName = (at: number) => {
    const group = groups[at];
    const box = group && elementRefs.current[group.at.elementId];
    if (!group || !(box instanceof HTMLTextAreaElement)) return;
    onSelectSceneIndex(group.at.sceneIndex);
    box.scrollIntoView({ block: 'center' });
    const word = box.parentElement?.querySelector(`[data-name-at="${group.at.start}"]`);
    const scene = settled[group.at.sceneIndex];
    const place = placeOf(group.at.sceneIndex, group.at.elementId);
    const check = nameList && suggestNames(box.value, nameList, namesOf(scene).line(group.at.elementId)).find(({ start }) => start === group.at.start);
    if (!word || !check || !place) return;
    box.setSelectionRange(check.start, check.start);
    cards.open({
      at: word,
      check,
      place,
      sceneIndex: group.at.sceneIndex,
      steps: {
        at,
        of: groups.length,
        next: () => tools.current.checkName((at + 1) % groups.length),
        answered: () => { answered.current = { key: group.key, at }; },
      },
    }, box);
  };
  const tools = useRef({ setPlace, checkName });
  tools.current = { setPlace, checkName };
  // The script asks about one fewer once an answer is saved: what was next now stands in its place.
  useEffect(() => {
    const last = answered.current;
    if (!last || groups.some(({ key }) => key === last.key)) return;
    answered.current = null;
    if (groups.length) requestAnimationFrame(() => tools.current.checkName(last.at % groups.length));
  }, [groups]);
  useEffect(() => {
    onRegisterTools?.({
      setPlace: (...args) => tools.current.setPlace(...args),
      scenes: () => scenesRef.current,
      checkNames: () => tools.current.checkName(0),
    });
    return () => onRegisterTools?.(null);
  }, [onRegisterTools, scenesRef]);

  // Set while a type is being picked, so closing the menu goes on to the line instead of back to its label.
  const retypedRef = useRef<{ id: string; kind: ScriptBeat['kind'] } | null>(null);

  useEffect(() => {
    if (!onRegisterElementTypeHandler) return;
    onRegisterElementTypeHandler((elementId, kind) => {
      changeElementTypeRef.current(elementId, kind);
    });
    return () => onRegisterElementTypeHandler(null);
  }, [onRegisterElementTypeHandler]);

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
  const jumpToValidationIssue = () => {
    const issue = validationIssues[0] ?? allIssues[0];
    if (issue?.sceneIndex === undefined) return;
    const targetScene = scenes[issue.sceneIndex];
    if (!targetScene) return;
    goToScene(issue.sceneIndex);
    requestAnimationFrame(() => {
      if (issue.field === 'slugline' || !issue.elementId) {
        sluglineRefs.current[targetScene.id]?.focus();
        return;
      }
      if (issue.field === 'speaker') {
        speakerRefs.current[issue.elementId]?.focus();
        return;
      }
      elementRefs.current[issue.elementId]?.focus();
    });
  };

  const handleElementKeyDown = (
    e: React.KeyboardEvent<HTMLTextAreaElement | HTMLInputElement>,
    idx: number,
    el: ScriptBeat,
  ) => {
    if (e.nativeEvent.isComposing) return;
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && activeScene) {
      e.preventDefault();
      const targetIdx = e.key === 'ArrowUp' ? idx - 1 : idx + 1;
      const target = activeScene.elements[targetIdx];
      if (target) {
        setFocusedElementId(target.id);
        requestAnimationFrame(() => {
          if (target.kind === 'dialogue' && e.key === 'ArrowDown') {
            speakerRefs.current[target.id]?.focus();
          } else {
            elementRefs.current[target.id]?.focus();
          }
        });
      }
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

  const alertHandlersRef = useRef({
    jumpToIssue: () => {},
    confirmAssetsAndSave: () => {},
    discardLocalDraft: () => {},
    restoreLocal: () => {},
    keepMine: () => {},
    linkExisting: (_key: string) => {},
  });
  alertHandlersRef.current = {
    jumpToIssue: jumpToValidationIssue,
    confirmAssetsAndSave: () => void handleConfirmAssetsAndSave(),
    discardLocalDraft: handleDiscardLocalDraft,
    restoreLocal: () => {
      if (!recoveryState.draft) return;
      setScenes(recoveryState.draft.scenes);
      setRecoveryState({ status: 'recovered', draft: recoveryState.draft });
    },
    keepMine: () => setServerChangedDuringEdit(false),
    linkExisting,
  };

  const hasSceneValidationIssue =
    !needsAssetConfirmation && !validation.valid && validation.sceneIndex !== undefined;
  const showRecoveryOrLocalAlert =
    storageFailed && isDirty
      ? {
          statusKey: 'storage-unavailable',
          detail: 'Keep window open until saved.',
          actions: [] as { label: string; primary?: boolean; onClick: () => void }[],
        }
      : recoveryState.status === 'stale_conflict' && recoveryState.draft
        ? {
            statusKey: 'stale-conflict',
            detail: 'Local draft differs from server.',
            actions: [
              { label: 'Restore local', primary: true, onClick: () => alertHandlersRef.current.restoreLocal() },
              { label: 'Discard', onClick: () => alertHandlersRef.current.discardLocalDraft() },
            ],
          }
        : serverChangedDuringEdit
          ? {
              statusKey: 'server-changed',
              detail: 'Server script changed.',
              actions: [
                { label: 'Keep mine & save', primary: true, onClick: () => alertHandlersRef.current.keepMine() },
                { label: 'Discard', onClick: () => alertHandlersRef.current.discardLocalDraft() },
              ],
            }
          : recoveryState.status === 'recovered' || (isDirty && !canPersistToServer && !stillWriting)
            ? {
                statusKey: recoveryState.status === 'recovered' ? 'local-recovery' : 'local-draft',
                detail: needsAssetConfirmation
                  ? `Confirm new ${unconfirmedAssets
                      .map((a) => `${a.category === 'character' ? 'character' : 'location'} "${a.name}"`)
                      .join(', ')}`
                  : !validation.valid && validation.reason
                    ? validation.reason
                    : 'Not saved to project yet.',
                actions: [
                  ...(hasSceneValidationIssue
                    ? [{ label: 'Jump to issue', primary: true, onClick: () => alertHandlersRef.current.jumpToIssue() }]
                    : []),
                  ...(needsAssetConfirmation && validation.valid
                    ? [
                        ...likely.map(({ pending, asset }) => ({
                          label: `Use ${asset.name} for ${pending.name}`,
                          primary: true,
                          onClick: () => alertHandlersRef.current.linkExisting(pending.key),
                        })),
                        { label: 'Create & save', primary: likely.length === 0, onClick: () => alertHandlersRef.current.confirmAssetsAndSave() },
                      ]
                    : []),
                  { label: 'Discard', onClick: () => alertHandlersRef.current.discardLocalDraft() },
                ],
              }
            : null;

  const inlineDraftBadge =
    storageFailed && isDirty
      ? { label: 'Storage unavailable', tone: 'warning' as const }
      : recoveryState.status === 'stale_conflict' || serverChangedDuringEdit
        ? { label: 'Sync conflict', tone: 'warning' as const }
        : recoveryState.status === 'recovered'
          ? { label: 'Local recovery', tone: 'warning' as const }
          : validationIssues.length > 0 && activeScene
            ? { label: 'Needs review', tone: 'warning' as const }
            : isDirty
              ? { label: 'Local draft', tone: 'muted' as const }
              : { label: 'Saved', tone: 'ok' as const };

  const alertDetail = showRecoveryOrLocalAlert?.detail;
  const alertStatusKey = showRecoveryOrLocalAlert?.statusKey;
  const alertActions = showRecoveryOrLocalAlert?.actions.map(({ label }) => label).join('|') ?? '';

  const alertCount =
    storageFailed && isDirty
      ? 1
      : recoveryState.status === 'stale_conflict' || serverChangedDuringEdit
        ? 1
        : validationIssues.length > 0
          ? validationIssues.length
          : 1;

  useEffect(() => {
    if (!onDraftNoticeChange) return;
    onDraftNoticeChange(
      inlineDraftBadge.tone === 'ok' || (stillWriting && !needsAssetConfirmation && recoveryState.status !== 'recovered')
        ? null
        : {
            label: inlineDraftBadge.label,
            tone: inlineDraftBadge.tone,
            count: alertCount,
            statusKey: alertStatusKey,
            detail: alertDetail,
            actions: showRecoveryOrLocalAlert?.actions,
          },
    );
    return () => onDraftNoticeChange(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inlineDraftBadge.label, inlineDraftBadge.tone, stillWriting, alertCount, alertStatusKey, alertDetail, alertActions, onDraftNoticeChange]);

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-transparent text-text-primary">
      <div className={`${PAGE_COLUMN} pb-28`}>
        <div className="relative w-full">
          <div
            data-writing-editor="script"
            onFocusCapture={enterField}
            onBlurCapture={leaveField}
            className="group/doc relative w-full"
          >
          {ScriptPaperPanel && <Suspense fallback={null}><ScriptPaperPanel paper={paper} onChange={setPaper} /></Suspense>}
          {rail &&
            createPortal(
              <nav aria-label="Scene blocks">
                {scenes.map((scene, i) => {
                  const issue = validationIssues.find((x) => x.sceneIndex === i && x.field === 'slugline');
                  const placeId = (project.assets?.[scene.locationId]
                    ?? findAssetByName(project.assets, parseSluglineParts(scene.slugline).locationName, 'environment'))?.id;
                  return (
                    <div key={scene.id} data-rail-track className="pointer-events-none absolute left-0">
                      <div
                        data-scene-card={i}
                        data-title-length={scene.slugline.length}
                        data-note-length={scene.objective.length}
                        onFocusCapture={() => onSelectSceneIndex(i)}
                        onPointerDownCapture={() => onSelectSceneIndex(i)}
                        className={cn(CARD, 'sticky')}
                      >
                        <div className="flex h-full flex-col" style={{ fontFamily: SCREENPLAY_FONT }}>
                          <div className="flex min-h-0 flex-col pl-4 pr-[calc(16px+var(--beside,0px))] pt-[var(--pad,14px)]">
                            {headField(scene, i, 'slugline', {
                              'aria-invalid': Boolean(issue) || undefined,
                              title: scene.slugline,
                              className: cn(
                                CARD_TITLE,
                                'mr-6 block max-h-[calc(var(--title-lines,3)*1.4em)] shrink-0 resize-none overflow-hidden bg-transparent p-0 group-hover/card:group-data-[tight]/card:max-h-[1.4em] group-data-[tight]/card:focus:!max-h-[calc(var(--title-lines,3)*1.4em)] placeholder:text-text-muted focus:outline-none focus-visible:bg-white/[0.04]',
                                issue && 'underline decoration-amber-400 decoration-wavy',
                              ),
                              style: {
                                fontSize: 'var(--title, 14px)',
                              },
                            })}
                            {headField(scene, i, 'objective', {
                              className: cn(
                                CARD_NOTE,
                                // On a card with no line to spare it takes the heading's second one while pointed at or edited.
                                'mt-2 block max-h-[calc(var(--note-lines,2)*1.4em)] w-full shrink-0 resize-none overflow-hidden bg-transparent p-0 group-data-[tight]/card:hidden group-hover/card:group-data-[tight]/card:block group-data-[tight]/card:focus:!block placeholder:text-transparent focus:outline-none focus:placeholder:text-text-muted focus-visible:bg-white/[0.04] group-hover/card:placeholder:text-text-muted',
                              ),
                            })}
                          </div>
                          <SceneFaces sceneId={scene.id} placeId={placeId} className="mt-2 px-4 group-data-[faceless]/card:hidden" />
                          <ScenePlace sceneId={scene.id} placeId={placeId} />
                          <div data-card-actions className={cn(CARD_ACTIONS, 'flex-wrap')}>{sceneActions(scene, i)}{sceneVoices(scene, i)}</div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </nav>,
              rail,
            )}
          <datalist id="screenplay-characters">
            {names.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>

          {!activeScene ? (
            <div
              data-art-exclusion
              // With no cards beside it, it takes their column too.
              data-script-paper={paper}
              className="relative flex min-h-[var(--scene-height,70svh)] flex-col items-center justify-center rounded-xl border border-subtle bg-surface/95 px-6 py-24 text-center text-text-primary shadow-xl [@container_(min-width:620px)]:-ml-[calc(var(--cards)+16px)]"
            >
              <p style={{ fontFamily: SCREENPLAY_FONT }} className="mb-5 text-writing text-text-secondary">
                {generating ? 'Writing the script from your story…' : 'This script is empty.'}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button size="lg" loading={generating} onClick={onGenerate}>
                  {generating ? 'Writing the script…' : 'Generate the script'}
                </Button>
                {!generating && (
                  <Button size="lg" variant="secondary" onClick={addScene}>
                    <Plus aria-hidden="true" />
                    Add scene
                  </Button>
                )}
              </div>
              {generateError && !generating && (
                <p role="alert" className="mt-4 max-w-md text-xs text-danger">{generateError}</p>
              )}
            </div>
          ) : (
            <div
              data-art-exclusion
              data-script-paper={paper}
              className="relative flex rounded-xl border border-subtle bg-surface/95 shadow-xl"
            >
              <div className="min-w-0 flex-1">
                {scenes.map((activeScene, sceneIndex) => {
              const sluglineIssue = validationIssues.find(
                (issue) => issue.sceneIndex === sceneIndex && issue.field === 'slugline',
              );
              const sceneHasInvalidSlugline = Boolean(sluglineIssue);
              const elementIssuesById = new Map(
                validationIssues
                  .filter((issue) => issue.sceneIndex === sceneIndex && issue.elementId)
                  .map((issue) => [issue.elementId!, issue]),
              );
              return (
                <div
                  key={activeScene.id}
                  data-scene-index={sceneIndex}
                  onFocusCapture={() => onSelectSceneIndex(sceneIndex)}
                  onPointerDownCapture={() => onSelectSceneIndex(sceneIndex)}
                  style={{ fontFamily: '"Courier Prime", "Courier New", Courier, monospace' }}
                  className="group/scene relative w-full scroll-mt-6 text-text-primary [&_textarea]:scroll-mt-32 [@container_(min-width:620px)]:[&_textarea]:scroll-mt-10"
                >
                  <div className="relative border-b border-subtle px-5 pb-9 group-last/scene:border-b-0 group-last/scene:pb-12 sm:pl-4 sm:pr-12 min-h-[var(--scene-height,0px)] group-only/scene:min-h-[var(--scene-height,70svh)] [@container_(min-width:620px)]:pl-[var(--script-edge)] [@container_(min-width:620px)]:pr-[var(--script-edge)] [@container_(min-width:620px)]:pt-4">
                  {/* The heading lives on the scene's card. Without cards it stays in view here while its scene is read. */}
                  {!rail && (
                    <div
                      data-scene-heading
                      className="pointer-events-none sticky top-0 z-20 -mx-5 -mt-6 mb-6 bg-[var(--project-body-background)] pt-6 sm:-ml-4 sm:-mr-[49px]"
                    >
                      {/* The ground above the heading hides lines scrolling past the gap it keeps from the top. */}
                      <div className="pointer-events-auto rounded-t-xl border-y border-r border-subtle px-5 pb-3 pt-5 sm:pl-4 sm:pr-12">
                        <div className="flex items-start justify-between gap-2">
                          {headField(activeScene, sceneIndex, 'slugline', {
                            'aria-invalid': sceneHasInvalidSlugline || undefined,
                            className: cn(
                              'min-w-0 flex-1 resize-none rounded bg-transparent px-1 text-writing font-bold uppercase leading-[1.5] tracking-[0.03em] text-text-primary placeholder:text-text-muted focus:outline-none focus-visible:bg-white/[0.04]',
                              sceneHasInvalidSlugline && 'underline decoration-amber-400 decoration-wavy',
                            ),
                          })}
                          <div className="flex shrink-0 items-center font-sans">{sceneActions(activeScene, sceneIndex)}</div>
                        </div>
                        <div className="font-sans">{sceneVoices(activeScene, sceneIndex)}</div>
                        {sluglineIssue && sluglineProblem(sluglineIssue)}
                        <SceneFaces sceneId={activeScene.id} className="mt-2 px-1" />
                        {headField(activeScene, sceneIndex, 'objective', {
                          className:
                            'mt-1.5 block w-full resize-none rounded bg-transparent px-1 text-sm italic text-text-muted placeholder:text-transparent focus:placeholder:text-text-muted focus:outline-none focus-visible:bg-white/[0.04]',
                        })}
                      </div>
                    </div>
                  )}
                  {rail && sluglineIssue && shownIssue?.sceneIndex !== sceneIndex && (
                    <div className="mt-2">{sluglineProblem(sluglineIssue)}</div>
                  )}
                  {!needsAssetConfirmation &&
                      shownIssue?.sceneIndex === sceneIndex &&
                      recoveryState.status !== 'recovered' && (
                        <div
                          data-script-draft-status="local-draft"
                          className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 font-sans text-xs text-amber-100"
                        >
                          <span>{shownIssue.reason}</span>
                          {shownIssue.field === 'slugline' && choices(shownIssue)}
                          <button
                            type="button"
                            onClick={jumpToValidationIssue}
                            className="rounded-md border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 font-medium text-amber-50 transition hover:bg-amber-500/25 focus-visible:outline-2 focus-visible:outline-focus"
                          >
                            Jump to issue
                          </button>
                        </div>
                      )}

                  {/* Screenplay Elements with Industry Indents (17px Courier) */}
                  <div className="text-writing leading-[1.55]">
                    {(() => {
                      // As tall as its buttons, so they open under the line being written without moving the page.
                      const renderInsertGap = (insertAtIndex: number) => (
                        <div
                          key={`gap-${activeScene.id}-${insertAtIndex}`}
                          className="group/gap relative z-10 flex h-6 items-center justify-center"
                        >
                          <div className="w-full border-t border-dashed border-subtle opacity-60 transition-opacity group-hover/gap:opacity-100 group-focus-within/gap:opacity-100" />
                          <div className="pointer-events-none absolute flex items-center gap-0.5 rounded-full border border-subtle bg-card px-2 font-sans text-xs font-medium text-text-secondary opacity-0 shadow-sm transition-opacity group-hover/gap:pointer-events-auto group-hover/gap:opacity-100 group-focus-within/gap:pointer-events-auto group-focus-within/gap:opacity-100 [[data-beat]:focus-within+*>&]:pointer-events-auto [[data-beat]:focus-within+*>&]:opacity-100">
                            {ELEMENT_TYPES.map((t) => (
                              <button
                                key={t.value}
                                type="button"
                                aria-label={`Insert ${t.label.toLowerCase()} at position ${insertAtIndex + 1}`}
                                onMouseDown={keepFocus}
                                onClick={() => insertElementAt(sceneIndex, insertAtIndex, t.value)}
                                className="rounded-full px-1.5 py-0.5 transition hover:bg-text-primary hover:text-surface focus-visible:outline-2 focus-visible:outline-focus"
                              >
                                +{t.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      );

                      return (
                        <>
                          {renderInsertGap(0)}
                          {activeScene.elements.map((el, idx) => {
                            const elIssue = elementIssuesById.get(el.id);
                            const isInvalidEl = Boolean(elIssue);

                            let beatContent: React.ReactNode;
                      if (el.kind === 'action') {
                        beatContent = (
                          <div className="w-full">
                            <MentionTextarea
                              ref={(node) => {
                                elementRefs.current[el.id] = node;
                              }}
                              id={`action-${el.id}`}
                              rows={1}
                              sceneIndex={sceneIndex}
                              meaning={namesOf(activeScene).line(el.id)}
                              place={placeOf(sceneIndex, el.id)}
                              value={el.description}
                              aria-label={`Action line ${idx + 1}`}
                              aria-invalid={
                                (elIssue?.field === 'description') || undefined
                              }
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
                              className={`block w-full resize-none rounded bg-transparent px-1 text-text-primary placeholder:text-text-muted focus:outline-none ${
                                elIssue?.field === 'description'
                                  ? 'underline decoration-amber-400 decoration-wavy'
                                  : ''
                              }`}
                            />
                          </div>
                        );
                      } else if (el.kind === 'dialogue') {
                        const showDelivery =
                          Boolean(el.delivery?.trim()) || focusedElementId === el.id;
                        const speaker =
                          project.assets?.[el.speakerId] ??
                          findAssetByName(project.assets, el.speaker, 'character', story?.id);
                        beatContent = (
                          <div className="space-y-0.5 pt-0.5">
                            {/* Character Name: Industry Indent (~37%) */}
                            <div className="relative ml-[22%] w-[70%] sm:ml-[37%] sm:w-[45%]">
                            {speaker && (
                              // The column has the same face for the keyboard.
                              <span className="absolute right-full top-1/2 mr-1 -translate-y-1/2">
                                <FaceLink asset={speaker} sceneIndex={sceneIndex} tabIndex={-1} onMouseDown={keepFocus} className="size-5" />
                              </span>
                            )}
                            <input
                              ref={(node) => {
                                speakerRefs.current[el.id] = node;
                              }}
                              id={`speaker-${el.id}`}
                              type="text"
                              list="screenplay-characters"
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                                  e.preventDefault();
                                  elementRefs.current[el.id]?.focus();
                                  return;
                                }
                                if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
                                  handleElementKeyDown(e, idx, el);
                                }
                              }}
                              value={el.speaker}
                              aria-label={`Character name ${idx + 1}`}
                              aria-invalid={
                                (elIssue?.field === 'speaker') || undefined
                              }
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
                              className={`block w-full rounded bg-transparent px-1 text-writing font-bold uppercase tracking-[0.02em] text-text-primary placeholder:text-text-muted focus:outline-none ${
                                elIssue?.field === 'speaker'
                                  ? 'underline decoration-amber-400 decoration-wavy'
                                  : ''
                              }`}
                            />
                            </div>
                            {/* Parenthetical: collapsed when empty and unfocused */}
                            {showDelivery && (
                              <input
                                id={`delivery-${el.id}`}
                                type="text"
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    elementRefs.current[el.id]?.focus();
                                  }
                                }}
                                value={el.delivery ?? ''}
                                aria-label={`Parenthetical ${idx + 1}`}
                                aria-invalid={
                                  (elIssue?.field === 'delivery') || undefined
                                }
                                data-script-element-id={el.id}
                                data-script-element-kind={el.kind}
                                onFocus={() => setFocusedElementId(el.id)}
                                onChange={(e) =>
                                  updateScene(sceneIndex, (sc) => ({
                                    ...sc,
                                    elements: sc.elements.map((item) =>
                                      item.id === el.id
                                        ? { ...item, delivery: e.target.value }
                                        : item,
                                    ),
                                  }))
                                }
                                placeholder="(beat / delivery)"
                                className="ml-[16%] block w-[72%] rounded bg-transparent px-1 text-writing italic leading-[1.4] text-text-secondary placeholder:text-text-muted focus:outline-none sm:ml-[27%] sm:w-[42%]"
                              />
                            )}
                            {/* Dialogue Block: Industry Indent (~17% left, ~58% width) */}
                            <textarea
                              ref={(node) => {
                                elementRefs.current[el.id] = node;
                              }}
                              id={`dialogue-${el.id}`}
                              rows={1}
                              style={{ fieldSizing: 'content' } as React.CSSProperties}
                              value={el.line}
                              aria-label={`Dialogue line ${idx + 1}`}
                              aria-invalid={
                                (elIssue?.field === 'line') || undefined
                              }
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
                              className={`ml-[10%] block w-[82%] resize-none rounded bg-transparent px-1 text-text-primary placeholder:text-text-muted focus:outline-none sm:ml-[17%] sm:w-[58%] ${
                                elIssue?.field === 'line'
                                  ? 'underline decoration-amber-400 decoration-wavy'
                                  : ''
                              }`}
                            />
                          </div>
                        );
                      } else if (el.kind === 'silence') {
                        beatContent = (
                          <div className="ml-[10%] w-[82%] sm:ml-[17%] sm:w-[58%]">
                            <textarea
                              ref={(node) => {
                                elementRefs.current[el.id] = node;
                              }}
                              id={`silence-${el.id}`}
                              rows={1}
                              style={{ fieldSizing: 'content' } as React.CSSProperties}
                              value={el.beatNote}
                              aria-label={`Silence beat ${idx + 1}`}
                              aria-invalid={
                                (elIssue?.field === 'beatNote') || undefined
                              }
                              data-script-element-id={el.id}
                              data-script-element-kind={el.kind}
                              onFocus={() => setFocusedElementId(el.id)}
                              onKeyDown={(e) => handleElementKeyDown(e, idx, el)}
                              onChange={(e) =>
                                updateScene(sceneIndex, (sc) => ({
                                  ...sc,
                                  elements: sc.elements.map((item) =>
                                    item.id === el.id
                                      ? { ...item, beatNote: e.target.value }
                                      : item,
                                  ),
                                }))
                              }
                              placeholder="(Silence / pause…)"
                              className="block w-full resize-none rounded bg-transparent px-1 italic text-text-secondary placeholder:text-text-muted focus:outline-none"
                            />
                          </div>
                        );
                      } else {
                        beatContent = (
                          <div className="ml-[35%] w-[65%] text-right sm:ml-[50%] sm:w-[50%]">
                            <textarea
                              ref={(node) => {
                                elementRefs.current[el.id] = node;
                              }}
                              id={`cue-${el.id}`}
                              rows={1}
                              style={{ fieldSizing: 'content' } as React.CSSProperties}
                              value={el.description}
                              aria-label={`Cue ${idx + 1}`}
                              aria-invalid={
                                (elIssue?.field === 'description') || undefined
                              }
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
                              placeholder="SFX / CUE:"
                              className="block w-full resize-none rounded bg-transparent px-1 text-right text-writing font-semibold uppercase tracking-wider text-text-secondary placeholder:text-text-muted focus:outline-none"
                            />
                          </div>
                        );
                      }

                            return (
                              <React.Fragment key={el.id}>
                                <div
                                  data-beat={el.kind}
                                  data-beat-id={el.id}
                                  aria-current={readingId === el.id || undefined}
                                  className={`group/block relative rounded-md transition-colors ${readingId === el.id ? 'bg-row-hover ring-1 ring-inset ring-focus' : ''} ${
                                    isInvalidEl
                                      ? '-mx-2 bg-warning/12 ring-1 ring-inset ring-warning/35'
                                      : 'py-0.5 pr-7 hover:bg-row-hover focus-within:bg-row-hover'
                                  }`}
                                >
                                  <div
                                    className={cn(
                                      '[@container_(min-width:860px)]:pl-[76px]',
                                      isSoundCue(el) && '[@container_(min-width:860px)]:min-h-[50px]',
                                      isInvalidEl && 'relative px-2 py-1 pr-7 [@container_(min-width:860px)]:pl-[84px]',
                                    )}
                                  >
                                    {/* Beside the line where there is room, above it where there is not. */}
<div className={cn(
  'flex items-center gap-1 [@container_(min-width:860px)]:absolute [@container_(min-width:860px)]:w-[74px] [@container_(min-width:860px)]:flex-col [@container_(min-width:860px)]:items-start [@container_(min-width:860px)]:gap-0',
  isInvalidEl
    ? '[@container_(min-width:860px)]:left-3 [@container_(min-width:860px)]:top-1'
    : '[@container_(min-width:860px)]:left-0 [@container_(min-width:860px)]:top-0.5',
)}>
                                    <DropdownMenu>
                                      <DropdownMenuTrigger
                                        aria-label={`Type of beat ${idx + 1}: ${ELEMENT_TYPES.find((type) => type.value === el.kind)?.label}`}
                                        className={cn(
                                          'flex select-none items-center gap-0.5 rounded px-1 font-sans text-xs text-text-muted transition-colors hover:text-text-primary data-[state=open]:text-text-primary focus-visible:outline-2 focus-visible:outline-focus [@container_(min-width:860px)]:h-[26px]',
                                        )}
                                      >
                                        {ELEMENT_TYPES.find((type) => type.value === el.kind)?.label}
                                        <ChevronDown
                                          aria-hidden="true"
                                          className="size-3 opacity-0 transition-opacity group-hover/block:opacity-100 group-focus-within/block:opacity-100 [[data-state=open]>&]:opacity-100"
                                        />
                                      </DropdownMenuTrigger>
                                      <DropdownMenuContent
                                        align="start"
                                        onCloseAutoFocus={(event) => {
                                          const picked = retypedRef.current;
                                          retypedRef.current = null;
                                          if (!picked) return;
                                          event.preventDefault();
                                          const refs = picked.kind === 'dialogue' ? speakerRefs : elementRefs;
                                          refs.current[picked.id]?.focus();
                                        }}
                                      >
                                        <DropdownMenuRadioGroup
                                          value={el.kind}
                                          onValueChange={(value) => {
                                            const kind = value as ScriptBeat['kind'];
                                            if (kind === el.kind) return;
                                            // A name the new type needs is not pointed out until the line is left.
                                            markFresh(el.id);
                                            changeElementType(el.id, kind, sceneIndex);
                                            retypedRef.current = { id: el.id, kind };
                                          }}
                                        >
                                          {ELEMENT_TYPES.map((type) => (
                                            <DropdownMenuRadioItem key={type.value} value={type.value}>
                                              {type.label}
                                            </DropdownMenuRadioItem>
                                          ))}
                                        </DropdownMenuRadioGroup>
                                      </DropdownMenuContent>
                                    </DropdownMenu>
  {el.kind === 'dialogue' && <LineVoiceControl beat={el} sound={sound} />}
  {isSoundCue(el) && <CueSoundControl beat={el} sound={sound} />}
</div>
{beatContent}
{el.kind === 'dialogue' && <LineVoiceRow beat={el} sound={sound} />}
{isSoundCue(el) && <OldCueSound beat={el} sound={sound} />}
                                    {(activeScene.elements.length > 1 || el.kind !== 'action' || el.description) && (
                                      <button
                                        type="button"
                                        aria-label={`Delete beat ${idx + 1}`}
                                        onMouseDown={keepFocus}
                                        onClick={() => {
                                          const fallback =
                                            activeScene.elements[idx - 1] ??
                                            activeScene.elements[idx + 1];
                                          // A scene keeps at least one line, so deleting its only one leaves a blank.
                                          const blank = createScreenplayElement('action');
                                          if (!fallback) markFresh(blank.id);
                                          updateScene(sceneIndex, (sc) => ({
                                            ...sc,
                                            elements: fallback ? sc.elements.filter((item) => item.id !== el.id) : [blank],
                                          }));
                                          if (focusedElementId === el.id) {
                                            setFocusedElementId(fallback?.id ?? null);
                                          }
                                        }}
                                        className="absolute right-0.5 top-1/2 -translate-y-1/2 rounded p-1 text-text-muted opacity-0 transition hover:bg-hover hover:text-text-primary group-hover/block:opacity-100 group-focus-within/block:opacity-100 focus-visible:outline-2 focus-visible:outline-focus"
                                      >
                                        <Trash2 className="size-3.5" aria-hidden="true" />
                                      </button>
                                    )}
                                  </div>
                                  {elIssue && (
                                    <div
                                      role="alert"
                                      className="flex flex-wrap items-center gap-1.5 border-t border-warning/25 bg-warning/15 px-2.5 py-1 font-sans text-xs font-medium text-warning"
                                    >
                                      <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
                                      <span>{elIssue.reason}</span>
                                      {choices(elIssue)}
                                    </div>
                                  )}
                                </div>
                                {renderInsertGap(idx + 1)}
                              </React.Fragment>
                            );
                          })}
                        </>
                      );
                    })()}
                  </div>
                  </div>
                  <div className="group/scene-gap absolute inset-x-0 -bottom-3 z-30 flex h-6 items-center justify-center">
                    <button
                      type="button"
                      onMouseDown={keepFocus}
                      onClick={() => insertSceneAt(sceneIndex + 1)}
                      className="inline-flex items-center gap-1 rounded-full border border-subtle bg-card px-3 py-0.5 font-sans text-xs font-medium text-text-secondary opacity-0 shadow-sm transition-opacity group-last/scene:opacity-100 hover:border-control hover:bg-text-primary hover:text-surface group-hover/scene-gap:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-focus"
                    >
                      <Plus size={11} aria-hidden="true" />
                      <span>Add scene</span>
                    </button>
                  </div>
                </div>
              );
            })}
              </div>
            </div>
          )}
          </div>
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
