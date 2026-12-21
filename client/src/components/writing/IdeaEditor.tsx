import React, { forwardRef, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight,
  Bold,
  Heading2,
  ImagePlus,
  Italic,
  List,
  Loader2,
  Quote,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import type { AspectRatio, FilmProject, VersionNode } from '../../types';
import { apiFetch, apiJson, projectRevision } from '../../services/api';
import { toast } from '../../services/toastService';
import { useHudDraft } from '../canvas/graph/HudDraftContext';
import { useSyncedDraft } from './useSyncedDraft';
import { mediaUrl } from '../timeline/productionAssembly';
import {
  collectIdeaAnswers,
  IdeaQuestionsCard,
  type IdeaAnswer,
  type IdeaQuestion,
} from '../idea/IdeaSharpenFlow';
import {
  GENRE_SUGGESTIONS,
  PACING_SUGGESTIONS,
  TONE_SUGGESTIONS,
} from '../canvas/hud/directionSuggestions';
import { MoodPicker, presetMoods } from '../ui/mood-picker';
import { visualLooks } from '../ui/look-picker';
import { textModelEngine, useAiAction } from '../ai/useAiAction';
import { AiActionButton } from '../ai/AiActionButton';

interface IdeaEditorProps {
  project: FilmProject;
  ideaNode?: VersionNode;
  treatmentNode?: VersionNode;
  onUpdateProject: (updated: FilmProject) => void;
  onEnsureIdeaNode: () => Promise<VersionNode | undefined>;
  onFlushSave: () => Promise<boolean>;
  onDevelopStory: (ideaNodeId: string) => Promise<void>;
  developingStory?: boolean;
  scrollTarget?: string | null;
  partnerPortalEl?: HTMLDivElement | null;
  onOpenPartnerPanel?: () => void;
}

interface IdeaDraftState {
  title: string;
  pitch: string;
  logLine: string;
  dramaticQuestion: string;
  notes: string;
  payoff: string;
  formatNotes: string;
}

function readIdeaDraft(project: FilmProject, node?: VersionNode): IdeaDraftState {
  const a = node?.artifacts ?? {};
  return {
    title: project.name || node?.title || '',
    pitch: a.pitch ?? node?.prompt ?? '',
    logLine: a.logLine ?? '',
    dramaticQuestion: a.dramaticQuestion ?? '',
    notes: a.notes ?? '',
    payoff: a.payoff ?? '',
    formatNotes: a.formatNotes ?? '',
  };
}

const AutoGrowTextarea = forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(function AutoGrowTextarea({ value, className = '', style, ...rest }, forwardedRef) {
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
});

export const IdeaEditor: React.FC<IdeaEditorProps> = ({
  project,
  ideaNode,
  treatmentNode,
  onUpdateProject,
  onEnsureIdeaNode,
  onFlushSave,
  onDevelopStory,
  developingStory = false,
  scrollTarget,
  partnerPortalEl,
  onOpenPartnerPanel,
}) => {
  const [draft, setDraft, { draftRef, draftSignature, isDirty, acceptSavedValue }] =
    useSyncedDraft(ideaNode?.id, readIdeaDraft(project, ideaNode), project.id);
  const projectRef = useRef(project);
  projectRef.current = project;
  const ideaNodeRef = useRef(ideaNode);
  ideaNodeRef.current = ideaNode;

  const [showSharpen, setShowSharpen] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);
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

  // Progressive Sharpen Q&A state
  const sharpenAction = useAiAction(project, 'idea.sharpen', onUpdateProject);
  const activeEngine = textModelEngine(sharpenAction.model?.id);
  const [questions, setQuestions] = useState<IdeaQuestion[]>([]);
  const [questionIndex, setQuestionIndex] = useState(0);
  const [loadingQuestions, setLoadingQuestions] = useState(false);
  const [loadingNextQuestion, setLoadingNextQuestion] = useState(false);
  const [synthesizing, setSynthesizing] = useState(false);
  const [sharpenError, setSharpenError] = useState('');
  const [sharpenPreview, setSharpenPreview] = useState<{
    pitch?: string;
    logLine?: string;
    dramaticQuestion?: string;
    payoff?: string;
  } | null>(null);

  const pitchRef = useRef<HTMLTextAreaElement>(null);
  const notesRef = useRef<HTMLTextAreaElement>(null);
  const activeFieldRef = useRef<'pitch' | 'notes'>('pitch');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const sharpenSelectedRef = useRef<Record<number, string>>({});
  const sharpenCustomRef = useRef<Record<number, string>>({});
  const portalFocusRef = useRef<HTMLDivElement>(null);

  const titleSectionRef = useRef<HTMLDivElement>(null);
  const premiseSectionRef = useRef<HTMLDivElement>(null);
  const sharpenSectionRef = useRef<HTMLDivElement>(null);
  const formatSectionRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showOnboarding) return;
    requestAnimationFrame(() => {
      formatSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }, [showOnboarding]);

  useEffect(() => {
    if (!scrollTarget) return;
    if (scrollTarget === 'sharpen') setShowSharpen(true);
    if (scrollTarget === 'format') setShowOnboarding(true);
    const map: Record<string, React.RefObject<HTMLDivElement | null>> = {
      title: titleSectionRef,
      premise: premiseSectionRef,
      sharpen: sharpenSectionRef,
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
              logLine: snapshot.logLine,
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

  const applyFormat = (kind: 'bold' | 'italic' | 'heading' | 'bullet' | 'quote') => {
    const field = activeFieldRef.current;
    const el = field === 'notes' ? notesRef.current : pitchRef.current;
    const value = draft[field];
    if (!el) return;

    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const selected = value.slice(start, end);

    let replacement = selected;
    if (kind === 'bold') replacement = `**${selected || 'bold text'}**`;
    else if (kind === 'italic') replacement = `*${selected || 'italic text'}*`;
    else if (kind === 'heading') replacement = `\n## ${selected || 'Section'}\n`;
    else if (kind === 'bullet') replacement = `\n- ${selected || 'Note'}`;
    else if (kind === 'quote') replacement = `\n> ${selected || 'Quote'}`;

    const next = value.slice(0, start) + replacement + value.slice(end);
    setDraft((prev) => ({ ...prev, [field]: next }));
    requestAnimationFrame(() => {
      el.focus();
      const cursor = start + replacement.length;
      el.setSelectionRange(cursor, cursor);
    });
  };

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

  const startSharpen = async () => {
    if (!sharpenAction.ready || !activeEngine) {
      toast.error(sharpenAction.unavailableReason || 'Choose a text model first.');
      return;
    }
    const rawIdea = draft.pitch.trim() || draft.logLine.trim() || draft.notes.trim() || draft.title.trim();
    if (!rawIdea) {
      toast.error('Write a brief premise first.');
      return;
    }
    setShowSharpen(true);
    onOpenPartnerPanel?.();
    setSharpenError('');
    setSharpenPreview(null);
    sharpenSelectedRef.current = {};
    sharpenCustomRef.current = {};
    setLoadingQuestions(true);
    try {
      const res = await apiJson<{ success: boolean; result?: { question?: IdeaQuestion; done?: boolean }; error?: string }>(
        '/api/skills/execute',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            skillId: 'skill-idea-sharpen',
            projectId: project.id,
            modelEngine: activeEngine,
            modelName: sharpenAction.model?.modelName,
            input: {
              mode: 'next_question',
              rawIdea,
              genre: project.projectIntent?.genre,
              targetDurationSec: project.targetDurationSec,
              answers: [],
              maxQuestions: 4,
            },
          }),
        },
      );
      if (res.result?.question) {
        setQuestions([res.result.question]);
        setQuestionIndex(0);
        requestAnimationFrame(() => portalFocusRef.current?.focus());
      } else {
        setSharpenError(res.error || 'No questions returned.');
      }
    } catch (err) {
      setSharpenError(err instanceof Error ? err.message : 'Failed to start sharpen flow');
    } finally {
      setLoadingQuestions(false);
    }
  };

  const requestNextQuestion = async (answersSoFar: IdeaAnswer[], fromIndex: number): Promise<'next' | 'done' | 'error'> => {
    if (!activeEngine) return 'error';
    const rawIdea = draft.pitch.trim() || draft.logLine.trim() || draft.notes.trim() || draft.title.trim();
    setLoadingNextQuestion(true);
    setSharpenError('');
    try {
      const res = await apiJson<{ success: boolean; result?: { question?: IdeaQuestion; done?: boolean } }>(
        '/api/skills/execute',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            skillId: 'skill-idea-sharpen',
            projectId: project.id,
            modelEngine: activeEngine,
            modelName: sharpenAction.model?.modelName,
            input: {
              mode: 'next_question',
              rawIdea,
              genre: project.projectIntent?.genre,
              targetDurationSec: project.targetDurationSec,
              answers: answersSoFar,
              maxQuestions: 4,
            },
          }),
        },
      );
      if (res.result?.done || !res.result?.question) return 'done';
      setQuestions((prev) => [...prev.slice(0, fromIndex + 1), res.result!.question!]);
      return 'next';
    } catch (err) {
      setSharpenError(err instanceof Error ? err.message : 'Failed to load next question');
      return 'error';
    } finally {
      setLoadingNextQuestion(false);
    }
  };

  const synthesizeSharpen = async (answers: IdeaAnswer[]) => {
    if (!activeEngine) return;
    const rawIdea = draft.pitch.trim() || draft.logLine.trim() || draft.notes.trim() || draft.title.trim();
    setSynthesizing(true);
    setSharpenError('');
    try {
      const res = await apiJson<{
        success: boolean;
        result?: {
          idea?: {
            pitch?: string;
            logLine?: string;
            dramaticQuestion?: string;
            payoff?: string;
          };
        };
        error?: string;
      }>('/api/skills/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          skillId: 'skill-idea-sharpen',
          projectId: project.id,
          modelEngine: activeEngine,
          modelName: sharpenAction.model?.modelName,
          input: {
            mode: 'synthesize',
            rawIdea,
            genre: project.projectIntent?.genre,
            targetDurationSec: project.targetDurationSec,
            answers,
          },
        }),
      });
      if (res.result?.idea) {
        setSharpenPreview(res.result.idea);
      } else {
        setSharpenError(res.error || 'Could not synthesize sharpened idea.');
      }
    } catch (err) {
      setSharpenError(err instanceof Error ? err.message : 'Failed to synthesize sharpened idea');
    } finally {
      setSynthesizing(false);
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
      const res = await apiJson<{ success: boolean; project: FilmProject }>(
        `/api/projects/${latest.id}`,
        {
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
        },
      );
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
      {/* Quiet Secondary Action Bar */}
      <div
        data-art-exclusion
        className="mx-auto flex w-full max-w-[840px] flex-wrap items-center justify-between gap-3 px-6 pt-4 pb-2 sm:px-8"
      >
        <div className="flex flex-wrap items-center gap-1" role="toolbar" aria-label="Idea formatting and tools">
          <button
            type="button"
            onClick={() => setShowOnboarding((v) => !v)}
            aria-expanded={showOnboarding}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition focus-visible:outline-2 focus-visible:outline-white ${
              showOnboarding
                ? 'bg-white/[0.1] text-text-primary'
                : 'text-text-muted hover:bg-white/[0.06] hover:text-text-primary'
            }`}
          >
            <SlidersHorizontal className="size-3.5" />
            <span>Format &amp; Mood</span>
          </button>

          <button
            type="button"
            disabled={uploadingCover}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs text-text-muted transition hover:bg-white/[0.06] hover:text-text-primary focus-visible:outline-2 focus-visible:outline-white"
          >
            {uploadingCover ? <Loader2 className="size-3.5 animate-spin" /> : <ImagePlus className="size-3.5" />}
            <span>{coverRelative ? 'Replace cover' : 'Cover'}</span>
          </button>

          <div className="mx-1 hidden h-4 w-px bg-subtle sm:block" aria-hidden="true" />

          <div className="hidden items-center gap-0.5 sm:flex">
            {(
              [
                { id: 'bold', label: 'Bold', Icon: Bold },
                { id: 'italic', label: 'Italic', Icon: Italic },
                { id: 'heading', label: 'Heading', Icon: Heading2 },
                { id: 'bullet', label: 'Bullet list', Icon: List },
                { id: 'quote', label: 'Blockquote', Icon: Quote },
              ] as const
            ).map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                aria-label={label}
                title={label}
                onClick={() => applyFormat(id)}
                className="flex size-7 items-center justify-center rounded-md text-text-muted transition hover:bg-white/[0.06] hover:text-text-primary focus-visible:outline-2 focus-visible:outline-white"
              >
                <Icon className="size-3.5" />
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          disabled={developingStory}
          onClick={async () => {
            const ok = await onFlushSave();
            if (!ok) return;
            const ensured = ideaNodeRef.current ?? (await onEnsureIdeaNode());
            if (ensured) await onDevelopStory(ensured.id);
          }}
          className="inline-flex h-9 items-center gap-2 rounded-full bg-text-primary px-4 text-xs font-semibold text-[var(--bg-app)] transition hover:opacity-90 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          {developingStory ? (
            <>
              <Loader2 className="size-3.5 animate-spin" />
              <span>Developing…</span>
            </>
          ) : (
            <>
              <span>Develop story</span>
              <ArrowRight className="size-3.5" />
            </>
          )}
        </button>
      </div>

      {/* Document Body */}
      <div className="min-h-0 flex-1 overflow-y-auto px-6 pt-4 pb-12 sm:px-8">
        <div data-art-exclusion className="mx-auto w-full max-w-[840px] space-y-10">
          {/* Project Title */}
          <div ref={titleSectionRef} className="space-y-5">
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

          {/* Premise on Wide Framed Canvas with Contextual Ask Questions */}
          <div
            ref={premiseSectionRef}
            className="rounded-dialog border border-subtle bg-surface p-5 sm:p-7 space-y-4"
          >
            <div className="flex items-center justify-between gap-3">
              <label
                htmlFor="write-idea-premise"
                className="text-sm font-medium text-text-muted"
              >
                Premise
              </label>
              <AiActionButton
                action={sharpenAction}
                label={questions.length > 0 ? 'Restart Q&A' : 'Ask questions'}
                busyLabel="Thinking…"
                busy={loadingQuestions}
                size="sm"
                onClick={() => {
                  setShowSharpen(true);
                  void startSharpen();
                }}
              />
            </div>

            <AutoGrowTextarea
              id="write-idea-premise"
              ref={pitchRef}
              rows={3}
              value={draft.pitch}
              onFocus={() => { activeFieldRef.current = 'pitch'; }}
              onChange={(e) => setDraft((prev) => ({ ...prev, pitch: e.target.value }))}
              placeholder="A story, a scene, a character. What do you have in mind?"
              className="w-full bg-transparent text-[20px] leading-[1.6] text-text-primary placeholder:text-text-muted/55 focus:outline-none sm:text-[22px]"
            />
          </div>

          {/* Well-spaced Logline, What if, and Notes */}
          <div className="space-y-9">
            <div className="space-y-2">
              <label
                htmlFor="write-idea-logline"
                className="block text-sm font-medium text-text-muted"
              >
                Logline
              </label>
              <AutoGrowTextarea
                id="write-idea-logline"
                rows={1}
                value={draft.logLine}
                onChange={(e) => setDraft((prev) => ({ ...prev, logLine: e.target.value }))}
                placeholder="One-sentence summary of protagonist, conflict, and stakes…"
                className="w-full bg-transparent text-[19px] leading-[1.6] text-text-primary placeholder:text-text-muted/50 focus:outline-none sm:text-[20px]"
              />
            </div>

            <div className="space-y-2">
              <label
                htmlFor="write-idea-whatif"
                className="block text-sm font-medium text-text-muted"
              >
                What if
              </label>
              <AutoGrowTextarea
                id="write-idea-whatif"
                rows={1}
                value={draft.dramaticQuestion}
                onChange={(e) => setDraft((prev) => ({ ...prev, dramaticQuestion: e.target.value }))}
                placeholder="What central tension or question drives the story?"
                className="w-full bg-transparent text-[19px] leading-[1.6] text-text-primary placeholder:text-text-muted/50 focus:outline-none sm:text-[20px]"
              />
            </div>

            <div className="space-y-2">
              <label
                htmlFor="write-idea-notes"
                className="block text-sm font-medium text-text-muted"
              >
                Notes
              </label>
              <AutoGrowTextarea
                id="write-idea-notes"
                ref={notesRef}
                rows={3}
                value={draft.notes}
                onFocus={() => { activeFieldRef.current = 'notes'; }}
                onChange={(e) => setDraft((prev) => ({ ...prev, notes: e.target.value }))}
                placeholder="Character fragments, visual motifs, or freeform notes…"
                className="w-full bg-transparent text-[19px] leading-[1.6] text-text-primary placeholder:text-text-muted/50 focus:outline-none sm:text-[20px]"
              />
            </div>

            <details className="group pt-2">
              <summary className="cursor-pointer select-none text-sm text-text-muted transition hover:text-text-primary focus-visible:outline-2 focus-visible:outline-white">
                Payoff &amp; format notes
              </summary>
              <div className="mt-5 grid gap-6 sm:grid-cols-2">
                <div className="space-y-2">
                  <label
                    htmlFor="write-idea-payoff"
                    className="block text-sm font-medium text-text-muted"
                  >
                    Ending payoff
                  </label>
                  <AutoGrowTextarea
                    id="write-idea-payoff"
                    rows={1}
                    value={draft.payoff}
                    onChange={(e) => setDraft((prev) => ({ ...prev, payoff: e.target.value }))}
                    placeholder="How does it resolve?"
                    className="w-full bg-transparent text-[19px] leading-[1.6] text-text-primary placeholder:text-text-muted/50 focus:outline-none"
                  />
                </div>
                <div className="space-y-2">
                  <label
                    htmlFor="write-idea-format-notes"
                    className="block text-sm font-medium text-text-muted"
                  >
                    Format notes
                  </label>
                  <AutoGrowTextarea
                    id="write-idea-format-notes"
                    rows={1}
                    value={draft.formatNotes}
                    onChange={(e) => setDraft((prev) => ({ ...prev, formatNotes: e.target.value }))}
                    placeholder="e.g. Single-location chamber piece, 60s"
                    className="w-full bg-transparent text-[19px] leading-[1.6] text-text-primary placeholder:text-text-muted/50 focus:outline-none"
                  />
                </div>
              </div>
            </details>
          </div>

          {showSharpen && !partnerPortalEl && (questions.length > 0 || sharpenError || sharpenPreview) && (
            <div ref={sharpenSectionRef} className="text-xs text-text-muted">
              Guided questions are shown below while the Writing Partner is collapsed.
            </div>
          )}

          {/* Guided Questions & Synthesis Preview (portaled into Writing Partner when expanded) */}
          {(questions.length > 0 || loadingQuestions || synthesizing || sharpenError || sharpenPreview) && (() => {
            const guidedContent = (
              <div
                ref={portalFocusRef}
                tabIndex={-1}
                aria-label="Idea guided questions"
                className="space-y-3 rounded-xl border border-subtle bg-card p-3.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-text-muted">
                    Guided questions
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setQuestions([]);
                      setSharpenPreview(null);
                      setSharpenError('');
                      sharpenSelectedRef.current = {};
                      sharpenCustomRef.current = {};
                    }}
                    className="rounded px-1.5 py-0.5 text-xs text-text-muted hover:text-text-primary focus-visible:outline-2 focus-visible:outline-white"
                  >
                    Close
                  </button>
                </div>

                {loadingQuestions && questions.length === 0 && (
                  <div className="flex items-center gap-2 text-xs text-text-muted">
                    <Loader2 className="size-3.5 animate-spin" />
                    <span>Preparing first question…</span>
                  </div>
                )}

                {questions.length > 0 && (
                  <IdeaQuestionsCard
                    compact
                    rawIdea={draft.pitch}
                    questions={questions}
                    currentIndex={questionIndex}
                    onIndexChange={setQuestionIndex}
                    isLoadingNext={loadingNextQuestion}
                    isSynthesizing={synthesizing}
                    error={sharpenError}
                    onAnswersStateChange={(sel, cust) => {
                      sharpenSelectedRef.current = sel;
                      sharpenCustomRef.current = cust;
                    }}
                    onRequestNextQuestion={requestNextQuestion}
                    onTruncateAfter={(idx) => setQuestions((prev) => prev.slice(0, idx + 1))}
                    onComplete={(answers) => void synthesizeSharpen(answers)}
                    onSkipRemaining={() => {
                      const partial = collectIdeaAnswers(
                        questions,
                        sharpenSelectedRef.current,
                        sharpenCustomRef.current,
                        true,
                      );
                      void synthesizeSharpen(partial);
                    }}
                    onCancel={() => {
                      setQuestions([]);
                      setSharpenPreview(null);
                      sharpenSelectedRef.current = {};
                      sharpenCustomRef.current = {};
                    }}
                  />
                )}

                {sharpenError && !questions.length && (
                  <p role="alert" className="text-xs text-red-400">
                    {sharpenError}
                  </p>
                )}

                {sharpenPreview && (
                  <div className="space-y-3 rounded-xl border border-subtle bg-surface p-3.5">
                    <div className="text-xs font-semibold text-text-primary">Suggested refinement</div>
                    {sharpenPreview.pitch && (
                      <p className="text-xs text-text-muted">
                        <span className="font-medium text-text-primary">Premise: </span>
                        {sharpenPreview.pitch}
                      </p>
                    )}
                    {sharpenPreview.logLine && (
                      <p className="text-xs text-text-muted">
                        <span className="font-medium text-text-primary">Logline: </span>
                        {sharpenPreview.logLine}
                      </p>
                    )}
                    {sharpenPreview.dramaticQuestion && (
                      <p className="text-xs text-text-muted">
                        <span className="font-medium text-text-primary">What if: </span>
                        {sharpenPreview.dramaticQuestion}
                      </p>
                    )}
                    {sharpenPreview.payoff && (
                      <p className="text-xs text-text-muted">
                        <span className="font-medium text-text-primary">Payoff: </span>
                        {sharpenPreview.payoff}
                      </p>
                    )}
                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setSharpenPreview(null)}
                        className="rounded-lg px-2.5 py-1 text-xs text-text-muted hover:text-text-primary focus-visible:outline-2 focus-visible:outline-white"
                      >
                        Dismiss
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDraft((prev) => ({
                            ...prev,
                            ...(sharpenPreview.pitch ? { pitch: sharpenPreview.pitch } : {}),
                            ...(sharpenPreview.logLine ? { logLine: sharpenPreview.logLine } : {}),
                            ...(sharpenPreview.dramaticQuestion ? { dramaticQuestion: sharpenPreview.dramaticQuestion } : {}),
                            ...(sharpenPreview.payoff ? { payoff: sharpenPreview.payoff } : {}),
                          }));
                          setSharpenPreview(null);
                        }}
                        className="rounded-lg bg-text-primary px-3 py-1 text-xs font-medium text-[var(--bg-app)] hover:opacity-90 focus-visible:outline-2 focus-visible:outline-white"
                      >
                        Apply to Idea
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
            return partnerPortalEl ? createPortal(guidedContent, partnerPortalEl) : guidedContent;
          })()}

          {/* Optional Format, Mood & Direction */}
          {showOnboarding && (
            <div
              ref={formatSectionRef}
              className="rounded-dialog border border-subtle bg-surface p-6 space-y-8"
            >
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-medium text-text-primary">Format &amp; Mood</h2>
                  <p className="text-xs text-text-muted">
                    Optional settings for aspect ratio, mood, and visual direction.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowOnboarding(false)}
                  className="rounded-lg px-2.5 py-1 text-xs text-text-muted hover:bg-white/[0.06] hover:text-text-primary focus-visible:outline-2 focus-visible:outline-white"
                >
                  Done
                </button>
              </div>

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
                    onChange={(e) => void updateProjectSettings({ aspectRatio: e.target.value as AspectRatio })}
                    className="w-full rounded-lg border border-subtle bg-card px-3 py-2 text-xs text-text-primary focus:border-focus focus:outline-none"
                  >
                    {(['16:9', '9:16', '1:1', '2.39:1', '4:3'] as const).map((ratio) => (
                      <option key={ratio} value={ratio}>{ratio}</option>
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
                <div className="text-xs font-medium text-text-muted">
                  Direction
                </div>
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
  );
};
