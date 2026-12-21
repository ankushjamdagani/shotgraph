import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Trash2,
} from 'lucide-react';
import type {
  DialogueChannel,
  SceneSetting,
  ScreenplayScene,
  ScriptBeat,
} from '../../../../server/src/domain/screenplay';
import type { FilmProject, ProjectAsset, VersionNode } from '../../types';
import { apiFetch, apiJson, projectRevision } from '../../services/api';
import { toast } from '../../services/toastService';
import { useHudDraft } from '../canvas/graph/HudDraftContext';
import { useSyncedDraft } from './useSyncedDraft';
import {
  createEmptyScreenplayScene,
  createScreenplayElement,
  makeWritingId,
} from './writingUtils';
import { StageActionsMenu } from './StageActionsMenu';

interface ScriptEditorProps {
  project: FilmProject;
  scriptNode?: VersionNode;
  onUpdateProject: (updated: FilmProject) => void;
  onEnsureScriptNode: () => Promise<VersionNode | undefined>;
  onFlushSave: () => Promise<boolean>;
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

function parseSluglineParts(slugline: string): {
  setting: SceneSetting;
  locationName: string;
  timeOfDay: string;
} {
  const trimmed = slugline.trim();
  let setting: SceneSetting = 'INT';
  let rest = trimmed;
  if (/^INT\.?\/EXT\.?\s+/i.test(trimmed)) {
    setting = 'INT/EXT';
    rest = trimmed.replace(/^INT\.?\/EXT\.?\s+/i, '');
  } else if (/^EXT\.?\s+/i.test(trimmed)) {
    setting = 'EXT';
    rest = trimmed.replace(/^EXT\.?\s+/i, '');
  } else if (/^INT\.?\s+/i.test(trimmed)) {
    setting = 'INT';
    rest = trimmed.replace(/^INT\.?\s+/i, '');
  }
  const dashIdx = rest.lastIndexOf(' - ');
  if (dashIdx > 0) {
    return {
      setting,
      locationName: rest.slice(0, dashIdx).trim(),
      timeOfDay: rest.slice(dashIdx + 3).trim(),
    };
  }
  return { setting, locationName: rest.trim() || 'LOCATION', timeOfDay: 'DAY' };
}

function isScriptElementComplete(el: ScriptBeat): boolean {
  if (el.kind === 'action') return el.description.trim().length > 0;
  if (el.kind === 'dialogue') return el.line.trim().length > 0;
  if (el.kind === 'silence') return el.beatNote.trim().length > 0;
  if (el.kind === 'cue') return el.description.trim().length > 0;
  return false;
}

function isScriptDraftValid(scenes: ScreenplayScene[]): boolean {
  return scenes.every(
    (scene) =>
      scene.slugline.trim().length > 0 &&
      scene.elements.length > 0 &&
      scene.elements.every(isScriptElementComplete),
  );
}

export const ScriptEditor: React.FC<ScriptEditorProps> = ({
  project,
  scriptNode,
  onUpdateProject,
  onEnsureScriptNode,
  onFlushSave,
  selectedSceneIndex,
  onSelectSceneIndex,
  onRegisterElementTypeHandler,
}) => {
  const initialScenes = useMemo<ScreenplayScene[]>(
    () => (Array.isArray(scriptNode?.artifacts?.scenes) ? scriptNode.artifacts.scenes : []),
    [scriptNode?.artifacts?.scenes],
  );

  const [scenes, setScenes, { draftRef: scenesRef, draftSignature: scenesSignature, isDirty, acceptSavedValue }] =
    useSyncedDraft(scriptNode?.id, initialScenes, project.id);
  const projectRef = useRef(project);
  projectRef.current = project;
  const scriptNodeRef = useRef(scriptNode);
  scriptNodeRef.current = scriptNode;

  const [focusedElementId, setFocusedElementId] = useState<string | null>(null);
  const [actionsOpen, setActionsOpen] = useState(false);
  const elementRefs = useRef<Record<string, HTMLTextAreaElement | HTMLInputElement | null>>({});

  const safeIdx = Math.min(Math.max(0, selectedSceneIndex), Math.max(0, scenes.length - 1));
  const activeScene = scenes[safeIdx];
  const scriptValid = isScriptDraftValid(scenes);

  const resolveOrCreateAsset = async (
    currentProject: FilmProject,
    name: string,
    category: 'environment' | 'character',
  ): Promise<{ asset: ProjectAsset; project: FilmProject }> => {
    const clean = name.trim();
    const existing = Object.values(currentProject.assets ?? {}).find(
      (a) => a.category === category && a.name.trim().toLowerCase() === clean.toLowerCase(),
    );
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

  const saveScript = async (): Promise<boolean> => {
    const snapshot = scenesRef.current;
    if (!isScriptDraftValid(snapshot)) {
      return false;
    }
    const savingSignature = JSON.stringify(snapshot);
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
        const parts = parseSluglineParts(scene.slugline || `INT. SCENE ${i + 1} - DAY`);
        let locationId = scene.locationId;
        if (!locationId || !currentProject.assets?.[locationId]) {
          const locRes = await resolveOrCreateAsset(
            currentProject,
            parts.locationName || `Scene ${i + 1}`,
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
            const speakerName = el.speaker.trim() || 'CHARACTER';
            let speakerId = el.speakerId;
            if (!speakerId || !currentProject.assets?.[speakerId]) {
              const charRes = await resolveOrCreateAsset(currentProject, speakerName, 'character');
              speakerId = charRes.asset.id;
              currentProject = charRes.project;
            }
            cleanedElements.push({
              id: el.id || makeWritingId('el'),
              kind: 'dialogue',
              speakerId,
              speaker: speakerName.toUpperCase(),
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
          slugline: scene.slugline.trim() || `INT. ${parts.locationName.toUpperCase()} - ${parts.timeOfDay || 'DAY'}`,
          objective: scene.objective.trim(),
          elements: cleanedElements,
        });
      }

      const res = await apiFetch(`/api/projects/${currentProject.id}/nodes/${targetNode.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          artifacts: {
            ...(targetNode.artifacts ?? {}),
            scenes: resolvedScenes,
          },
        }),
      });
      const data = await res.json();
      if (res.ok && data.success && data.project) {
        const savedNode = data.project.nodes?.[targetNode.id];
        const normalized = Array.isArray(savedNode?.artifacts?.scenes)
          ? savedNode.artifacts.scenes
          : resolvedScenes;
        acceptSavedValue(targetNode.id, normalized, savingSignature);
        onUpdateProject(data.project);
        return true;
      }
      toast.error(data.error || 'Could not save script');
      return false;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save script');
      return false;
    }
  };

  useHudDraft(isDirty, saveScript, { signature: scenesSignature, valid: scriptValid });

  const handleActivateVariant = async () => {
    const target = scriptNodeRef.current;
    if (!target) return;
    const ok = await onFlushSave();
    if (!ok) return;
    try {
      const latest = projectRef.current;
      const res = await apiJson<{ success: boolean; project: FilmProject }>(
        `/api/projects/${latest.id}/nodes/${target.id}/activate-variant`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ revision: projectRevision(latest.id) }),
        },
      );
      if (res.project) {
        onUpdateProject(res.project);
        toast.success('Script variant set as active');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not activate script variant');
    }
  };

  const updateScene = (index: number, updater: (scene: ScreenplayScene) => ScreenplayScene) => {
    setScenes((prev) => prev.map((sc, idx) => (idx === index ? updater(sc) : sc)));
  };

  const goToScene = (index: number) => {
    onSelectSceneIndex(index);
    requestAnimationFrame(()=>document.querySelector('[data-scene-index="'+index+'"]')?.scrollIntoView({block:'start'}));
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

  const changeElementTypeRef = useRef<(elementId: string, newKind: ScriptBeat['kind']) => void>(() => {});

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

  const focusedElement = activeScene?.elements.find((e) => e.id === focusedElementId);
  const currentElementKind: ScriptBeat['kind'] = focusedElement?.kind ?? 'action';

  const handleElementKeyDown = (
    e: React.KeyboardEvent<HTMLTextAreaElement | HTMLInputElement>,
    idx: number,
    el: ScriptBeat,
  ) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      insertElementAfter(idx, el.kind === 'dialogue' ? 'action' : el.kind);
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
      <div className="px-6 pt-5 pb-12 sm:px-8">
        <div
          data-writing-editor="script"
          className="group/doc relative mx-auto w-full max-w-[820px]"
        >
          <div className="absolute right-3 top-3 z-20">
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
                        <option value="" className="bg-surface">No scenes</option>
                      ) : (
                        scenes.map((sc, i) => (
                          <option key={sc.id} value={String(i)} className="bg-surface text-text-primary">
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
                      if (focusedElementId) {
                        changeElementType(focusedElementId, kind);
                      } else if (activeScene) {
                        insertElementAfter(activeScene.elements.length - 1, kind);
                      }
                    }}
                    className="h-8 w-full rounded-xl border border-subtle bg-card px-2.5 text-xs text-text-primary transition hover:bg-surface focus:outline-none focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-40"
                  >
                    {ELEMENT_TYPES.map((t) => (
                      <option key={t.value} value={t.value} className="bg-surface text-text-primary">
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

                {scriptNode && scriptNode.id !== project.activeScriptId && (
                  <button
                    type="button"
                    onClick={() => {
                      setActionsOpen(false);
                      void handleActivateVariant();
                    }}
                    className="flex w-full items-center rounded-xl px-3 py-2 text-left text-xs font-medium text-text-muted transition hover:bg-card hover:text-text-primary focus-visible:outline-2 focus-visible:outline-focus"
                  >
                    Set Active
                  </button>
                )}

                <div className="px-1 text-[11px] text-text-muted/75">
                  Enter: next element
                </div>
              </div>
            </StageActionsMenu>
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
        ) : scenes.map((activeScene, sceneIndex) => (
          <div key={activeScene.id} data-scene-index={sceneIndex}
            onFocusCapture={()=>onSelectSceneIndex(sceneIndex)}
            onPointerDownCapture={()=>onSelectSceneIndex(sceneIndex)}
            data-art-exclusion
            style={{ fontFamily: '"Courier Prime", "Courier New", Courier, monospace' }}
            className="mx-auto mb-6 min-h-[640px] w-full max-w-[820px] rounded-sm bg-[#F7F3E9] px-8 pb-16 pt-10 text-[#111111] shadow-2xl sm:px-14"
          >
            {/* Screenplay Page Number */}
            <div className="mb-5 flex justify-end pr-10">
              <span
                aria-label={`Page ${sceneIndex + 1}`}
                className="text-xs font-medium tabular-nums text-[#525252]"
              >
                {sceneIndex + 1}.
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
                onChange={(e) => updateScene(sceneIndex, (sc) => ({ ...sc, objective: e.target.value }))}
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
                        ref={(node) => { elementRefs.current[el.id] = node; }}
                        rows={Math.max(1, Math.ceil((el.description.length || 1) / 56))}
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
                              item.id === el.id ? { ...item, description: e.target.value } : item,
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
                                ? { ...item, speaker: e.target.value.toUpperCase(), speakerId: '' }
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
                        ref={(node) => { elementRefs.current[el.id] = node; }}
                        rows={Math.max(1, Math.ceil((el.line.length || 1) / 34))}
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
                        ref={(node) => { elementRefs.current[el.id] = node; }}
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
                      ref={(node) => { elementRefs.current[el.id] = node; }}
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
        ))}
        </div>
      </div>
    </div>
  );
};
