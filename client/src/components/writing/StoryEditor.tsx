import { useBriefSave } from './BriefSentence';
import { StoryBriefLine } from './StoryBriefLine';
import { resolveAncestorIdea } from '../../../../server/src/domain/idea';
import { STORY_STRUCTURE_LABELS, type StoryStructure } from '../../../../server/src/domain/story';
import { AutoGrowTextarea } from './IdeaEditor';
import { HANGING_LABEL, PAGE_COLUMN } from './pageGrid';
import { effectiveBrief } from '../../../../server/src/domain/creativeBrief';
import React, { useRef } from 'react';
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
}

const label = `block text-sm font-medium text-text-muted [@container_(min-width:620px)]:top-1.5 ${HANGING_LABEL}`;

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
}) => {
  const [draft, setDraft, { draftRef, draftSignature, isDirty, acceptSavedValue }] = useSyncedDraft(
    storyNode?.id,
    readStoryDraft(storyNode, ideaNode?.artifacts.payoff),
    project.id,
  );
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
      <div className={`${PAGE_COLUMN} pt-5 pb-12`}>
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

          <div className="relative">
            <span className={label}>Brief</span>
            <StoryBriefLine key={briefSave.key} idea={idea?.creativeBrief ?? {}} own={storyNode?.creativeBrief ?? {}} onSave={briefSave.onSave} />
          </div>
          <div className="relative text-[22px] text-text-muted">
            <label htmlFor="write-story-structure" className={label}>Structure</label>
            Told in{' '}
            <select id="write-story-structure" value={structure} className="bg-transparent text-text-primary"
              onChange={event => {
                const next = event.target.value as StoryStructure;
                setDraft(prev => ({ ...prev, structure: next }));
              }}>
              {Object.entries(STORY_STRUCTURE_LABELS).map(([key, name]) => (
                <option key={key} value={key} className="bg-card">{key === 'three_act' ? 'three acts' : name.toLowerCase()}</option>
              ))}
            </select>
          </div>
          <div className="space-y-9 pt-2">
            <div className="relative space-y-2 [@container_(min-width:620px)]:space-y-0">
              <label htmlFor="write-story-synopsis" className={label}>
                Synopsis
              </label>
              <textarea
                id="write-story-synopsis"
                data-selection-prose="true"
                rows={7}
                value={draft.synopsis}
                onChange={(e) => setDraft((prev) => ({ ...prev, synopsis: e.target.value }))}
                placeholder="Describe what happens from beginning to end…"
                className="w-full [field-sizing:content] min-h-28 resize-y bg-transparent text-[19px] leading-[1.65] text-text-primary placeholder:text-text-muted/50 focus:outline-none sm:text-[20px]"
              />
            </div>

            <div className="relative space-y-2 [@container_(min-width:620px)]:space-y-0">
              <label htmlFor="write-story-angle" className={label}>
                Creative angle
              </label>
              <AutoGrowTextarea
                id="write-story-angle"
                rows={1}
                value={draft.angle}
                onChange={(e) => setDraft((prev) => ({ ...prev, angle: e.target.value }))}
                placeholder="What makes this story direction distinct?"
                className="w-full bg-transparent text-[19px] leading-[1.6] text-text-primary placeholder:text-text-muted/50 focus:outline-none sm:text-[20px]"
              />
            </div>
            <div className="relative space-y-2 [@container_(min-width:620px)]:space-y-0">
              <label htmlFor="write-story-payoff" className={label}>
                Ending payoff
              </label>
              <AutoGrowTextarea
                id="write-story-payoff"
                rows={1}
                value={draft.payoff}
                onChange={(e) => setDraft((prev) => ({ ...prev, payoff: e.target.value }))}
                placeholder="How does the final image or reveal land?"
                className="w-full bg-transparent text-[19px] leading-[1.6] text-text-primary placeholder:text-text-muted/50 focus:outline-none sm:text-[20px]"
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
