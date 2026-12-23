import { FIELD_LABEL } from './pageGrid';
import { MarkdownEditor, focusField } from '../ui/markdown-editor';
import { BriefSentence, useBriefSave } from './BriefSentence';
import { withAnswers } from '../../../../server/src/domain/idea';
import { effectiveBrief } from '../../../../server/src/domain/creativeBrief';
import React, { forwardRef, lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import type { FilmProject, VersionNode } from '../../types';
import { apiFetch, apiJson, projectRevision } from '../../services/api';
import { toast } from '../../services/toastService';
import { useHudDraft } from '../canvas/graph/HudDraftContext';
import { useSyncedDraft } from './useSyncedDraft';
import { mediaUrl } from '../timeline/productionAssembly';
import { IdeaAnswers } from './IdeaAnswers';
import { useIdeaQuestions } from './useIdeaQuestions';
import { premiseMoved } from './reviseIdeaAnswer';
import { useIdeaLayout, useIdeaQuestionsLayout, type IdeaQuestionsLayout } from './useIdeaLayout';
import type { IdeaTurn } from '../../../../server/src/domain/writing';
import { IdeaCover } from './IdeaCover';

interface IdeaEditorProps {
  project: FilmProject;
  ideaNode?: VersionNode;
  privateStoryId?: string;
  onUpdateProject: (updated: FilmProject) => void;
  onEnsureIdeaNode: () => Promise<VersionNode | undefined>;
  onFlushSave: () => Promise<boolean>;
  /** Follows the premise as it is written, before it is saved. */
  onTyped?: (text: string) => void;
}

interface IdeaDraftState {
  title: string;
  pitch: string;
  ideaTurns: IdeaTurn[];
  answersPremise: string;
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
    answersPremise: a.answersPremise ?? '',
    pitch: a.pitch ?? node?.prompt ?? '',
    dramaticQuestion: a.dramaticQuestion ?? '',
    notes: a.notes ?? '',
    payoff: a.payoff ?? '',
    formatNotes: a.formatNotes ?? '',
  };
}

export const AutoGrowTextarea = forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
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
      const el = localRef.current;
      if (!el) return;
      let width = el.clientWidth;
      const observer = new ResizeObserver(() => {
        if (el.clientWidth === width) return;
        width = el.clientWidth;
        el.style.height = 'auto';
        el.style.height = `${el.scrollHeight}px`;
      });
      observer.observe(el);
      return () => observer.disconnect();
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

// Vite drops this import from a build, and Leva with it.
const IdeaLayoutPanel = import.meta.env.DEV && import.meta.env.VITE_LAYOUT_PANEL !== 'off'
  ? lazy(() => import('./IdeaLayoutPanel'))
  : null;

