import React, { forwardRef, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowRight, ImagePlus, Loader2, ChevronDown, Plus, Trash2 } from 'lucide-react';
import type { AspectRatio, FilmProject, VersionNode } from '../../types';
import { apiFetch, apiJson, projectRevision } from '../../services/api';
import { toast } from '../../services/toastService';
import { useHudDraft } from '../canvas/graph/HudDraftContext';
import { useSyncedDraft } from './useSyncedDraft';
import { mediaUrl } from '../timeline/productionAssembly';
import { GENRE_SUGGESTIONS, PACING_SUGGESTIONS, TONE_SUGGESTIONS } from '../canvas/hud/directionSuggestions';
import { MoodPicker, presetMoods } from '../ui/mood-picker';
import { visualLooks } from '../ui/look-picker';
import { IdeaConversation } from './IdeaConversation';
import type { IdeaTurn } from '../../../../server/src/domain/writing';
import { StageActionsMenu } from './StageActionsMenu';

interface IdeaEditorProps {
  project: FilmProject;
  ideaNode?: VersionNode;
  privateStoryId?: string;
  treatmentNode?: VersionNode;
  onUpdateProject: (updated: FilmProject) => void;
  onEnsureIdeaNode: () => Promise<VersionNode | undefined>;
  onFlushSave: () => Promise<boolean>;
  onDevelopStory: (ideaNodeId: string) => Promise<void>;
  developingStory?: boolean;
  scrollTarget?: string | null;
}

interface IdeaDraftState {
  title: string;
  pitch: string;
  ideaTurns: IdeaTurn[];
  dramaticQuestion: string;
  notes: string;
  payoff: string;
  formatNotes: string;
}

function readIdeaDraft(project: FilmProject, node?: VersionNode): IdeaDraftState {
  const a = node?.artifacts ?? {};
  return {
    title: project.name || node?.title || '',
    ideaTurns: a.ideaTurns ?? [],
    pitch: a.pitch ?? node?.prompt ?? '',
    dramaticQuestion: a.dramaticQuestion ?? '',
    notes: a.notes ?? '',
    payoff: a.payoff ?? '',
    formatNotes: a.formatNotes ?? '',
  };
}

const AutoGrowTextarea = forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  function AutoGrowTextarea({ value, className = '', style, ...rest }, forwardedRef) {
    const localRef = useRef<HTMLTextAreaElement | null>(null);

    const assignRef = (el: HTMLTextAreaElement | null) => {
      localRef.current = el;
      if (typeof forwardedRef === 'function') forwardedRef(el);
      else if (forwardedRef) forwardedRef.current = el;
    };

    useLayoutEffect(() => {
      const el = localRef.current;
      if (!el) return;
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
    }, [value]);

    useEffect(() => {
      const handleResize = () => {
        const el = localRef.current;
        if (!el) return;
        el.style.height = 'auto';
        el.style.height = `${el.scrollHeight}px`;
      };
      window.addEventListener('resize', handleResize);
      return () => window.removeEventListener('resize', handleResize);
    }, []);

    return (
      <textarea
        ref={assignRef}
        value={value}
        style={style}
        className={`resize-none overflow-hidden ${className}`}
        {...rest}
      />
    );
  },
);

