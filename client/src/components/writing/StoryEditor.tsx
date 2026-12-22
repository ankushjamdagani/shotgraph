import { EDITABLE_WORD, useBriefSave } from './BriefSentence';
import { StoryBriefLine } from './StoryBriefLine';
import { resolveAncestorIdea } from '../../../../server/src/domain/idea';
import { STORY_STRUCTURE_LABELS, type StoryStructure } from '../../../../server/src/domain/story';
import { MarkdownEditor, focusField } from '../ui/markdown-editor';
import { FIELD_LABEL, PAGE_FLUSH } from './pageGrid';
import { effectiveBrief } from '../../../../server/src/domain/creativeBrief';
import React, { useEffect, useRef } from 'react';
import type { FilmProject, VersionNode } from '../../types';
import { apiJson } from '../../services/api';
import { toast } from '../../services/toastService';
import { useHudDraft } from '../canvas/graph/HudDraftContext';
import { useSyncedDraft } from './useSyncedDraft';
import { WritingChoices } from './WritingChoices';

interface StoryEditorProps {
  project: FilmProject;
  storyNode?: VersionNode;
  ideaNode?: VersionNode;
  onUpdateProject: (updated: FilmProject) => void;
  onEnsureStoryNode: () => Promise<VersionNode | undefined>;
  /** Follows the synopsis as it is written, before it is saved. */
  onTyped?: (text: string) => void;
}

interface StoryDraftState {
  structure: StoryStructure;
  title: string;
  angle: string;
  synopsis: string;
  payoff: string;
}

function readStoryDraft(node?: VersionNode, legacyPayoff?: string): StoryDraftState {
  const a = node?.artifacts ?? {};
  return {
    structure: a.structure ?? 'three_act',
    title: node?.title ?? '',
    angle: a.angle ?? '',
    synopsis: a.synopsis ?? a.textContent ?? '',
    payoff: a.payoff ?? legacyPayoff ?? '',
  };
}

export const StoryEditor: React.FC<StoryEditorProps> = ({
  project,
  storyNode,
  ideaNode,
  onUpdateProject,
  onEnsureStoryNode,
  onTyped,
}) => {
  const [draft, setDraft, { draftRef, draftSignature, isDirty, acceptSavedValue }] = useSyncedDraft(
    storyNode?.id,
    readStoryDraft(storyNode, ideaNode?.artifacts.payoff),
    project.id,
  );
  useEffect(() => onTyped?.(draft.synopsis), [draft.synopsis, onTyped]);
  const projectRef = useRef(project);
  projectRef.current = project;
  const { structure } = draft;
  const idea = resolveAncestorIdea(project, storyNode) ?? ideaNode;
  const briefSave = useBriefSave(project, storyNode, onEnsureStoryNode, onUpdateProject);
  const brief = effectiveBrief(project, storyNode ?? ideaNode);
  const storyNodeRef = useRef(storyNode);
  storyNodeRef.current = storyNode;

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
              structure: snapshot.structure,
              angle: snapshot.angle,
              synopsis: snapshot.synopsis,
              payoff: snapshot.payoff,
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

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-transparent text-text-primary">
      {/* Main Content */}
      <div className={`${PAGE_FLUSH} pt-5 pb-12`}>
        <div
          data-art-exclusion
          data-writing-editor="story"
          className="group/doc relative w-full space-y-8"
        >
          {/* Story Title */}
          <div className="flex items-center gap-3">
            <label htmlFor="write-story-title" className="sr-only">
              Story title
            </label>
            <input
              id="write-story-title"
              type="text"
              value={draft.title}
              onChange={(e) => setDraft((prev) => ({ ...prev, title: e.target.value }))}
              placeholder="Untitled Story"
              className="min-w-0 flex-1 bg-transparent text-3xl font-semibold tracking-tight text-text-primary placeholder:text-text-muted/50 focus:outline-none sm:text-4xl"
            />
          </div>

          <div className="space-y-2">
            <StoryBriefLine key={briefSave.key} idea={idea?.creativeBrief ?? {}} own={storyNode?.creativeBrief ?? {}} onSave={briefSave.onSave} />
            <div className="text-[22px] text-text-muted">
              <label htmlFor="write-story-structure" className="sr-only">Structure</label>
              Told in{' '}
              <select id="write-story-structure" value={structure}
                className={`${EDITABLE_WORD} [field-sizing:content] cursor-pointer appearance-none text-text-primary`}
                onChange={event => {
                  const next = event.target.value as StoryStructure;
                  setDraft(prev => ({ ...prev, structure: next }));
                }}>
                {Object.entries(STORY_STRUCTURE_LABELS).map(([key, name]) => (
                  <option key={key} value={key} className="bg-card">{key === 'three_act' ? 'three acts' : name.toLowerCase()}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="space-y-9 pt-2">
            <div>
              <span aria-hidden="true" onClick={focusField('write-story-synopsis')} className={FIELD_LABEL}>Synopsis</span>
              <MarkdownEditor
                id="write-story-synopsis"
                label="Synopsis"
                rows={3}
                value={draft.synopsis}
                onChange={(synopsis) => setDraft((prev) => ({ ...prev, synopsis }))}
                placeholder="Describe what happens from beginning to end…"
                className="text-[19px] leading-[1.6] text-text-primary sm:text-[20px]"
              />
            </div>
            <div>
              <span aria-hidden="true" onClick={focusField('write-story-angle')} className={FIELD_LABEL}>Creative angle</span>
              <MarkdownEditor
                id="write-story-angle"
                label="Creative angle"
                rows={1}
                value={draft.angle}
                onChange={(angle) => setDraft((prev) => ({ ...prev, angle }))}
                placeholder="What makes this story direction distinct?"
                className="text-[19px] leading-[1.6] text-text-primary sm:text-[20px]"
              />
            </div>
            <div>
              <span aria-hidden="true" onClick={focusField('write-story-payoff')} className={FIELD_LABEL}>Ending payoff</span>
              <MarkdownEditor
                id="write-story-payoff"
                label="Ending payoff"
                rows={1}
                value={draft.payoff}
                onChange={(payoff) => setDraft((prev) => ({ ...prev, payoff }))}
                placeholder="How does the final image or reveal land?"
                className="text-[19px] leading-[1.6] text-text-primary sm:text-[20px]"
              />
            </div>
          </div>
          {/* An ending needs a story to end. */}
          {draft.synopsis.trim() && <WritingChoices
            project={project}
            field="payoff"
            label="Suggest endings"
            context={JSON.stringify({
              creativeBrief: brief,
              structure,
              premise: ideaNode?.artifacts.pitch?.slice(0, 3000),
              context: [ideaNode?.artifacts.notes, ideaNode?.artifacts.formatNotes]
                .filter(Boolean)
                .join('\n')
                .slice(0, 2000),
              story: draft.synopsis.slice(0, 7000),
              angle: draft.angle.slice(0, 1000),
              payoff: draft.payoff.slice(0, 1000),
            })}
            onChoose={(payoff) => setDraft((prev) => ({ ...prev, payoff }))}
          />}
        </div>
      </div>
    </div>
  );
};
