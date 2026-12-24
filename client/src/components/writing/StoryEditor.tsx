import React, { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { effectiveBrief } from '../../../../server/src/domain/creativeBrief';
import { answersText, resolveAncestorIdea } from '../../../../server/src/domain/idea';
import { describeStructure, type StoryStructure } from '../../../../server/src/domain/story';
import { apiJson } from '../../services/api';
import { toast } from '../../services/toastService';
import type { FilmProject, VersionNode } from '../../types';
import { useHudDraft } from '../canvas/graph/HudDraftContext';
import { cn } from '../ui/cn';
import { MarkdownEditor } from '../ui/markdown-editor';
import { useBriefSave } from './BriefSentence';
import { StoryBriefLine } from './StoryBriefLine';
import { StoryCurve } from './StoryCurve';
import { StoryPartField } from './StoryPartField';
import type { StoryParts } from './stepChecks';
import { joinSynopsis, PART_PROMPTS, splitSynopsis, standHeights, STORY_SHAPES, type StoryText } from './storyShape';
import { StorySuggestions } from './StorySuggestions';
import {
  initialBoxState,
  resolveExpandedStory,
  syncBoxKey,
  type ExpandedSuggestion,
} from './storySuggestionsState';
import { StoryTone } from './StoryTone';
import { StructurePicker } from './StructurePicker';
import { readField, selectInField } from './textField';
import type { DirectionOption, StoryDirectionChoice } from './useStoryDirections';
import { useStoryLayout } from './useStoryLayout';
import { useStorySuggestions } from './useStorySuggestions';
import { useSyncedDraft } from './useSyncedDraft';

interface StoryEditorProps {
  project: FilmProject;
  storyNode?: VersionNode;
  ideaNode?: VersionNode;
  onUpdateProject: (updated: FilmProject) => void;
  onEnsureStoryNode: () => Promise<VersionNode | undefined>;
  /** Puts a suggested story in this one, or in a new one beside it. */
  onChooseDirection: (direction: StoryDirectionChoice, target: 'current' | 'copy') => Promise<void>;
  /** The page was opened to choose a story, so the first suggestion is shown as soon as there is one. */
  choosing: boolean;
  onChoiceShown: () => void;
  /** Follows the synopsis as it is written, before it is saved. */
  onTyped?: (parts: StoryParts) => void;
  /** Titles of the idea's stories. */
  storyTitles: string[];
  /** The step's name and the story in use, over the story's own title. */
  heading?: React.ReactNode;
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
  choosing,
  onChoiceShown,
  onTyped,
  storyTitles,
  heading,
}) => {
  const [draft, setDraft, { draftRef, draftSignature, isDirty, acceptSavedValue }] = useSyncedDraft(
    storyNode?.id,
    readStoryDraft(storyNode, ideaNode?.artifacts.payoff),
    project.id,
  );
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
  useEffect(
    () => onTyped?.({ opening: parts.opening, middle: parts.middle, ending: draft.payoff }),
    [parts.opening, parts.middle, draft.payoff, onTyped],
  );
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

  /** What each part said before a suggestion replaced it, until someone types there. */
  const [undo, setUndo] = useState<{ key: number; texts: readonly (string | undefined)[] }>();
  const replaced = undo?.key === briefSave.key ? undo.texts : [];
  const setPart = (index: number, text: string) => {
    if (index === 0) write(text, parts.middle);
    else if (index === 1) write(parts.opening, text);
    else setDraft((prev) => ({ ...prev, payoff: text }));
  };
  const remember = (index: number, text: string | undefined) =>
    setUndo({ key: briefSave.key, texts: [0, 1, 2].map((i) => (i === index ? text : replaced[i])) });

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
  const texts = [parts.opening, parts.middle, draft.payoff] as const;
  const written = texts.some((text) => text.trim());
  // From what is saved: the draft still holds the story that was left when another one first shows.
  const chosen = [storyNode?.artifacts.synopsis ?? storyNode?.artifacts.textContent, storyNode?.artifacts.payoff].some((text) => text?.trim());
  const [boxState, setBoxState] = useState(() => initialBoxState(briefSave.key, chosen));
  const box = syncBoxKey(boxState, briefSave.key, chosen);
  if (box !== boxState) setBoxState(box);
  const suggestions = useStorySuggestions({
    project,
    brief,
    ideaId: ideaNode?.id,
    storyId: storyNode?.id,
    open: box.open,
    story: {
      structure,
      feel: draft.feel,
      pace: draft.pace,
      current: written
        ? { title: draft.title.slice(0, 300), angle: draft.angle.slice(0, 1000), story: draft.synopsis.slice(0, 7000), payoff: draft.payoff.slice(0, 2000) }
        : undefined,
    },
  });
  /** The suggested story shown in place of the writer's own. It belongs to the story it was opened over. */
  const [preview, setPreview] = useState<{ key: number; story: DirectionOption }>();
  const [expandedState, setExpandedState] = useState<ExpandedSuggestion>();
  const [taking, setTaking] = useState(false);
  const shown = preview?.key === briefSave.key ? preview.story : undefined;
  const expanded = resolveExpandedStory(expandedState, briefSave.key, suggestions.stories);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  useEffect(() => {
    if (box.open || !returnFocus.current) return;
    returnFocus.current = false;
    triggerRef.current?.focus({ preventScroll: true });
  }, [box.open]);
  /** The set that was left for another while a story was on show. The first of the other set takes its place. */
  const [left, setLeft] = useState<DirectionOption[]>();
  const show = (story: DirectionOption | undefined) => {
    setLeft(undefined);
    setPreview(story && { key: briefSave.key, story });
  };
  const expandAndShow = (story: DirectionOption) => {
    setExpandedState({ key: briefSave.key, set: suggestions.stories, story });
    show(story);
  };
  const openBox = () => {
    if (suggestions.stories.length > 0) {
      setBoxState({ key: briefSave.key, open: true, showOnArrival: false });
      expandAndShow(suggestions.stories[0]);
      return;
    }
    setBoxState({ key: briefSave.key, open: true, showOnArrival: true });
    if (suggestions.ready && !suggestions.isGenerating) {
      void suggestions.more();
    }
  };
  const hideBox = () => {
    returnFocus.current = true;
    show(undefined);
    // Hidden before the first story came: it must not open again when it does.
    if (choosing) onChoiceShown();
    setBoxState({ key: briefSave.key, open: false, showOnArrival: false });
  };
  const turnFrom = () => {
    show(undefined);
    if (shown) setLeft(suggestions.stories);
  };
  useEffect(() => {
    if (!left || suggestions.stories === left || !suggestions.stories[0]) return;
    setLeft(undefined);
    setPreview({ key: briefSave.key, story: suggestions.stories[0] });
  }, [left, suggestions.stories, briefSave.key]);
  useEffect(() => {
    if (!box.open || !box.showOnArrival || suggestions.isGenerating || !suggestions.stories[0]) return;
    setBoxState((prev) => (prev.key === briefSave.key ? { ...prev, showOnArrival: false } : prev));
    setPreview({ key: briefSave.key, story: suggestions.stories[0] });
  }, [box.open, box.showOnArrival, suggestions.isGenerating, suggestions.stories, briefSave.key]);
  const shownParts = shown && splitSynopsis(shown.synopsis, structure);
  const shownTexts = shownParts && ([shownParts.opening, shownParts.middle, shown.payoff ?? ''] as const);
  // Not over a story that was started while the suggestions were being written.
  const firstSuggestion = suggestions.isGenerating ? undefined : suggestions.stories[0];
  useEffect(() => {
    if (choosing && !written && !box.open) {
      setBoxState((prev) => (prev.key === briefSave.key ? { ...prev, open: true } : prev));
    }
  }, [choosing, written, box.open, briefSave.key]);
  useEffect(() => {
    if (!choosing || !(written || firstSuggestion)) return;
    if (!written && firstSuggestion) setPreview({ key: briefSave.key, story: firstSuggestion });
    onChoiceShown();
  }, [choosing, written, firstSuggestion, briefSave.key, onChoiceShown]);
  const take = async (target: 'current' | 'copy') => {
    if (!expanded) return;
    setTaking(true);
    try {
      await onChooseDirection(expanded, target);
      show(undefined);
      setUndo(undefined);
      setBoxState({ key: briefSave.key, open: false, showOnArrival: false });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not use this story.');
    } finally {
      setTaking(false);
    }
  };
  const filled = (text: string) => Boolean(text.trim());
  const [first, second, third] = shownTexts ?? texts;
  const writtenParts = [filled(first), filled(second), filled(third)] as const;
  const under = layout === 'under';
  const heights = standHeights(shape);
  const use = (index: number, text: string) => {
    remember(index, texts[index]);
    // An empty line in the opening would start the middle.
    setPart(index, index === 0 ? text.replace(/\s*\n\s*/g, ' ') : text);
  };
  const curveLabel =
    `Tension over the story: ${shape.parts.map(([name]) => name).join(', ')}.` +
    (writtenParts[2] ? '' : ' No ending yet.');

  const context = {
    creativeBrief: brief,
    structure: describeStructure(structure),
    feel: draft.feel.slice(0, 500),
    pace: draft.pace.slice(0, 500),
    premise: ideaNode?.artifacts.pitch?.slice(0, 3000),
    answers: answersText(ideaNode?.artifacts.ideaTurns).slice(0, 3000),
    notes: [ideaNode?.artifacts.notes, ideaNode?.artifacts.formatNotes].filter(Boolean).join('\n').slice(0, 2000),
    title: draft.title.slice(0, 300),
    angle: draft.angle.slice(0, 1000),
    story: { opening: parts.opening.slice(0, 3000), middle: parts.middle.slice(0, 4000), ending: draft.payoff.slice(0, 2000) },
  };
  const part = (index: 0 | 1 | 2) => {
    const [name] = shape.parts[index];
    return (
      <div
        style={under ? ({ '--stand': `${heights[index]}px` } as React.CSSProperties) : undefined}
        className={cn(
          'min-w-0 space-y-3.5 text-writing',
          index < 2 && '[@container_(min-width:860px)]:pr-9',
          under && '[@container_(min-width:860px)]:pb-[var(--stand)]',
        )}
      >
        <div aria-hidden="true" className={cn('text-sm font-medium', writtenParts[index] ? 'text-text-primary' : 'text-text-muted')}>{name}</div>
        <div data-passage-offset={index === 1 ? parts.middleStart : undefined}>
          <StoryPartField
            key={briefSave.key}
            project={project}
            field={(['opening', 'middle', 'payoff'] as const)[index]}
            name={name}
            label={`${['Opening', 'Middle', 'Ending'][index]}: ${name}`}
            value={texts[index]}
            onChange={(text) => {
              remember(index, undefined);
              if (index === 0) writeOpening(text);
              else setPart(index, text);
            }}
            onUse={(text) => use(index, text)}
            onUndo={replaced[index] === undefined ? undefined : () => {
              setPart(index, replaced[index]!);
              remember(index, undefined);
            }}
            placeholder={(shape.prompts ?? PART_PROMPTS)[index]}
            context={context}
            preview={shownTexts?.[index]}
          />
        </div>
      </div>
    );
  };

  return (
    <div data-art-exclusion data-writing-editor="story" className="w-full space-y-8 pb-12 text-text-primary">
      {StoryLayoutPanel && <Suspense fallback={null}><StoryLayoutPanel layout={layout} onChange={setLayout} /></Suspense>}
      {/* The same three columns as the parts below: the suggestions stand over the last one, and reach the line above the story. */}
      <div className="grid gap-y-7 [@container_(min-width:860px)]:grid-cols-[minmax(0,7fr)_minmax(0,3fr)]">
      <div className="min-w-0 space-y-5 pt-6 lg:pt-8">
        {/* With the box closed the header runs on over its column, up to the "Suggest stories" button. */}
        <div className={cn(!box.open && '[@container_(min-width:860px)]:w-[calc(100%*10/7-10.5rem)]')}>{heading}</div>
        <div className="space-y-1.5 [@container_(min-width:860px)]:pr-9">
        <div className="flex min-h-9 items-center gap-5">
          {shown && <p className="story-suggested min-w-0 text-section font-semibold tracking-[-0.03em]">{shown.title}</p>}
          <label htmlFor="write-story-title" className="sr-only">Story title</label>
          <input
            id="write-story-title"
            type="text"
            hidden={Boolean(shown)}
            value={draft.title}
            onChange={(e) => setDraft((prev) => ({ ...prev, title: e.target.value }))}
            placeholder="Untitled Story"
            className="min-w-24 max-w-full bg-transparent [field-sizing:content] text-section font-semibold tracking-[-0.03em] text-text-primary placeholder:text-text-muted focus:outline-none"
          />
        </div>
        {shown && <p className="story-suggested text-writing">{shown.angle || shown.summary}</p>}
        <div hidden={Boolean(shown)}>
          <MarkdownEditor
            id="write-story-angle"
            label="Creative angle"
            rows={1}
            value={draft.angle}
            onChange={(angle) => setDraft((prev) => ({ ...prev, angle }))}
            placeholder="What makes this telling different?"
            className="text-writing text-text-muted"
          />
        </div>
        </div>
        <div className="max-w-[820px] [@container_(min-width:860px)]:pr-9">
        <StoryBriefLine
          key={briefSave.key}
          structure={<StructurePicker value={structure} onChange={(next) => setDraft((prev) => ({ ...prev, structure: next }))} />}
          idea={idea?.creativeBrief ?? {}}
          own={storyNode?.creativeBrief ?? {}}
          onSave={briefSave.onSave}
        />
        </div>
        <StoryTone
          feel={draft.feel}
          mood={storyNode?.creativeBrief?.mood || idea?.creativeBrief?.mood}
          pace={draft.pace}
          onChangeFeel={(feel) => setDraft((prev) => ({ ...prev, feel }))}
          onChangePace={(pace) => setDraft((prev) => ({ ...prev, pace }))}
        />
      </div>
      <StorySuggestions
        open={box.open}
        suggestions={suggestions}
        expanded={expanded}
        shown={shown}
        own={storyTitles}
        written={written}
        title={draft.title}
        taking={taking}
        triggerRef={triggerRef}
        onOpen={openBox}
        onHide={hideBox}
        onExpand={expandAndShow}
        onTurn={turnFrom}
        onTake={(target) => void take(target)}
      />
      </div>

      <div className={cn('relative', under && 'story-curve-line [@container_(min-width:860px)]:border-b')}>
        <StoryCurve
          structure={structure}
          layout={layout}
          written={writtenParts}
          label={curveLabel}
          className={under
            ? 'mb-5 [@container_(min-width:860px)]:absolute [@container_(min-width:860px)]:inset-x-0 [@container_(min-width:860px)]:bottom-0 [@container_(min-width:860px)]:mb-0'
            : 'story-curve-line mb-4 border-b'}
        />
        <div className={cn(
          'grid gap-y-7 [@container_(min-width:860px)]:grid-cols-[minmax(0,3fr)_minmax(0,4fr)_minmax(0,3fr)]',
          under && '[@container_(min-width:860px)]:items-end',
        )}>
          {part(0)}
          {part(1)}
          {part(2)}
        </div>
      </div>
    </div>
  );
};
