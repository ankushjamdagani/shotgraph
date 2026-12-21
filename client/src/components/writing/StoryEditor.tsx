import { DraftReminder } from './DraftReminder';
import { CreativeBriefEditor } from './CreativeBriefEditor';
import { readBrief } from '../../../../server/src/domain/creativeBrief';
import React, { useRef, useState } from 'react';
import {
  ArrowRight,
  Loader2,
} from 'lucide-react';
import type { FilmProject, VersionNode } from '../../types';
import { apiJson } from '../../services/api';
import { toast } from '../../services/toastService';
import { useHudDraft } from '../canvas/graph/HudDraftContext';
import { useSyncedDraft } from './useSyncedDraft';
import { WritingChoices } from './WritingChoices';

interface StoryEditorProps {
  project: FilmProject;
  storyNode?: VersionNode;
  treatmentNode?: VersionNode;
  ideaNode?: VersionNode;
  onUpdateProject: (updated: FilmProject) => void;
  onEnsureStoryNode: () => Promise<VersionNode | undefined>;
  onFlushSave: () => Promise<boolean>;
  onReview: () => void;
  onDraftScript: (storyNodeId: string) => Promise<void>;
  draftingScript?: boolean;
}

interface StoryDraftState {
  title: string;
  angle: string;
  synopsis: string;
  payoff: string;
}

function readStoryDraft(node?: VersionNode, legacyPayoff?: string): StoryDraftState {
  const a = node?.artifacts ?? {};
  return {
    title: node?.title ?? '',
    angle: a.angle ?? '',
    synopsis: a.synopsis ?? a.textContent ?? '',
    payoff: a.payoff ?? legacyPayoff ?? '',
  };
}

export const StoryEditor: React.FC<StoryEditorProps> = ({
  project,
  storyNode,
  treatmentNode,
  ideaNode,
  onUpdateProject,
  onEnsureStoryNode,
  onFlushSave,
  onReview,
  onDraftScript,
  draftingScript = false,
}) => {
  const [draft, setDraft, { draftRef, draftSignature, isDirty, acceptSavedValue }] = useSyncedDraft(
    storyNode?.id,
    readStoryDraft(storyNode, ideaNode?.artifacts.payoff),
    project.id,
  );
  const projectRef = useRef(project);
  projectRef.current = project;
  const structure = storyNode?.artifacts?.structure ?? 'three_act';
  const brief = readBrief(project, storyNode ?? ideaNode, treatmentNode?.treatment);
  const storyNodeRef = useRef(storyNode);
  storyNodeRef.current = storyNode;

  const [keepingStale, setKeepingStale] = useState(false);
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

  const handleKeepStale = async () => {
    if (!storyNode || !(await onFlushSave())) return;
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

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-transparent text-text-primary">
      {/* Main Content */}
      <div className="px-6 pt-5 pb-12 sm:px-8">
        <div
          data-art-exclusion
          data-writing-editor="story"
          className="group/doc relative mx-auto w-full max-w-[840px] space-y-8"
        >
          {/* Upstream Stale Banner (never overwrites automatically) */}
          {storyNode?.isStale && (
            <DraftReminder
              source="Idea"
              draft="story"
              onReview={onReview}
              onDismiss={handleKeepStale}
              busy={keepingStale}
            />
          )}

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
            <button
              type="button"
              disabled={draftingScript || !draft.synopsis.trim()}
              onClick={async () => {
                const ok = await onFlushSave();
                if (!ok) return;
                const ensured = storyNodeRef.current ?? (await onEnsureStoryNode());
                if (ensured) await onDraftScript(ensured.id);
              }}
              className="flex shrink-0 items-center gap-2 rounded-xl bg-text-primary px-3 py-2 text-xs font-semibold text-[var(--bg-app)] transition hover:opacity-90 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-focus"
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

          <CreativeBriefEditor project={project} structure={structure} brief={brief} ensure={onEnsureStoryNode} flush={onFlushSave} update={onUpdateProject}/>
          <div className="space-y-9 pt-2">
            <div className="space-y-2">
              <label htmlFor="write-story-synopsis" className="block text-sm font-medium text-text-muted">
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

            <div className="grid gap-6 sm:grid-cols-2">
              {' '}
              <div className="space-y-2">
                <label htmlFor="write-story-angle" className="block text-sm font-medium text-text-muted">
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
                <label htmlFor="write-story-payoff" className="block text-sm font-medium text-text-muted">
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
          </div>
          <WritingChoices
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
          />
        </div>
      </div>
    </div>
  );
};