export const IdeaEditor: React.FC<IdeaEditorProps> = ({
  project,
  ideaNode,
  privateStoryId,
  treatmentNode,
  onUpdateProject,
  onEnsureIdeaNode,
  onFlushSave,
  onDevelopStory,
  developingStory = false,
  scrollTarget,
}) => {
  const [draft, setDraft, { draftRef, draftSignature, isDirty, acceptSavedValue }] = useSyncedDraft(
    ideaNode?.id,
    readIdeaDraft(project, ideaNode),
    project.id,
  );
  const projectRef = useRef(project);
  projectRef.current = project;
  const ideaNodeRef = useRef(ideaNode);
  ideaNodeRef.current = ideaNode;

  const [formatOpen, setFormatOpen] = useState(true);
  const [showContext, setShowContext] = useState(false);

  useEffect(() => {
    setShowContext(false);
  }, [privateStoryId, ideaNode?.id]);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);

  const storedMood = treatmentNode?.treatment?.mood || '';
  const isPresetMood = presetMoods.some((m) => m.value === storedMood);
  const [customMoodDraft, setCustomMoodDraft] = useState(() =>
    storedMood && !isPresetMood ? storedMood : '',
  );

  useEffect(() => {
    if (storedMood && !presetMoods.some((m) => m.value === storedMood)) {
      setCustomMoodDraft(storedMood);
    } else if (storedMood) {
      setCustomMoodDraft('');
    }
  }, [storedMood]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const titleSectionRef = useRef<HTMLDivElement>(null);
  const premiseSectionRef = useRef<HTMLDivElement>(null);
  const formatSectionRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!scrollTarget) return;
    if (scrollTarget === 'format') setFormatOpen(true);
    const map: Record<string, React.RefObject<HTMLDivElement | null>> = {
      title: titleSectionRef,
      premise: premiseSectionRef,
      format: formatSectionRef,
    };
    const target = map[scrollTarget]?.current;
    if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [scrollTarget]);

  const saveDraft = async (): Promise<boolean> => {
    const snapshot = draftRef.current;
    const savingSignature = JSON.stringify(snapshot);
    try {
      let currentProject = projectRef.current;
      let targetNode = ideaNodeRef.current;
      if (!targetNode) {
        targetNode = await onEnsureIdeaNode();
        if (!targetNode) return false;
      }

      if (snapshot.title.trim() && snapshot.title.trim() !== currentProject.name) {
        const renameRes = await apiJson<{ success: boolean; project: FilmProject }>(
          `/api/projects/${currentProject.id}`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              name: snapshot.title.trim(),
              revision: projectRevision(currentProject.id),
            }),
          },
        );
        if (renameRes.project) {
          currentProject = renameRes.project;
          targetNode = currentProject.nodes[targetNode.id] ?? targetNode;
        }
      }

      if (privateStoryId) {
        const { title: _title, ...idea } = snapshot;
        const res = await apiJson<{ project: FilmProject }>(
          `/api/projects/${project.id}/writing/drafts/${privateStoryId}/idea`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ idea: { ...idea, tags: targetNode.artifacts.tags } }),
          },
        );
        acceptSavedValue(targetNode.id, snapshot, savingSignature);
        onUpdateProject(res.project);
        return true;
      }
      const nodeRes = await apiJson<{ success: boolean; project: FilmProject }>(
        `/api/projects/${currentProject.id}/nodes/${targetNode.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: snapshot.title.trim() || targetNode.title,
            artifacts: {
              ...(targetNode.artifacts ?? {}),
              pitch: snapshot.pitch,
              ideaTurns: snapshot.ideaTurns,
              dramaticQuestion: snapshot.dramaticQuestion,
              notes: snapshot.notes,
              payoff: snapshot.payoff,
              formatNotes: snapshot.formatNotes,
            },
          }),
        },
      );

      if (nodeRes.success && nodeRes.project) {
        const savedNode = nodeRes.project.nodes[targetNode.id];
        acceptSavedValue(targetNode.id, readIdeaDraft(nodeRes.project, savedNode), savingSignature);
        onUpdateProject(nodeRes.project);
        return true;
      }
      return false;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save idea');
      return false;
    }
  };

  useHudDraft(isDirty, saveDraft, { signature: draftSignature });

  const handleCoverUpload = async (file: File) => {
    setUploadingCover(true);
    try {
      await onFlushSave();
      let targetNode = ideaNodeRef.current;
      if (!targetNode) {
        targetNode = await onEnsureIdeaNode();
        if (!targetNode) return;
      }
      const query = new URLSearchParams({
        filename: file.name,
        start: '0',
        duration: '1',
      });
      const uploadRes = await apiFetch(
        `/api/projects/${projectRef.current.id}/nodes/${targetNode.id}/media?${query}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: file,
        },
      );
      const uploadData = await uploadRes.json();
      const relative = uploadData?.node?.artifacts?.mediaUrl;
      if (!uploadRes.ok || !relative) {
        throw new Error(uploadData?.error || 'Could not upload cover image');
      }
      const patchRes = await apiJson<{ success: boolean; project: FilmProject }>(
        `/api/projects/${projectRef.current.id}/nodes/${targetNode.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            artifacts: {
              ...(uploadData.node.artifacts ?? {}),
              coverImageUrl: relative,
            },
          }),
        },
      );
      if (patchRes.project) onUpdateProject(patchRes.project);
      toast.success('Cover image added');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Cover upload failed');
    } finally {
      setUploadingCover(false);
    }
  };

  const handleRemoveCover = async () => {
    const targetNode = ideaNodeRef.current;
    if (!targetNode) return;
    try {
      const nextArtifacts = { ...(targetNode.artifacts ?? {}) };
      delete nextArtifacts.coverImageUrl;
      const res = await apiJson<{ success: boolean; project: FilmProject }>(
        `/api/projects/${projectRef.current.id}/nodes/${targetNode.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ artifacts: nextArtifacts }),
        },
      );
      if (res.project) onUpdateProject(res.project);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not remove cover');
    }
  };

  const updateProjectSettings = async (patch: {
    aspectRatio?: AspectRatio;
    targetDurationSec?: number;
    genre?: string;
    tone?: string;
  }) => {
    try {
      const ok = await onFlushSave();
      if (!ok) return;
      const latest = projectRef.current;
      const res = await apiJson<{ success: boolean; project: FilmProject }>(`/api/projects/${latest.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          revision: projectRevision(latest.id),
          ...(patch.aspectRatio ? { aspectRatio: patch.aspectRatio } : {}),
          ...(patch.targetDurationSec ? { targetDurationSec: patch.targetDurationSec } : {}),
          ...(patch.genre !== undefined || patch.tone !== undefined
            ? {
                projectIntent: {
                  mode: latest.projectIntent?.mode ?? 'narrative_film',
                  language: latest.projectIntent?.language ?? 'en',
                  constraints: latest.projectIntent?.constraints ?? [],
                  ...latest.projectIntent,
                  ...(patch.genre !== undefined ? { genre: patch.genre } : {}),
                  ...(patch.tone !== undefined ? { tone: patch.tone } : {}),
                },
              }
            : {}),
        }),
      });
      if (res.project) onUpdateProject(res.project);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update project settings');
    }
  };

  const updateTreatmentField = async (patch: { mood?: string; look?: string; cutRhythm?: string }) => {
    try {
      let target = treatmentNode;
      if (!target) {
        const created = await apiJson<{ node: VersionNode; project: FilmProject }>(
          `/api/projects/${projectRef.current.id}/nodes`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ stage: 'treatment', title: 'Treatment' }),
          },
        );
        target = created.node;
      }
      const res = await apiJson<{ success: boolean; project: FilmProject }>(
        `/api/projects/${projectRef.current.id}/nodes/${target.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            treatment: {
              ...(target.treatment ?? {}),
              ...patch,
            },
          }),
        },
      );
      if (res.project) onUpdateProject(res.project);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update mood & look');
    }
  };

  const coverRelative = ideaNode?.artifacts?.coverImageUrl as string | undefined;

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-transparent text-text-primary">
      {/* Document Body */}
      <div className="px-6 pt-5 pb-12 sm:px-8">
        <div
          data-art-exclusion
          data-writing-editor="idea"
          className="group/doc relative mx-auto w-full max-w-[840px] space-y-10"
        >
          <div className="absolute right-0 top-0 z-20">
            <StageActionsMenu label="Idea actions" open={actionsOpen} onOpenChange={setActionsOpen}>
              <div className="space-y-1.5">
                <button
                  type="button"
                  disabled={uploadingCover}
                  onClick={() => {
                    setActionsOpen(false);
                    fileInputRef.current?.click();
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-text-muted transition hover:bg-card hover:text-text-primary disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-focus"
                >
                  {uploadingCover ? (
                    <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <ImagePlus className="size-3.5" aria-hidden="true" />
                  )}
                  <span>{coverRelative ? 'Replace cover' : 'Cover'}</span>
                </button>

                <div className="my-1 h-px bg-subtle" aria-hidden="true" />

                <button
                  type="button"
                  disabled={developingStory}
                  onClick={async () => {
                    setActionsOpen(false);
                    const ok = await onFlushSave();
                    if (!ok) return;
                    const ensured = ideaNodeRef.current ?? (await onEnsureIdeaNode());
                    if (ensured) await onDevelopStory(ensured.id);
                  }}
                  className="flex w-full items-center justify-between rounded-xl bg-text-primary px-3 py-2 text-xs font-semibold text-[var(--bg-app)] transition hover:opacity-90 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-focus"
                >
                  {developingStory ? (
                    <>
                      <span>Developing…</span>
                      <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                    </>
                  ) : (
                    <>
                      <span>Develop story</span>
                      <ArrowRight className="size-3.5" aria-hidden="true" />
                    </>
                  )}
                </button>
              </div>
            </StageActionsMenu>
          </div>

          {/* Project Title */}
          <div ref={titleSectionRef} className="!mt-0 space-y-5 pr-10">
            <label htmlFor="write-idea-title" className="sr-only">
              Project title
            </label>
            <AutoGrowTextarea
              id="write-idea-title"
              rows={1}
              value={draft.title}
              onChange={(e) => setDraft((prev) => ({ ...prev, title: e.target.value }))}
              placeholder="Untitled Film"
              className="w-full rounded-lg bg-transparent py-1 text-4xl font-semibold tracking-tight text-text-primary placeholder:text-text-muted/50 focus:outline-none sm:text-[50px] sm:leading-[1.08]"
            />

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleCoverUpload(file);
                e.currentTarget.value = '';
              }}
            />
            {coverRelative && (
              <div className="group relative overflow-hidden rounded-dialog border border-subtle bg-surface">
                <img
                  src={mediaUrl(project.id, coverRelative)}
                  alt={`${draft.title || 'Project'} cover`}
                  className="h-[clamp(140px,24vh,235px)] w-full object-cover"
                />
                <div className="absolute right-3 top-3 flex items-center gap-1.5 opacity-0 transition group-hover:opacity-100 group-focus-within:opacity-100">
                  <button
                    type="button"
                    disabled={uploadingCover}
                    onClick={() => fileInputRef.current?.click()}
                    className="rounded-lg bg-surface px-2.5 py-1 text-xs text-text-primary hover:bg-card focus-visible:outline-2 focus-visible:outline-white"
                  >
                    Replace
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRemoveCover()}
                    aria-label="Remove cover image"
                    className="rounded-lg bg-surface p-1.5 text-text-primary hover:bg-card focus-visible:outline-2 focus-visible:outline-white"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>

          <div ref={premiseSectionRef} className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="write-idea-premise" className="text-sm font-medium text-text-muted">
                Premise
              </label>
            </div>

            <AutoGrowTextarea
              id="write-idea-premise"
              data-selection-prose="true"
              rows={3}
              value={draft.pitch}
              onChange={(e) => setDraft((prev) => ({ ...prev, pitch: e.target.value }))}
              placeholder="A story, a scene, a character. What do you have in mind?"
              className="w-full bg-transparent text-[20px] leading-[1.6] text-text-primary placeholder:text-text-muted/55 focus:outline-none sm:text-[22px]"
            />
          </div>

          <div className="space-y-5 border-t border-subtle pt-6">
            <IdeaConversation
              key={privateStoryId ?? 'active'}
              project={project}
              onUpdateProject={onUpdateProject}
              premise={draft.pitch}
              turns={draft.ideaTurns}
              context={JSON.stringify({
                notes: draft.notes,
                constraints: draft.formatNotes,
                possibility: draft.dramaticQuestion,
                mood: treatmentNode?.treatment?.mood,
                genre: project.projectIntent?.genre,
                tone: project.projectIntent?.tone,
                durationSeconds: project.targetDurationSec,
              })}
              onChange={(pitch, ideaTurns) => setDraft((prev) => ({ ...prev, pitch, ideaTurns }))}
            />
            <div className="space-y-4 border-t border-subtle pt-4">
              {showContext || draft.notes || draft.formatNotes ? (
                <div>
                  <label className="text-sm text-text-muted" htmlFor="write-idea-notes">
                    Additional context
                  </label>
                  <AutoGrowTextarea
                    id="write-idea-notes"
                    data-selection-prose="true"
                    rows={1}
                    placeholder="Character details, references, creative constraints…"
                    className="mt-2 w-full bg-transparent text-lg focus:outline-none"
                    value={[draft.notes, draft.formatNotes].filter(Boolean).join('\n\n')}
                    onFocus={() => setShowContext(true)}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, notes: e.target.value, formatNotes: '' }))
                    }
                  />
                </div>
              ) : (
                <button
                  className="inline-flex items-center gap-2 text-sm text-text-muted hover:text-text-primary"
                  onClick={() => {
                    setShowContext(true);
                    requestAnimationFrame(() => document.getElementById('write-idea-notes')?.focus());
                  }}
                >
                  <Plus size={15} />
                  Add context
                </button>
              )}
            </div>
          </div>

          <div ref={formatSectionRef} className="scroll-mt-6 border-t border-subtle py-6">
            <h2>
              <button
                type="button"
                aria-label="Format & Mood"
                aria-expanded={formatOpen}
                aria-controls="write-format-panel"
                onClick={() => setFormatOpen((open) => !open)}
                className="group w-full text-left focus-visible:outline-focus"
              >
                <span className="flex items-center justify-between text-lg font-medium tracking-tight">
                  Format &amp; Mood
                  <ChevronDown size={18} className={formatOpen ? 'rotate-180' : ''} />
                </span>
                <span className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {[
                    [
                      'Format',
                      (project.aspectRatio || '16:9') + ' · ' + (project.targetDurationSec || 60) + 's',
                    ],
                    ['Genre', project.projectIntent?.genre],
                    ['Mood', storedMood],
                    ['Visual look', treatmentNode?.treatment?.look],
                  ].map(([label, value]) => (
                    <span
                      key={label}
                      className="min-w-0 rounded-xl border border-subtle bg-card px-3 py-3 group-hover:border-control"
                    >
                      <span className="block text-xs text-text-muted">{label}</span>
                      <span className="mt-1 block break-words text-sm font-medium">
                        {value || 'Undecided'}
                      </span>
                    </span>
                  ))}
                </span>
                {!formatOpen && (
                  <span className="mt-2 block text-xs text-text-muted">
                    {[project.projectIntent?.tone, treatmentNode?.treatment?.cutRhythm]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                )}
              </button>
            </h2>
            <div id="write-format-panel" data-no-selection-toolbar="true" hidden={!formatOpen}>
              {formatOpen && (
                <div className="space-y-6 pt-6">
                  {/* MoodPicker Cover Flow with real images */}
                  <div className="space-y-3">
                    <div className="text-sm font-medium text-text-primary">Mood</div>
                    <MoodPicker
                      variant="Cover flow"
                      value={isPresetMood ? storedMood : storedMood ? 'Custom prompt' : ''}
                      customMood={customMoodDraft}
                      onCustomMoodChange={setCustomMoodDraft}
                      onChange={(title) => {
                        if (title === 'Custom prompt') return;
                        if (title) void updateTreatmentField({ mood: title });
                      }}
                      onCustomMoodCommit={(text) => {
                        const trimmed = text.trim();
                        if (trimmed) void updateTreatmentField({ mood: trimmed });
                      }}
                      genre={project.projectIntent?.genre}
                    />
                  </div>

                  <div className="grid gap-4 sm:grid-cols-3">
                    <div className="space-y-1.5">
                      <label htmlFor="write-aspect" className="block text-xs font-medium text-text-muted">
                        Aspect Ratio
                      </label>
                      <select
                        id="write-aspect"
                        value={project.aspectRatio || '16:9'}
                        onChange={(e) =>
                          void updateProjectSettings({ aspectRatio: e.target.value as AspectRatio })
                        }
                        className="w-full rounded-lg border border-subtle bg-card px-3 py-2 text-xs text-text-primary focus:border-focus focus:outline-none"
                      >
                        {(['16:9', '9:16', '1:1', '2.39:1', '4:3'] as const).map((ratio) => (
                          <option key={ratio} value={ratio}>
                            {ratio}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="write-duration" className="block text-xs font-medium text-text-muted">
                        Target Duration (sec)
                      </label>
                      <input
                        id="write-duration"
                        type="number"
                        min={5}
                        max={3600}
                        defaultValue={project.targetDurationSec || 60}
                        onBlur={(e) => {
                          const val = Number(e.target.value);
                          if (Number.isFinite(val) && val > 0 && val !== project.targetDurationSec) {
                            void updateProjectSettings({ targetDurationSec: val });
                          }
                        }}
                        className="w-full rounded-lg border border-subtle bg-card px-3 py-2 text-xs text-text-primary focus:border-focus focus:outline-none"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="write-genre" className="block text-xs font-medium text-text-muted">
                        Genre
                      </label>
                      <input
                        id="write-genre"
                        key={project.projectIntent?.genre}
                        type="text"
                        defaultValue={project.projectIntent?.genre || ''}
                        onBlur={(e) => {
                          const val = e.target.value.trim();
                          if (val !== (project.projectIntent?.genre || '')) {
                            void updateProjectSettings({ genre: val });
                          }
                        }}
                        placeholder="e.g. Neo-noir thriller"
                        className="w-full rounded-lg border border-subtle bg-card px-3 py-2 text-xs text-text-primary focus:border-focus focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    <div className="text-xs font-medium text-text-muted">Genre suggestions</div>
                    <div className="flex flex-wrap gap-1.5">
                      {GENRE_SUGGESTIONS.map((g) => (
                        <button
                          key={g}
                          type="button"
                          onClick={() => void updateProjectSettings({ genre: g })}
                          className={`rounded-full px-3 py-1 text-xs transition focus-visible:outline-2 focus-visible:outline-white ${
                            project.projectIntent?.genre?.toLowerCase() === g.toLowerCase()
                              ? 'bg-text-primary text-[var(--bg-app)] font-medium'
                              : 'bg-white/[0.06] text-text-muted hover:bg-white/[0.1] hover:text-text-primary'
                          }`}
                        >
                          {g}
                        </button>
                      ))}
                    </div>
                    <div className="text-xs font-medium text-text-muted">Tone</div>
                    <div className="flex flex-wrap gap-1.5">
                      {TONE_SUGGESTIONS.map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => void updateProjectSettings({ tone: t })}
                          className={`rounded-full px-3 py-1 text-xs transition focus-visible:outline-2 focus-visible:outline-white ${
                            project.projectIntent?.tone?.toLowerCase() === t.toLowerCase()
                              ? 'bg-text-primary text-[var(--bg-app)] font-medium'
                              : 'bg-white/[0.06] text-text-muted hover:bg-white/[0.1] hover:text-text-primary'
                          }`}
                        >
                          {t}
                        </button>
                      ))}
                    </div>
                    <div className="text-xs font-medium text-text-muted">Pacing</div>
                    <div className="flex flex-wrap gap-1.5">
                      {PACING_SUGGESTIONS.map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => void updateTreatmentField({ cutRhythm: p })}
                          className={`rounded-full px-3 py-1 text-xs transition focus-visible:outline-2 focus-visible:outline-white ${
                            treatmentNode?.treatment?.cutRhythm?.toLowerCase() === p.toLowerCase()
                              ? 'bg-text-primary text-[var(--bg-app)] font-medium'
                              : 'bg-white/[0.06] text-text-muted hover:bg-white/[0.1] hover:text-text-primary'
                          }`}
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    <div className="text-xs font-medium text-text-muted">Visual Look</div>
                    <div className="flex flex-wrap gap-1.5">
                      {visualLooks.slice(0, 6).map((l) => (
                        <button
                          key={l.value}
                          type="button"
                          onClick={() => void updateTreatmentField({ look: l.value })}
                          className={`rounded-full px-3 py-1 text-xs transition focus-visible:outline-2 focus-visible:outline-white ${
                            treatmentNode?.treatment?.look === l.value
                              ? 'bg-text-primary text-[var(--bg-app)] font-medium'
                              : 'bg-white/[0.06] text-text-muted hover:bg-white/[0.1] hover:text-text-primary'
                          }`}
                        >
                          {l.value}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