export const IdeaEditor: React.FC<IdeaEditorProps> = ({
  project,
  ideaNode,
  privateStoryId,
  onUpdateProject,
  onEnsureIdeaNode,
  onFlushSave,
  onTyped,
}) => {
  const [draft, setDraft, { draftRef, draftSignature, isDirty, acceptSavedValue }] = useSyncedDraft(
    ideaNode?.id,
    readIdeaDraft(project, ideaNode),
    project.id,
  );
  useEffect(() => onTyped?.(withAnswers(draft.pitch, draft.ideaTurns)), [draft.pitch, draft.ideaTurns, onTyped]);
  const projectRef = useRef(project);
  projectRef.current = project;
  const ideaNodeRef = useRef(ideaNode);
  ideaNodeRef.current = ideaNode;

  const [layout, setLayout] = useIdeaLayout();
  const [questionsLayout, setQuestionsLayout] = useIdeaQuestionsLayout();
  const brief = effectiveBrief(project, ideaNode);
  const [showContext, setShowContext] = useState(false);

  useEffect(() => {
    setShowContext(false);
  }, [privateStoryId, ideaNode?.id]);
  const [savingCover, setSavingCover] = useState(false);

  const briefSave = useBriefSave(project, ideaNode, onEnsureIdeaNode, onUpdateProject);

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
            // The server merges these in, so a cover changed meanwhile is left alone.
            artifacts: {
              pitch: snapshot.pitch,
              ideaTurns: snapshot.ideaTurns,
              answersPremise: snapshot.answersPremise,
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

  /** A cover is a picture or a colour; `null` clears the other one. */
  const saveCover = async (cover: { coverImageUrl: string | null; coverColor: string | null }) => {
    const targetNode = ideaNodeRef.current ?? (await onEnsureIdeaNode());
    if (!targetNode) return;
    const res = await apiJson<{ success: boolean; project: FilmProject }>(
      `/api/projects/${projectRef.current.id}/nodes/${targetNode.id}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ artifacts: cover }),
      },
    );
    if (res.project) onUpdateProject(res.project);
  };

  const changeCover = async (change: () => Promise<void>, failure: string) => {
    setSavingCover(true);
    try {
      await change();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : failure);
    } finally {
      setSavingCover(false);
    }
  };

  const uploadCover = async (file: File) => {
    await onFlushSave();
    const targetNode = ideaNodeRef.current ?? (await onEnsureIdeaNode());
    if (!targetNode) return;
    const query = new URLSearchParams({ filename: file.name, start: '0', duration: '1' });
    const uploadRes = await apiFetch(
      `/api/projects/${projectRef.current.id}/nodes/${targetNode.id}/media?${query}`,
      { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file },
    );
    const uploadData = await uploadRes.json();
    const relative = uploadData?.node?.artifacts?.mediaUrl;
    if (!uploadRes.ok || !relative) throw new Error(uploadData?.error || 'Could not upload cover image');
    await saveCover({ coverImageUrl: relative, coverColor: null });
  };

  const coverRelative = ideaNode?.artifacts?.coverImageUrl;

  const cover = {
    layout,
    title: draft.title,
    imageUrl: coverRelative ? mediaUrl(project.id, coverRelative) : undefined,
    colorId: ideaNode?.artifacts?.coverColor,
    busy: savingCover,
    onUpload: (file: File) => void changeCover(() => uploadCover(file), 'Cover upload failed'),
    onPickColor: (id: string) => void changeCover(() => saveCover({ coverImageUrl: null, coverColor: id }), 'Could not change the cover'),
    onRemove: () => void changeCover(() => saveCover({ coverImageUrl: null, coverColor: null }), 'Could not remove the cover'),
  };
  const heading = (
    <div className="space-y-2">
      <label htmlFor="write-idea-title" className="sr-only">Project title</label>
      <AutoGrowTextarea
        id="write-idea-title"
        rows={1}
        value={draft.title}
        onChange={(e) => setDraft((prev) => ({ ...prev, title: e.target.value }))}
        placeholder="Untitled Film"
        className="block w-full rounded-lg bg-transparent text-film font-semibold tracking-[-0.035em] text-text-primary placeholder:text-text-muted/50 focus:outline-none"
      />
      <BriefSentence key={briefSave.key} label="Creative brief" value={ideaNode?.creativeBrief ?? {}} onSave={briefSave.onSave} />
    </div>
  );
  const premise = (
          <div>
            <span aria-hidden="true" onClick={focusField('write-idea-premise')} className={FIELD_LABEL}>Premise</span>
            <MarkdownEditor
              id="write-idea-premise"
              label="Premise"
              rows={questionsLayout === 'prose' && draft.ideaTurns.some((turn) => turn.answer) ? 1 : 3}
              value={draft.pitch}
              onChange={(pitch) => setDraft((prev) => ({ ...prev, pitch }))}
              placeholder="A story, a scene, a character. What do you have in mind?"
              className="text-writing text-text-primary"
            />
          </div>
  );
  const extraContext = showContext || draft.notes || draft.formatNotes ? (
                <div>
                  <span aria-hidden="true" onClick={focusField('write-idea-notes')} className={FIELD_LABEL}>Additional context</span>
                  <MarkdownEditor
                    id="write-idea-notes"
                    label="Additional context"
                    placeholder="Character details, references, creative constraints…"
                    className="text-writing"
                    value={[draft.notes, draft.formatNotes].filter(Boolean).join('\n\n')}
                    onFocus={() => setShowContext(true)}
                    onChange={(notes) => setDraft((prev) => ({ ...prev, notes, formatNotes: '' }))}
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
              );
  const questions = (
            <IdeaQuestionsPanel
              key={privateStoryId ?? 'active'}
              layout={questionsLayout}
              project={project}
              onUpdateProject={onUpdateProject}
              premise={draft.pitch}
              turns={draft.ideaTurns}
              context={JSON.stringify({
                notes: draft.notes,
                constraints: draft.formatNotes,
                possibility: draft.dramaticQuestion,
                creativeBrief: brief,
              })}
              onChange={(ideaTurns) => setDraft((prev) => ({
                ...prev,
                ideaTurns,
                // The first answer is given to the premise as it stands. Later ones don't vouch for earlier ones.
                answersPremise: prev.ideaTurns.some((turn) => turn.answer) ? prev.answersPremise : prev.pitch,
              }))}
              premiseChanged={premiseMoved(draft.pitch, draft.answersPremise, draft.ideaTurns)}
              onKeepAll={() => setDraft((prev) => ({
                ...prev,
                answersPremise: prev.pitch,
                ideaTurns: prev.ideaTurns.map((turn) => ({ ...turn, review: undefined })),
              }))}
            />
  );
  return (
    <div data-writing-editor="idea" className="pb-12 text-text-primary">
      {IdeaLayoutPanel && <Suspense fallback={null}><IdeaLayoutPanel layout={layout} onChange={setLayout} questions={questionsLayout} onQuestionsChange={setQuestionsLayout} /></Suspense>}
      {layout === 'card' ? (
        <div data-art-exclusion className="space-y-8">
          <IdeaCover {...cover}>
            <div className="[@container_(min-width:860px)]:max-w-[62%]">{heading}</div>
          </IdeaCover>
          <div className="flex flex-col gap-8 [@container_(min-width:860px)]:flex-row [@container_(min-width:860px)]:items-start [@container_(min-width:860px)]:gap-14">
            <div className="min-w-0 space-y-6 [@container_(min-width:860px)]:flex-[1.35]">
              {premise}
              <div className="border-t border-subtle pt-4">{extraContext}</div>
            </div>
            <div className="min-w-0 [@container_(min-width:860px)]:flex-1">{questions}</div>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-8 [@container_(min-width:860px)]:flex-row [@container_(min-width:860px)]:gap-[clamp(28px,4.6cqi,52px)]">
          <IdeaCover {...cover} />
          <div data-art-exclusion className="min-w-0 max-w-[820px] flex-1 space-y-7">
            {heading}
            {premise}
            {questions}
            {extraContext}
          </div>
        </div>
      )}
    </div>
  );
};

function IdeaQuestionsPanel({ layout, premiseChanged, onKeepAll, ...options }: Parameters<typeof useIdeaQuestions>[0] & {
  layout: IdeaQuestionsLayout;
  premiseChanged: boolean;
  onKeepAll: () => void;
}) {
  const questions = useIdeaQuestions(options);
  return (
    <IdeaAnswers
      layout={layout}
      questions={questions}
      canAsk={Boolean(options.premise.trim())}
      premiseChanged={premiseChanged}
      onKeepAll={onKeepAll}
    />
  );
}
