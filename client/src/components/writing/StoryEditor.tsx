import React, { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { effectiveBrief } from '../../../../server/src/domain/creativeBrief';
import { answersText, resolveAncestorIdea } from '../../../../server/src/domain/idea';
import type { StoryStructure } from '../../../../server/src/domain/story';
import { apiJson } from '../../services/api';
import { toast } from '../../services/toastService';
import type { FilmProject, VersionNode } from '../../types';
import { useHudDraft } from '../canvas/graph/HudDraftContext';
import { cn } from '../ui/cn';
import { MarkdownEditor } from '../ui/markdown-editor';
import { useBriefSave } from './BriefSentence';
import { StoryBriefLine } from './StoryBriefLine';
import { StoryCurve } from './StoryCurve';
import { StoryEnding } from './StoryEnding';
import { clock, joinSynopsis, splitSynopsis, standHeights, STORY_SHAPES, type StoryText } from './storyShape';
import { StoryStarts } from './StoryStarts';
import { StoryTone } from './StoryTone';
import { StructurePicker } from './StructurePicker';
import { readField, selectInField } from './textField';
import type { StoryDirectionChoice } from './useStoryDirections';
import { useStoryLayout } from './useStoryLayout';
import { useSyncedDraft } from './useSyncedDraft';

interface StoryEditorProps {
  project: FilmProject;
  storyNode?: VersionNode;
  ideaNode?: VersionNode;
  onUpdateProject: (updated: FilmProject) => void;
  onEnsureStoryNode: () => Promise<VersionNode | undefined>;
  /** Fills an unwritten story with one of the suggested ones. */
  onChooseDirection: (direction: StoryDirectionChoice) => Promise<void>;
  /** Follows the synopsis as it is written, before it is saved. */
  onTyped?: (text: string) => void;
  /** Says that the idea changed after this story was written. */
  notice?: ReactNode;
}

interface StoryDraftState {
  structure: StoryStructure;
  title: string;
  angle: string;
  synopsis: string;
  payoff: string;
  feel: string;
  pace: string;
}

function readStoryDraft(node?: VersionNode, legacyPayoff?: string): StoryDraftState {
  const a = node?.artifacts ?? {};
  return {
    structure: a.structure ?? 'three_act',
    title: node?.title ?? '',
    angle: a.angle ?? '',
    synopsis: a.synopsis ?? a.textContent ?? '',
    payoff: a.payoff ?? legacyPayoff ?? '',
    feel: a.feel ?? '',
    pace: a.pace ?? '',
  };
}

// Vite drops this import from a build, and Leva with it.
const StoryLayoutPanel = import.meta.env.DEV && import.meta.env.VITE_LAYOUT_PANEL !== 'off'
  ? lazy(() => import('./StoryLayoutPanel'))
  : null;

export const StoryEditor: React.FC<StoryEditorProps> = ({
  project,
  storyNode,
  ideaNode,
  onUpdateProject,
  onEnsureStoryNode,
  onChooseDirection,
  onTyped,
  notice,
}) => {
  const [draft, setDraft, { draftRef, draftSignature, isDirty, acceptSavedValue }] = useSyncedDraft(
    storyNode?.id,
    readStoryDraft(storyNode, ideaNode?.artifacts.payoff),
    project.id,
  );
  useEffect(() => onTyped?.(draft.synopsis), [draft.synopsis, onTyped]);
  const [layout, setLayout] = useStoryLayout();
  const projectRef = useRef(project);
  projectRef.current = project;
  const { structure } = draft;
  const idea = resolveAncestorIdea(project, storyNode) ?? ideaNode;
  const briefSave = useBriefSave(project, storyNode, onEnsureStoryNode, onUpdateProject);
  const brief = effectiveBrief(project, storyNode ?? ideaNode);
  const storyNodeRef = useRef(storyNode);
  storyNodeRef.current = storyNode;

  // What was typed is shown as typed. Any other text is read again.
  const [typed, setTyped] = useState<StoryText & { text: string }>();
  const parts = typed?.text === draft.synopsis ? typed : splitSynopsis(draft.synopsis, structure);
  const write = (opening: string, middle: string) => {
    const text = joinSynopsis(opening, middle);
    setTyped({ text, opening, middle, middleStart: opening.length + 2 });
    setDraft((prev) => ({ ...prev, synopsis: text }));
  };
  /** Where the cursor goes when an empty line in the opening starts the middle. */
  const cursor = useRef<number | null>(null);
  const writeOpening = (value: string) => {
    const gap = /\n[ \t]*\n/.exec(value);
    if (!gap) return write(value, parts.middle);
    const from = gap.index + gap[0].length;
    const field = document.getElementById('write-story-opening');
    cursor.current = Math.max(0, (field ? readField(field).start : from) - from);
    write(value.slice(0, gap.index), [value.slice(from), parts.middle].filter(Boolean).join('\n\n'));
  };
  useLayoutEffect(() => {
    if (cursor.current === null) return;
    const middle = document.getElementById('write-story-middle');
    if (middle) selectInField(middle, cursor.current, cursor.current);
    cursor.current = null;
  }, [draft.synopsis]);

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
              feel: snapshot.feel,
              pace: snapshot.pace,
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

  const shape = STORY_SHAPES[structure];
  const written = Boolean(draft.synopsis.trim());
  const ended = Boolean(draft.payoff.trim());
  const seconds = brief.durationSec;
  const under = layout === 'under';
  const heights = standHeights(shape);
  const curveLabel =
    `Tension over the story: ${shape.parts.map(([name, at]) => (seconds ? `${name} at ${clock(at * seconds)}` : name)).join(', ')}.` +
    (ended ? '' : ' No ending yet.');

  const part = (index: 0 | 1 | 2, shown: boolean, field: ReactNode) => {
    const [name, at] = shape.parts[index];
    return (
      <div
        style={under ? ({ '--stand': `${heights[index]}px` } as React.CSSProperties) : undefined}
        className={cn(
          'min-w-0 space-y-3.5 text-[19px] leading-[1.6] tracking-[-0.01em]',
          index < 2 && '[@container_(min-width:860px)]:pr-9',
          under && '[@container_(min-width:860px)]:pb-[var(--stand)]',
        )}
      >
        <div aria-hidden="true" className="flex items-baseline gap-2.5 text-sm font-medium">
          <span className={shown ? 'text-text-primary' : 'text-text-muted'}>{name}</span>
          {seconds !== undefined && <span className="text-[13px] font-normal tabular-nums text-text-muted">{clock(at * seconds)}</span>}
        </div>
        {field}
      </div>
    );
  };

  return (
    <div data-art-exclusion data-writing-editor="story" className="w-full space-y-8 pb-12 pt-5 text-text-primary">
      {StoryLayoutPanel && <Suspense fallback={null}><StoryLayoutPanel layout={layout} onChange={setLayout} /></Suspense>}
      <div className="max-w-[820px] space-y-2">
        <label htmlFor="write-story-title" className="sr-only">Story title</label>
        <input
          id="write-story-title"
          type="text"
          value={draft.title}
          onChange={(e) => setDraft((prev) => ({ ...prev, title: e.target.value }))}
          placeholder="Untitled Story"
          className="block w-full bg-transparent text-[34px] font-semibold leading-tight tracking-[-0.03em] text-text-primary placeholder:text-text-muted/50 focus:outline-none sm:text-[40px]"
        />
        <MarkdownEditor
          id="write-story-angle"
          label="Creative angle"
          rows={1}
          value={draft.angle}
          onChange={(angle) => setDraft((prev) => ({ ...prev, angle }))}
          placeholder="What makes this telling different?"
          className="text-[20px] leading-normal text-text-muted"
        />
        <StoryBriefLine
          key={briefSave.key}
          structure={<StructurePicker value={structure} onChange={(next) => setDraft((prev) => ({ ...prev, structure: next }))} />}
          idea={idea?.creativeBrief ?? {}}
          own={storyNode?.creativeBrief ?? {}}
          onSave={briefSave.onSave}
        />
        <StoryTone
          feel={draft.feel}
          pace={draft.pace}
          onChangeFeel={(feel) => setDraft((prev) => ({ ...prev, feel }))}
          onChangePace={(pace) => setDraft((prev) => ({ ...prev, pace }))}
        />
        {notice}
      </div>

      <div className={cn('relative', under && 'story-curve-line [@container_(min-width:860px)]:border-b')}>
        <StoryCurve
          structure={structure}
          layout={layout}
          written={{ story: written, ending: ended }}
          label={curveLabel}
          className={under
            ? 'mb-5 [@container_(min-width:860px)]:absolute [@container_(min-width:860px)]:inset-x-0 [@container_(min-width:860px)]:bottom-0 [@container_(min-width:860px)]:mb-0'
            : 'story-curve-line mb-4 border-b'}
        />
        <div className={cn(
          'grid gap-y-7 [@container_(min-width:860px)]:grid-cols-[minmax(0,3fr)_minmax(0,4fr)_minmax(0,3fr)]',
          under && '[@container_(min-width:860px)]:items-end',
        )}>
          {part(0, written, (
            <MarkdownEditor
              id="write-story-opening"
              label={`Opening: ${shape.parts[0][0]}`}
              rows={2}
              value={parts.opening}
              onChange={writeOpening}
              placeholder="How does it start?"
            />
          ))}
          {part(1, written, (
            <div data-passage-offset={parts.middleStart}>
              <MarkdownEditor
                id="write-story-middle"
                label={`Middle: ${shape.parts[1][0]}`}
                rows={2}
                value={parts.middle}
                onChange={(middle) => write(parts.opening, middle)}
                placeholder="What gets harder?"
              />
            </div>
          ))}
          {part(2, ended, (
            <StoryEnding
              key={briefSave.key}
              project={project}
              name={shape.parts[2][0]}
              storyWritten={written}
              value={draft.payoff}
              onChange={(payoff) => setDraft((prev) => ({ ...prev, payoff }))}
              context={{
                creativeBrief: brief,
                structure,
                premise: ideaNode?.artifacts.pitch?.slice(0, 3000),
                answers: answersText(ideaNode?.artifacts.ideaTurns).slice(0, 3000),
                context: [ideaNode?.artifacts.notes, ideaNode?.artifacts.formatNotes].filter(Boolean).join('\n').slice(0, 2000),
                story: draft.synopsis.slice(0, 7000),
                angle: draft.angle.slice(0, 1000),
              }}
            />
          ))}
        </div>
      </div>

      {!written && (
        <StoryStarts project={project} brief={brief} ideaId={ideaNode?.id} storyId={storyNode?.id} onChoose={onChooseDirection} />
      )}
    </div>
  );
};
