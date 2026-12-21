import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  BookOpen,
  GripVertical,
  ImagePlus,
  LayoutGrid,
  Loader2,
  Plus,
  Trash2,
} from 'lucide-react';
import type { FilmProject, StoryStructure, VersionNode } from '../../types';
import { STORY_STRUCTURE_LABELS } from '../../../../server/src/domain/story';
import { apiFetch, apiJson, projectRevision } from '../../services/api';
import { toast } from '../../services/toastService';
import { useHudDraft } from '../canvas/graph/HudDraftContext';
import { mediaUrl } from '../timeline/productionAssembly';
import { useSyncedDraft } from './useSyncedDraft';
import {
  DEFAULT_STORY_ACTS,
  makeWritingId,
  readStoryBeats,
  reorderStoryBeats,
  type StoryBeatCard,
} from './writingUtils';
import { StoryDirections, type StoryDirectionChoice } from './StoryDirections';
import { StageActionsMenu } from './StageActionsMenu';

export type StoryViewMode = 'document' | 'beats';

interface StoryEditorProps {
  project: FilmProject;
  storyNode?: VersionNode;
  onUpdateProject: (updated: FilmProject) => void;
  onEnsureStoryNode: () => Promise<VersionNode | undefined>;
  onFlushSave: () => Promise<boolean>;
  onCreateStoryFromDirection: (direction: StoryDirectionChoice) => Promise<void>;
  onReview: () => void;
  onDraftScript: (storyNodeId: string) => Promise<void>;
  draftingScript?: boolean;
  viewMode: StoryViewMode;
  onViewModeChange: (mode: StoryViewMode) => void;
  scrollAct?: string | null;
}

interface StoryDraftState {
  title: string;
  angle: string;
  synopsis: string;
  payoff: string;
  structure: StoryStructure;
  beats: StoryBeatCard[];
}

function readStoryDraft(node?: VersionNode): StoryDraftState {
  const a = node?.artifacts ?? {};
  return {
    title: node?.title ?? '',
    angle: a.angle ?? '',
    synopsis: a.synopsis ?? a.textContent ?? '',
    payoff: a.payoff ?? '',
    structure: (a.structure as StoryStructure) || 'three_act',
    beats: readStoryBeats(node),
  };
}

export const StoryEditor: React.FC<StoryEditorProps> = ({
  project,
  storyNode,
  onUpdateProject,
  onEnsureStoryNode,
  onFlushSave,
  onCreateStoryFromDirection,
  onReview,
  onDraftScript,
  draftingScript = false,
  viewMode,
  onViewModeChange,
  scrollAct,
}) => {
  const [draft, setDraft, { draftRef, draftSignature, isDirty, acceptSavedValue }] =
    useSyncedDraft(storyNode?.id, readStoryDraft(storyNode), project.id);
  const projectRef = useRef(project);
  projectRef.current = project;
  const storyNodeRef = useRef(storyNode);
  storyNodeRef.current = storyNode;

  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [uploadingBeatId, setUploadingBeatId] = useState<string | null>(null);
  const [keepingStale, setKeepingStale] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  const beatFileInputRef = useRef<HTMLInputElement>(null);
  const uploadTargetBeatId = useRef<string | null>(null);
  const actRefs = useRef<Record<string, HTMLDivElement | null>>({});

  useEffect(() => {
    if (scrollAct && actRefs.current[scrollAct]) {
      actRefs.current[scrollAct]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [scrollAct]);

  const saveDraft = async (): Promise<boolean> => {
    const snapshot = draftRef.current;
    const savingSignature = JSON.stringify(snapshot);
    try {
      let target = storyNodeRef.current;
      if (!target) {
        target = await onEnsureStoryNode();
        if (!target) return false;
      }
      const res = await apiJson<{ success: boolean; project: FilmProject }>(
        `/api/projects/${projectRef.current.id}/nodes/${target.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: snapshot.title.trim() || target.title || 'Story',
            artifacts: {
              ...(target.artifacts ?? {}),
              angle: snapshot.angle,
              synopsis: snapshot.synopsis,
              payoff: snapshot.payoff,
              structure: snapshot.structure,
              beats: snapshot.beats,
            },
          }),
        },
      );
      if (res.success && res.project) {
        const savedNode = res.project.nodes[target.id];
        acceptSavedValue(target.id, readStoryDraft(savedNode), savingSignature);
        onUpdateProject(res.project);
        return true;
      }
      return false;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save story');
      return false;
    }
  };

  useHudDraft(isDirty, saveDraft, { signature: draftSignature });

  const handleActivateVariant = async () => {
    const target = storyNodeRef.current;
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
        toast.success('Story variant set as active');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not activate variant');
    }
  };

  const handleKeepStale = async () => {
    if (!storyNode) return;
    setKeepingStale(true);
    try {
      const res = await apiJson<{ success: boolean; project: FilmProject }>(
        `/api/projects/${project.id}/nodes/${storyNode.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ isStale: false, staleReason: null }),
        },
      );
      if (res.project) onUpdateProject(res.project);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not clear stale marker');
    } finally {
      setKeepingStale(false);
    }
  };

  const addBeat = (act: string = DEFAULT_STORY_ACTS[0]) => {
    const newBeat: StoryBeatCard = {
      id: makeWritingId('beat'),
      act,
      title: '',
      summary: '',
    };
    setDraft((prev) => ({ ...prev, beats: [...prev.beats, newBeat] }));
    if (viewMode !== 'beats') onViewModeChange('beats');
  };

  const updateBeat = (beatId: string, patch: Partial<StoryBeatCard>) => {
    setDraft((prev) => ({
      ...prev,
      beats: prev.beats.map((b) => (b.id === beatId ? { ...b, ...patch } : b)),
    }));
  };

  const removeBeat = (beatId: string) => {
    setDraft((prev) => ({
      ...prev,
      beats: prev.beats.filter((b) => b.id !== beatId),
    }));
  };

  const handleBeatImageUpload = async (beatId: string, file: File) => {
    setUploadingBeatId(beatId);
    try {
      let target = storyNode;
      if (!target) {
        target = await onEnsureStoryNode();
        if (!target) return;
      }
      const query = new URLSearchParams({
        filename: file.name,
        start: '0',
        duration: '1',
      });
      const res = await apiFetch(
        `/api/projects/${project.id}/nodes/${target.id}/media?${query}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: file,
        },
      );
      const data = await res.json();
      const relative = data?.node?.artifacts?.mediaUrl;
      if (!res.ok || !relative) throw new Error(data?.error || 'Image upload failed');
      updateBeat(beatId, { imageUrl: relative });
      toast.success('Beat image attached');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to upload beat image');
    } finally {
      setUploadingBeatId(null);
    }
  };

  const actsInUse = Array.from(
    new Set([
      ...DEFAULT_STORY_ACTS,
      ...draft.beats.map((b) => b.act).filter(Boolean),
    ]),
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-transparent text-text-primary">
      <input
        ref={beatFileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          const targetId = uploadTargetBeatId.current;
          if (file && targetId) void handleBeatImageUpload(targetId, file);
          e.currentTarget.value = '';
        }}
      />

      {/* Main Content */}
      <div className="px-6 pt-5 pb-12 sm:px-8">
        <div
          data-art-exclusion
          data-writing-editor="story"
          className="group/doc relative mx-auto w-full max-w-[840px] space-y-8"
        >
          <div className="absolute right-0 top-0 z-20">
            <StageActionsMenu
              label="Story actions"
              open={actionsOpen}
              onOpenChange={setActionsOpen}
            >
              <div className="space-y-2.5">
                <div className="space-y-1">
                  <span className="block px-1 text-[11px] font-medium text-text-muted">
                    View mode
                  </span>
                  <div
                    role="tablist"
                    aria-label="Story view mode"
                    className="grid grid-cols-2 rounded-xl bg-card p-0.5 border border-subtle"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={viewMode === 'beats'}
                      onClick={() => onViewModeChange('beats')}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition focus-visible:outline-2 focus-visible:outline-focus ${
                        viewMode === 'beats'
                          ? 'bg-surface text-text-primary shadow-sm'
                          : 'text-text-muted hover:text-text-primary'
                      }`}
                    >
                      <LayoutGrid className="size-3.5" aria-hidden="true" />
                      <span>Beats</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={viewMode === 'document'}
                      onClick={() => onViewModeChange('document')}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition focus-visible:outline-2 focus-visible:outline-focus ${
                        viewMode === 'document'
                          ? 'bg-surface text-text-primary shadow-sm'
                          : 'text-text-muted hover:text-text-primary'
                      }`}
                    >
                      <BookOpen className="size-3.5" aria-hidden="true" />
                      <span>Document</span>
                    </button>
                  </div>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="write-story-structure"
                    className="block px-1 text-[11px] font-medium text-text-muted"
                  >
                    Structure
                  </label>
                  <select
                    id="write-story-structure"
                    value={draft.structure}
                    onChange={(e) => setDraft((prev) => ({ ...prev, structure: e.target.value as StoryStructure }))}
                    className="h-8 w-full rounded-xl border border-subtle bg-card px-2.5 text-xs text-text-primary transition hover:bg-surface focus:outline-none focus-visible:outline-2 focus-visible:outline-focus"
                  >
                    {Object.entries(STORY_STRUCTURE_LABELS).map(([value, label]) => (
                      <option key={value} value={value} className="bg-surface text-text-primary">
                        {label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1 pt-0.5">
                  {storyNode && storyNode.id !== project.activeStoryId && (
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

                  <button
                    type="button"
                    onClick={() => {
                      addBeat(DEFAULT_STORY_ACTS[0]);
                      setActionsOpen(false);
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-text-muted transition hover:bg-card hover:text-text-primary focus-visible:outline-2 focus-visible:outline-focus"
                  >
                    <Plus className="size-3.5" aria-hidden="true" />
                    <span>Add beat</span>
                  </button>
                </div>

                <div className="h-px bg-subtle" aria-hidden="true" />

                <button
                  type="button"
                  disabled={draftingScript}
                  onClick={async () => {
                    setActionsOpen(false);
                    const ok = await onFlushSave();
                    if (!ok) return;
                    const ensured = storyNodeRef.current ?? (await onEnsureStoryNode());
                    if (ensured) await onDraftScript(ensured.id);
                  }}
                  className="flex w-full items-center justify-between rounded-xl bg-text-primary px-3 py-2 text-xs font-semibold text-[var(--bg-app)] transition hover:opacity-90 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-focus"
                >
                  {draftingScript ? (
                    <>
                      <span>Drafting…</span>
                      <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                    </>
                  ) : (
                    <>
                      <span>Draft script</span>
                      <ArrowRight className="size-3.5" aria-hidden="true" />
                    </>
                  )}
                </button>
              </div>
            </StageActionsMenu>
          </div>
          {/* Upstream Stale Banner (never overwrites automatically) */}
          {storyNode?.isStale && (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200"
            >
              <div className="flex items-center gap-2">
                <AlertTriangle className="size-4 shrink-0 text-amber-400" />
                <span>
                  {storyNode.staleReason || 'Upstream Idea changed. Your Story edits are preserved.'}
                </span>
              </div>
              <button type="button" className="underline" onClick={onReview}>Review with AI</button>
              <button
                type="button"
                disabled={keepingStale}
                onClick={() => void handleKeepStale()}
                className="rounded-lg bg-amber-400/15 px-2.5 py-1 text-xs font-medium text-amber-100 hover:bg-amber-400/25 focus-visible:outline-2 focus-visible:outline-white"
              >
                {keepingStale ? 'Keeping…' : 'Keep current story'}
              </button>
            </div>
          )}

          {/* Story Title */}
          <div className="!mt-0 pr-10">
            <label htmlFor="write-story-title" className="sr-only">
              Story title
            </label>
            <input
              id="write-story-title"
              type="text"
              value={draft.title}
              onChange={(e) => setDraft((prev) => ({ ...prev, title: e.target.value }))}
              placeholder="Untitled Story"
              className="w-full bg-transparent text-3xl font-semibold tracking-tight text-text-primary placeholder:text-text-muted/50 focus:outline-none sm:text-4xl"
            />
          </div>

          <StoryDirections
            key={storyNode?.id}
            storyId={storyNode?.id}
            project={project}
            onChoose={onCreateStoryFromDirection}
          />

          {viewMode === 'document' ? (
            <div className="space-y-9 pt-2">
              <div className="space-y-2">
                <label
                  htmlFor="write-story-angle"
                  className="block text-sm font-medium text-text-muted"
                >
                  Creative angle
                </label>
                <input
                  id="write-story-angle"
                  type="text"
                  value={draft.angle}
                  onChange={(e) => setDraft((prev) => ({ ...prev, angle: e.target.value }))}
                  placeholder="What makes this story direction distinct?"
                  className="w-full bg-transparent text-[19px] leading-[1.6] text-text-primary placeholder:text-text-muted/50 focus:outline-none sm:text-[20px]"
                />
              </div>

              <div className="space-y-2">
                <label
                  htmlFor="write-story-synopsis"
                  className="block text-sm font-medium text-text-muted"
                >
                  Synopsis
                </label>
                <textarea
                  id="write-story-synopsis"
                  data-selection-prose="true"
                  rows={10}
                  value={draft.synopsis}
                  onChange={(e) => setDraft((prev) => ({ ...prev, synopsis: e.target.value }))}
                  placeholder="Write the narrative arc across acts…"
                  className="w-full resize-y bg-transparent text-[19px] leading-[1.65] text-text-primary placeholder:text-text-muted/50 focus:outline-none sm:text-[20px]"
                />
              </div>

              <div className="space-y-2">
                <label
                  htmlFor="write-story-payoff"
                  className="block text-sm font-medium text-text-muted"
                >
                  Ending payoff
                </label>
                <textarea
                  id="write-story-payoff"
                  rows={3}
                  value={draft.payoff}
                  onChange={(e) => setDraft((prev) => ({ ...prev, payoff: e.target.value }))}
                  placeholder="How does the final image or reveal land?"
                  className="w-full resize-y bg-transparent text-[19px] leading-[1.6] text-text-primary placeholder:text-text-muted/50 focus:outline-none sm:text-[20px]"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-12 pt-2">
              {actsInUse.map((act) => {
                const actBeats = draft.beats
                  .map((beat, globalIndex) => ({ beat, globalIndex }))
                  .filter(({ beat }) => beat.act === act);

                return (
                  <section
                    key={act}
                    ref={(el) => { actRefs.current[act] = el as HTMLDivElement | null; }}
                    aria-label={act}
                    className="space-y-4"
                  >
                    <div className="flex items-center justify-between border-b border-subtle pb-3">
                      <h2 className="text-2xl font-semibold tracking-tight text-text-primary sm:text-[28px]">
                        {act}
                      </h2>
                      <button
                        type="button"
                        onClick={() => addBeat(act)}
                        className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs text-text-muted transition hover:bg-white/[0.06] hover:text-text-primary focus-visible:outline-2 focus-visible:outline-white"
                      >
                        <Plus className="size-3.5" />
                        <span>Add beat</span>
                      </button>
                    </div>

                    {actBeats.length === 0 ? (
                      <div className="py-6 text-sm text-text-muted/70">
                        No beats in {act} yet.
                      </div>
                    ) : (
                      <div className="divide-y divide-subtle">
                        {actBeats.map(({ beat, globalIndex }) => {
                          const isDragging = dragIndex === globalIndex;
                          const isDragTarget = dragOverIndex === globalIndex && dragIndex !== globalIndex;
                          return (
                            <article
                              key={beat.id}
                              draggable
                              onDragStart={() => setDragIndex(globalIndex)}
                              onDragOver={(e) => {
                                e.preventDefault();
                                setDragOverIndex(globalIndex);
                              }}
                              onDragLeave={() => setDragOverIndex(null)}
                              onDrop={(e) => {
                                e.preventDefault();
                                if (dragIndex !== null && dragIndex !== globalIndex) {
                                  setDraft((prev) => ({
                                    ...prev,
                                    beats: reorderStoryBeats(prev.beats, dragIndex, globalIndex),
                                  }));
                                }
                                setDragIndex(null);
                                setDragOverIndex(null);
                              }}
                              onDragEnd={() => {
                                setDragIndex(null);
                                setDragOverIndex(null);
                              }}
                              className={`group flex w-full items-start gap-4 px-2 py-4 transition ${
                                isDragTarget
                                  ? 'bg-white/[0.08] ring-1 ring-white/40'
                                  : isDragging
                                    ? 'opacity-50'
                                    : 'hover:bg-white/[0.03]'
                              }`}
                            >
                              {/* LEFT: Drag Grip + Optional Thumbnail */}
                              <div className="flex shrink-0 items-center gap-2.5 pt-1">
                                <span
                                  title="Drag to reorder beat"
                                  className="cursor-grab text-text-muted/50 hover:text-text-primary active:cursor-grabbing"
                                >
                                  <GripVertical className="size-4" />
                                </span>

                                {beat.imageUrl ? (
                                  <div className="relative aspect-video w-24 sm:w-28 overflow-hidden rounded-lg bg-surface">
                                    <img
                                      src={mediaUrl(project.id, beat.imageUrl)}
                                      alt={beat.title || 'Beat visual'}
                                      className="h-full w-full object-cover"
                                    />
                                    <button
                                      type="button"
                                      aria-label="Remove beat image"
                                      onClick={() => updateBeat(beat.id, { imageUrl: undefined })}
                                      className="absolute right-1 top-1 rounded bg-black/80 p-1 text-white opacity-0 transition group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-white"
                                    >
                                      <Trash2 className="size-3" />
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={uploadingBeatId === beat.id}
                                    aria-label="Attach beat image"
                                    title="Attach beat image"
                                    onClick={() => {
                                      uploadTargetBeatId.current = beat.id;
                                      beatFileInputRef.current?.click();
                                    }}
                                    className="flex size-8 items-center justify-center rounded-md text-text-muted/60 transition hover:bg-white/[0.06] hover:text-text-primary focus-visible:outline-2 focus-visible:outline-white"
                                  >
                                    {uploadingBeatId === beat.id ? (
                                      <Loader2 className="size-4 animate-spin" />
                                    ) : (
                                      <ImagePlus className="size-4" />
                                    )}
                                  </button>
                                )}
                              </div>

                              {/* RIGHT: Editable Title & Summary */}
                              <div className="min-w-0 flex-1 space-y-1.5">
                                <input
                                  type="text"
                                  value={beat.title}
                                  aria-label="Beat title"
                                  onChange={(e) => updateBeat(beat.id, { title: e.target.value })}
                                  placeholder="Beat title…"
                                  className="w-full bg-transparent text-[18px] font-medium leading-snug text-text-primary placeholder:text-text-muted/50 focus:outline-none"
                                />
                                <textarea
                                  rows={2}
                                  data-selection-prose="true"
                                  value={beat.summary}
                                  aria-label="Beat summary" data-beat-id={beat.id}
                                  onChange={(e) => updateBeat(beat.id, { summary: e.target.value })}
                                  placeholder="What happens in this beat?"
                                  className="w-full resize-none bg-transparent text-[16px] leading-relaxed text-text-muted placeholder:text-text-muted/45 focus:outline-none"
                                />
                              </div>

                              {/* Quiet Icon Controls */}
                              <div className="flex shrink-0 items-center gap-0.5 text-text-muted opacity-0 transition group-hover:opacity-100 group-focus-within:opacity-100">
                                <button
                                  type="button"
                                  disabled={globalIndex === 0}
                                  aria-label="Move beat up"
                                  title="Move beat up"
                                  onClick={() =>
                                    setDraft((prev) => ({
                                      ...prev,
                                      beats: reorderStoryBeats(prev.beats, globalIndex, globalIndex - 1),
                                    }))
                                  }
                                  className="rounded-md p-1.5 hover:bg-white/[0.08] hover:text-text-primary disabled:opacity-25 focus-visible:outline-2 focus-visible:outline-white"
                                >
                                  <ArrowUp className="size-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={globalIndex === draft.beats.length - 1}
                                  aria-label="Move beat down"
                                  title="Move beat down"
                                  onClick={() =>
                                    setDraft((prev) => ({
                                      ...prev,
                                      beats: reorderStoryBeats(prev.beats, globalIndex, globalIndex + 1),
                                    }))
                                  }
                                  className="rounded-md p-1.5 hover:bg-white/[0.08] hover:text-text-primary disabled:opacity-25 focus-visible:outline-2 focus-visible:outline-white"
                                >
                                  <ArrowDown className="size-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={uploadingBeatId === beat.id}
                                  aria-label="Replace beat image"
                                  title="Attach or replace image"
                                  onClick={() => {
                                    uploadTargetBeatId.current = beat.id;
                                    beatFileInputRef.current?.click();
                                  }}
                                  className="rounded-md p-1.5 hover:bg-white/[0.08] hover:text-text-primary focus-visible:outline-2 focus-visible:outline-white"
                                >
                                  <ImagePlus className="size-3.5" />
                                </button>
                                <button
                                  type="button"
                                  aria-label="Delete beat"
                                  title="Delete beat"
                                  onClick={() => removeBeat(beat.id)}
                                  className="rounded-md p-1.5 hover:bg-white/[0.08] hover:text-red-400 focus-visible:outline-2 focus-visible:outline-white"
                                >
                                  <Trash2 className="size-3.5" />
                                </button>
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    )}
                  </section>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
