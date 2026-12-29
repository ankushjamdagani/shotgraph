import React, { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Camera, Clapperboard, ChevronDown, ChevronLeft, ChevronRight, Loader2, MessageSquareQuote, PenLine, Plus, Settings2, Volume2, X } from 'lucide-react';
import type { ScriptBeat } from '../../../../server/src/domain/screenplay';
import { effectiveShotAspectRatio } from '../../../../server/src/domain/aspectRatio';
import type { FilmProject } from '../../types';
import { MentionText, NameLink, SceneFaces } from '../cast/castLinks';
import { planKey } from '../cast/castModel';
import { cn } from '../ui/cn';
import { BranchPill, TakePill } from '../variants/BranchPill';
import { customLabel, variantsOf } from '../../services/variants';
import { StepTitle } from '../variants/VariantPill';
import {
  workingFrame,
  type PipelineFlowModel,
  type SceneFlowEntry,
  type SceneRailStation,
  type SceneShotEntry,
} from './pipelineFlowModel';
import { prefersReducedMotion } from './roomMorph';
import { RAIL_FROM, railWidth } from './pageGrid';
import { measureCut, showArrival } from './cutArrival';
import { DescribeShot } from './DescribeShot';
import { CardTool, CardTools, sceneActions, type CardParts } from './scene/SceneActions';
import { shotTools } from './scene/ShotActions';
import { SegmentedControl } from '../ui/segmented-control';
import { filterCounts, matches, scenesShown, type ShotFilter } from './shotFilter';
import { shotMarks } from './sceneSteps';
import type { StageActions } from './useStageActions';
import { PICTURE_GAP, fitSceneCard } from './cardFit';
import { ScenePlace } from '../cast/ScenePlace';
import { CARD, CARD_ACTION, CARD_ACTIONS, CARD_NOTE, CARD_TITLE, SCREENPLAY_FONT } from './sceneCard';
import { ShotPicture } from './ShotFrame';
import { shotBadge, shotStatus } from './shotStatus';
import { useDraftStills } from './useDraftStills';
import {
  STAGE,
  arrivalAt,
  blend,
  captionHeight,
  cardsBesideScript,
  clamp01,
  ease,
  frameRect,
  frameView,
  landAt,
  mix,
  needsWalk,
  planStage,
  rowLimit,
  shotArrival,
  stageAt,
  stageRows,
  stripRects,
  walkTo,
  type Rect,
  type StagePlan,
  type StageStep,
} from './stageLayout';

export interface RoomTarget {
  sceneIndex: number;
  planId: string | null;
  step: SceneRailStation;
  /** In `shots`: the frame or the take. Left out, it opens on the one that is next. */
  view?: 'frame' | 'take';
}

/** What opens over the frames: the scene's settings, or its shot list. */
type ScenePanel = 'settings' | 'shots';
interface OpenScene {
  panel?: ScenePanel;
  focusDirection?: boolean;
}

export interface FilmStageHandle {
  /** Lets go of the filter if it hides or dims this shot. */
  revealShot: (index: number, planId?: string | null) => void;
  /** Brings one scene into focus. */
  showScene: (index: number, behavior?: ScrollBehavior) => void;
  openScene: (index: number, options?: OpenScene) => void;
  /** Brings a shot into view, ready to work on. Without a shot, the scene. */
  showShot: (index: number, planId?: string, cover?: boolean) => void;
  goTo: (step: StageStep, behavior?: ScrollBehavior) => void;
}

interface FilmStageProps {
  project: FilmProject;
  flowModel: PipelineFlowModel;
  /** The timeline is open, so the frames close up into it at the end. */
  withEdit: boolean;
  actions: StageActions;
  nextScene?: number;
  /** The stage is what is being looked at, so it may draw cameras that are still drafts. */
  active?: boolean;
  scrollRef: React.RefObject<HTMLElement | null>;
  /** Zero-height element at the top of the script. The script puts its scene cards there; the stage places them. */
  railHost: HTMLElement | null;
  ref?: React.Ref<FilmStageHandle>;
  onOpenRoom: (target: RoomTarget, from?: HTMLElement | null) => void;
  onOpenScript: (index: number) => void;
  onStep: (step: StageStep) => void;
  /** The frames are about to leave for the timeline, so the editor should open. */
  onNearEdit: () => void;
  onUpdateProject: (project: FilmProject) => void;
  onFlushScene?: () => Promise<boolean>;
  /** `planKey`s of the shots without the selected person, place or prop. */
  dimmed?: ReadonlySet<string>;
  renderScene?: (
    scene: SceneFlowEntry,
    options: { panel: ScenePanel; focusDirection: boolean; onClose: () => void },
  ) => React.ReactNode;
}

/** Page left under the stage. */
const FOOT = 20;

const TONE = {
  idle: 'text-text-muted',
  active: 'text-text-secondary',
  warning: 'text-warning',
  done: 'text-success',
} as const;

function aspectNumber(project: FilmProject): number {
  const [w, h] = effectiveShotAspectRatio(undefined, project.aspectRatio).split(':').map(Number);
  return w / h;
}

const beatText = (beat: ScriptBeat): string =>
  beat.kind === 'dialogue'
    ? `${beat.speaker}: ${beat.line}`
    : beat.kind === 'cue'
      ? beat.description
      : beat.kind === 'action'
        ? beat.description
        : '';

function place(el: HTMLElement | null | undefined, rect: Rect) {
  if (!el) return;
  el.style.transform = `translate(${rect.x.toFixed(1)}px, ${rect.y.toFixed(1)}px)`;
  el.style.width = `${rect.w.toFixed(1)}px`;
  el.style.height = `${rect.h.toFixed(1)}px`;
}

/** Keeps a card's heading readable, and centred, as its row gets thin, and gives its place the room that is left. */
function fitCard(el: HTMLElement | null | undefined, height: number, width: number) {
  if (!el) return;
  const fit = fitSceneCard({
    height,
    width,
    titleLength: Number(el.dataset.titleLength ?? 0),
    noteLength: Number(el.dataset.noteLength ?? 0),
    pill: Boolean(el.querySelector('[data-card-pill]')),
    faces: (el.querySelector<HTMLElement>('[data-scene-faces]')?.dataset.sceneFaces as 'place' | 'others' | undefined) ?? 'none',
    place: Boolean(el.querySelector('[data-scene-place]')),
    open: Boolean(el.querySelector('[data-card-script]')),
  });
  el.toggleAttribute('data-pilless', !fit.pill);
  el.toggleAttribute('data-faceless', !fit.faces);
  el.toggleAttribute('data-tight', fit.noteLines < 1);
  el.toggleAttribute('data-thin', fit.thin);
  if (el.dataset.picture !== fit.picture) el.dataset.picture = fit.picture;
  const { style } = el;
  style.setProperty('--title', `${fit.title.toFixed(1)}px`);
  style.setProperty('--pad', `${fit.pad.toFixed(1)}px`);
  style.setProperty('--title-lines', String(fit.titleLines));
  style.setProperty('--note', fit.noteLines > 0 ? '1' : '0');
  style.setProperty('--note-lines', String(Math.max(1, fit.noteLines)));
  style.setProperty('--picture-w', `${fit.pictureWidth}px`);
  style.setProperty('--picture-top', `${fit.pictureTop.toFixed(1)}px`);
  style.setProperty('--beside', fit.picture === 'beside' ? `${fit.pictureWidth + PICTURE_GAP}px` : '0px');
}

function show(el: HTMLElement | null | undefined, opacity: number) {
  if (!el) return;
  el.style.opacity = opacity.toFixed(3);
  el.style.visibility = opacity > 0.02 ? 'visible' : 'hidden';
}

/** Lays the editor over the last stretch of the stage's scroll, from where the frames leave to the end. */
function overlapEdit(lap: HTMLElement, outer: HTMLElement, plan: StagePlan) {
  // Hidden until shots are planned: then it has no place, and Edit follows the script.
  const shown = outer.getClientRects().length > 0;
  const above = lap.previousElementSibling?.getBoundingClientRect().bottom ?? 0;
  const start = outer.getBoundingClientRect().top + plan.spans.cut.from;
  const pull = shown ? `${Math.round(start - above)}px` : '';
  if (lap.style.marginTop !== pull) lap.style.marginTop = pull;
  const room = lap.querySelector<HTMLElement>(':scope > [data-edit-room]');
  const height = shown ? `${plan.length - plan.spans.cut.from}px` : '';
  if (room && room.style.height !== height) room.style.height = height;
}

/** A scene's card: its heading and objective, opening onto its script. */
function SceneCard({
  scene,
  expanded,
  settingsOpen,
  pill,
  actions,
  variants,
  onToggle,
  onToggleSettings,
  onOpenScript,
}: {
  scene: SceneFlowEntry;
  expanded: boolean;
  settingsOpen: boolean;
  /** Named scene and Previs variants share one row. */
  pill?: React.ReactNode;
  /** What the scene needs now. */
  actions?: CardParts;
  /** Switchers for variants with no name to show. */
  variants?: React.ReactNode;
  /** Absent where a card is too narrow to read in; it then leads to the script. */
  onToggle?: () => void;
  onToggleSettings?: () => void;
  onOpenScript: () => void;
}) {
  const { slugline, objective, elements } = scene.scriptScene;
  const number = scene.index + 1;
  return (
    <div className="flex h-full flex-col" style={{ fontFamily: SCREENPLAY_FONT }}>
      <button
        type="button"
        aria-expanded={onToggle ? expanded : undefined}
        aria-label={`Scene ${number}: ${slugline || 'Untitled'}`}
        title={slugline}
        onClick={onToggle ?? onOpenScript}
        className={cn(
          'flex w-full flex-col justify-start pl-4 pr-[calc(16px+var(--beside,0px))] pt-[var(--pad,14px)] text-left focus-visible:outline focus-visible:outline-1 focus-visible:-outline-offset-2 focus-visible:outline-focus',
          // The whole card opens it, under the actions.
          expanded ? 'shrink-0 pb-3' : 'min-h-0 after:absolute after:inset-0',
        )}
      >
        <span className="flex items-start gap-2 text-text-primary">
          <span
            className={cn(CARD_TITLE, 'min-w-0 flex-1 overflow-hidden [-webkit-box-orient:vertical] [display:-webkit-box]')}
            style={{ fontSize: 'var(--title, 14px)', WebkitLineClamp: 'var(--title-lines, 2)' }}
          >
            {slugline || 'Untitled'}
          </span>
          {onToggle && (
            <ChevronDown
              className={cn('mt-0.5 size-4 shrink-0 text-text-muted transition-transform', expanded && 'rotate-180')}
              style={{ opacity: 'var(--note, 1)' }}
              aria-hidden="true"
            />
          )}
        </span>
        {objective && (
          <span
            className={cn(CARD_NOTE, 'mt-2 overflow-hidden [-webkit-box-orient:vertical] [display:-webkit-box]')}
            style={{ opacity: 'var(--note, 1)', WebkitLineClamp: expanded ? 3 : 'var(--note-lines, 2)' }}
          >
            {objective}
          </span>
        )}
      </button>
      {/* Over the button that covers the card, as the faces are. */}
      {pill && (
        <div data-card-pill className={cn('relative z-[1] flex min-w-0 shrink-0 gap-1 px-3 font-sans', expanded ? 'pb-3' : 'mt-1.5 group-data-[pilless]/card:hidden')}>
          {pill}
        </div>
      )}
      <SceneFaces
        sceneId={scene.scriptScene.id}
        placeId={scene.scriptScene.locationId}
        className={cn('relative z-[1] w-fit px-4', expanded ? 'pb-3' : 'mt-2 group-data-[faceless]/card:hidden')}
      />
      <ScenePlace sceneId={scene.scriptScene.id} placeId={scene.scriptScene.locationId} />
      {expanded && (
        <div
          data-card-script
          tabIndex={0}
          role="region"
          aria-label={`Script of scene ${number}`}
          className="min-h-0 flex-1 space-y-3 overflow-y-auto border-t border-subtle px-4 py-3 text-sm leading-[1.5] text-text-primary [scrollbar-width:thin] focus-visible:outline focus-visible:outline-1 focus-visible:-outline-offset-2 focus-visible:outline-focus"
        >
          {(elements ?? []).map((beat) => (
            <CardBeat key={beat.id} beat={beat} sceneIndex={scene.index} />
          ))}
        </div>
      )}
      {onToggle && (
        <div data-card-actions className={expanded ? 'flex shrink-0 flex-wrap items-center gap-0.5 border-t border-subtle px-3 py-1 font-sans' : cn(CARD_ACTIONS, 'whitespace-nowrap')}>
          {actions?.main}
          <CardTools over={!expanded}>
            {actions?.tools}
            {variants}
            <CardTool
              icon={<PenLine className="size-4" aria-hidden="true" />}
              name={`Edit scene ${number} in the script`}
              onClick={onOpenScript}
            />
            <button
              type="button"
              data-scene-settings-trigger
              aria-label={`Scene settings for scene ${number}`}
              title="Scene settings"
              aria-expanded={settingsOpen}
              onClick={onToggleSettings}
              className={cn(CARD_ACTION, 'card-tool')}
            >
              <Settings2 className="size-4" aria-hidden="true" />
            </button>
          </CardTools>
        </div>
      )}
    </div>
  );
}

/** One line of the script, laid out as on the page. */
function CardBeat({ beat, sceneIndex }: { beat: ScriptBeat; sceneIndex: number }) {
  if (beat.kind === 'dialogue') {
    return (
      <div className="px-3">
        <p className="text-center font-bold uppercase"><NameLink assetId={beat.speakerId} sceneIndex={sceneIndex}>{beat.speaker}</NameLink></p>
        {beat.delivery && <p className="text-center italic text-text-muted">{beat.delivery}</p>}
        <p>{beat.line}</p>
      </div>
    );
  }
  if (beat.kind === 'cue') return <p className="text-right font-bold uppercase text-text-secondary">{beat.description}</p>;
  if (beat.kind === 'silence') return <p className="text-center italic text-text-muted">{beat.beatNote}</p>;
  return <p><MentionText text={beat.description} sceneIndex={sceneIndex} elementId={beat.id} /></p>;
}

interface Clip {
  id: string;
  scene: SceneFlowEntry;
  /** Position within its scene. */
  order: number;
  count: number;
  /** Absent for a scene with no shots, which keeps one empty frame to plan from. */
  shot?: SceneShotEntry;
  durationSec: number;
}

const isHeard = (beat: ScriptBeat) => beat.kind === 'dialogue' || beat.kind === 'cue';

/** Room around a row's frames for outlines and the edges of stacked versions. */
const BLEED = 6;
/** A row's window starts at the edge of its scene's card, so frames scrolled aside pass under it. */
const GUTTER = STAGE.boxGap;
/** Page left under the last line of the script when its section ends. */
const SCRIPT_TAIL = 144;

interface FrameParts {
  frame?: HTMLElement | null;
  caption?: HTMLElement | null;
  describe?: HTMLElement | null;
  tools?: HTMLElement | null;
  problem?: boolean;
}

/**
 * Scene cards collect beside the script, shots load beside them, then land in the editor's timeline.
 * Everything is positioned from the scroll offset, so scrolling back rewinds it.
 */
export function FilmStage({
  project,
  flowModel,
  withEdit,
  actions,
  nextScene,
  active = true,
  scrollRef,
  railHost,
  ref,
  onOpenRoom,
  onOpenScript,
  onStep,
  onNearEdit,
  onUpdateProject,
  onFlushScene,
  dimmed,
  renderScene,
}: FilmStageProps) {
  const { scenes, combinedCut } = flowModel;
  const outerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const boxes = useRef<Array<HTMLElement | null>>([]);
  const ends = useRef<Array<HTMLElement | null>>([]);
  // Each scene's frames scroll sideways on their own; `pans` remembers how far.
  const shelves = useRef<Array<HTMLElement | null>>([]);
  const fills = useRef<Array<HTMLElement | null>>([]);
  const pagers = useRef<Array<HTMLElement | null>>([]);
  const pans = useRef<number[]>([]);
  const frames = useRef<FrameParts[]>([]);
  const titleRef = useRef<HTMLDivElement>(null);
  const magnified = useRef<{ scene: number; at: number; arrived: boolean } | null>(null);
  const drawRef = useRef<() => void>(() => {});
  const [size, setSize] = useState({ width: 0, height: 0, beside: false });
  const [step, setStep] = useState<StageStep>('shots');
  // The one scene whose card is open on its script, and how far each card has opened.
  const [expanded, setExpanded] = useState<number | null>(null);
  const [openSceneState, setOpenSceneState] = useState<{ index: number; panel: ScenePanel; focusDirection: boolean } | null>(null);
  const suppressCutCloseRef = useRef(false);
  const openingRef = useRef(0);
  const expandedRef = useRef(expanded);
  const counts = useMemo(() => filterCounts(scenes), [scenes]);
  const [filter, setFilter] = useState<ShotFilter>('all');
  if (filter !== 'all' && !counts[filter]) setFilter('all');
  const shownScenes = useMemo(() => scenesShown(scenes, filter), [scenes, filter]);
  const shownCount = shownScenes.filter(Boolean).length;
  const [leavingStage, setLeavingStage] = useState(false);
  const visibility = useRef<number[]>([]);
  const panToMatch = useRef(false);
  const opened = useRef<number[]>([]);
  /** How far the frames have turned from the place the timeline was expected in to where it is. */
  const found = useRef(0);
  const nearEdit = useRef(onNearEdit);
  nearEdit.current = onNearEdit;
  const drawnAt = useRef(0);
  const [still] = useState(prefersReducedMotion);

  const clips = useMemo<Clip[]>(() => {
    const seconds = new Map(combinedCut.map((clip) => [clip.sceneIndex, clip.durationSec]));
    return scenes.flatMap((scene): Clip[] =>
      scene.shots.length > 0
        ? scene.shots.map((shot, order) => ({
            id: shot.id,
            scene,
            order,
            count: scene.shots.length,
            shot,
            durationSec: shot.durationSec,
          }))
        : [{ id: scene.scriptScene.id, scene, order: 0, count: 1, durationSec: seconds.get(scene.index) ?? 10 }],
    );
  }, [scenes, combinedCut]);

  const drafts = useDraftStills(project, flowModel, active);
  const { width, height, beside } = size;
  // The stage pins under the last screen of the script, so shots fill the space as it leaves.
  const overlap = beside ? height : 0;
  const lead = beside ? height : Math.round(height * 0.5);
  const strip = useMemo(() => stripRects(clips, { width, stageHeight: height }), [clips, width, height]);
  const boxWidth = railWidth(width) || (width >= 520 ? 120 : 72);
  const aspect = aspectNumber(project);
  const hasNotes = scenes.some((scene) => scene.shots.length > 0 && scene.uncoveredBeats.length > 0);
  // The same for every scene, planned or not, so all frames are one size.
  const captioned = useMemo(() => scenes.some((scene) => scene.shots.length > 0), [scenes]);
  const view = useMemo(() => frameView(width, boxWidth, hasNotes ? STAGE.endWidth : 0), [width, boxWidth, hasNotes]);
  const limit = rowLimit(aspect, captioned, view.w);
  const walk = needsWalk(scenes.length, height, limit, STAGE.titledTop);
  const plan = useMemo(() => planStage(scenes.length, { walk, cut: withEdit }, lead), [scenes.length, walk, withEdit, lead]);

  useEffect(() => onStep(step), [step, onStep]);

  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const measure = () =>
      setSize({
        width: stageRef.current?.clientWidth || railHost?.clientWidth || 0,
        height: Math.max(420, scroller.clientHeight - FOOT),
        // The window can be too narrow for cards beside the script, or the script hidden.
        beside: (railHost?.clientWidth ?? 0) >= RAIL_FROM,
      });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    if (stageRef.current) observer.observe(stageRef.current);
    if (railHost) observer.observe(railHost);
    return () => observer.disconnect();
  }, [scrollRef, railHost]);

  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    const outer = outerRef.current;
    if (!scroller || !outer || width === 0) return;
    const script = railHost?.parentElement ?? null;
    let raf = 0;

    const draw = () => {
      raf = 0;
      const top = scroller.getBoundingClientRect().top;
      const onPage = outer.offsetParent !== null;
      // Distance of the stage below the top of the page; zero or less once it is pinned.
      const offset = onPage ? outer.getBoundingClientRect().top - top : Number.POSITIVE_INFINITY;
      const moment = stageAt(plan, -offset);
      const { progress } = moment;
      setLeavingStage(progress.cut > 0);

      // The script's own cards stay until it has left; the stage's take over in the same places.
      const handed = !beside || offset <= -overlap;
      const scriptTop = script?.getBoundingClientRect().top ?? 0;
      const articles = beside && script ? Array.from(script.querySelectorAll<HTMLElement>('[data-scene-index]')) : [];
      // A card's top edge runs on from the rule above its scene.
      const sceneTops = articles.map((el) => el.getBoundingClientRect().top - scriptTop - 1);
      const scriptEnd = articles.length > 0 ? articles[articles.length - 1].getBoundingClientRect().bottom - top : lead + offset - SCRIPT_TAIL;

      // The cards move down for the title of this step as the script leaves with its own.
      const titled = beside ? clamp01((height * 0.5 - scriptEnd) / (height * 0.4)) : 1;
      const rowsTop = mix(STAGE.top, STAGE.titledTop, ease(titled));
      show(titleRef.current, clamp01((titled - 0.7) / 0.3) * (1 - clamp01(progress.cut * 5)));

      const now = performance.now();
      const moved = still ? 1 : Math.min(32, now - drawnAt.current) / 240;
      drawnAt.current = now;
      let settled = true;
      const approach = (value: number, target: number) => {
        const next = target > value ? Math.min(target, value + moved) : Math.max(target, value - moved);
        if (next !== target) settled = false;
        return next;
      };
      visibility.current = shownScenes.map((shown, i) => approach(visibility.current[i] ?? 1, shown ? 1 : 0));
      const restore = still && progress.cut > 0 ? 1 : ease(progress.cut / 0.3);
      const presence = visibility.current.map((value) => mix(1, ease(value), titled * (1 - restore)));
      opened.current = scenes.map((_, i) =>
        approach(opened.current[i] ?? 0, expandedRef.current === i && shownScenes[i] && handed && progress.cut === 0 ? 1 : 0),
      );

      // The scene being read, until the shots take the focus back up to the top.
      const read = sceneTops.reduce(
        (sum, y, i) => (i === 0 ? 0 : sum + clamp01((height * 0.6 - (y + scriptTop - top)) / (height * 0.4))),
        0,
      );
      // The walk keeps its original length, but shares it between the rows still on screen.
      const count = presence.reduce((sum, p) => sum + p, 0);
      const walking = moment.focus * Math.max(0, count - 1) / Math.max(1, scenes.length - 1);
      let focus = beside ? mix(read, walking, ease(-offset / (height * 0.3))) : walking;
      const pick = magnified.current;
      if (pick) {
        const away = Math.abs(scroller.scrollTop - pick.at);
        if (away < 4) pick.arrived = true;
        if (pick.arrived && away >= 240) magnified.current = null;
        else focus = mix(presence.slice(0, pick.scene).reduce((sum, p) => sum + p, 0), focus, clamp01(away / 240));
      }

      const leaving = still ? Math.round(progress.cut) : progress.cut;
      const lap = withEdit ? scroller.querySelector<HTMLElement>('[data-edit-lap]') : null;
      if (lap) overlapEdit(lap, outer, plan);
      if (withEdit && outer.getClientRects().length > 0 && -offset > plan.spans.cut.from - 90) nearEdit.current();
      const cut = lap && stageRef.current && leaving > 0 && leaving < 1 ? measureCut(lap, stageRef.current) : null;
      const known = Boolean(cut && cut.shots.size + cut.scenes.size > 0);
      found.current = !known ? 0 : leaving < 0.05 ? 1 : Math.min(1, found.current + moved);
      if (known && found.current < 1) settled = false;
      /** Where a frame or a heading lands. Nothing once the cut is known not to have it. */
      const landing = (guess: Rect, real: Rect | undefined) => (!known ? guess : real && blend(guess, real, ease(found.current)));
      const arrived = arrivalAt(leaving);
      // The timeline has faded in over the frames by then.
      const covered = leaving === 1 || (known && arrived.tracks === 1);

      if (!settled) schedule();
      const rows = stageRows(scenes.length, height, focus, opened.current.map(ease), presence, limit, rowsTop);
      // One unbroken list, so neighbours share a border.
      const slots = rows.map((row, i): Rect => ({
        x: 0,
        y: row.y,
        w: boxWidth,
        h: row.h + (i < rows.length - 1 ? 1 : 0),
      }));
      // Beside the script the browser itself scrolls and holds the cards, so they never trail the page.
      if (beside && script && railHost) {
        const bottom = height - STAGE.bottom;
        // A scene just added or deleted in the script is not on the stage until it is saved.
        const seats = articles.length === scenes.length ? rows : stageRows(articles.length, height, focus, [], undefined, limit, rowsTop);
        const cards = cardsBesideScript(seats, sceneTops, top - scriptTop, bottom, scriptEnd);
        const end = script.offsetHeight + height;
        railHost.querySelectorAll<HTMLElement>('[data-rail-track]').forEach((rail, i) => {
          const box = rail.firstElementChild as HTMLElement | null;
          const card = cards[i];
          if (!box || !card) return;
          rail.style.top = `${card.track.toFixed(1)}px`;
          rail.style.height = `${(end - card.track).toFixed(1)}px`;
          rail.style.width = `${boxWidth}px`;
          box.style.top = `${seats[i].y.toFixed(1)}px`;
          const next = cards[i + 1];
          // It runs on a little under the next card, which would otherwise come away from it in a fast scroll.
          const under = !next || next.y >= bottom ? 0 : opened.current[i] > 0 ? 1 : Math.min(24, next.h);
          const above = i === 0 ? 12 : 0;
          const below = next ? Math.min(12, Math.max(0, next.y - bottom)) : 12;
          box.style.height = `${(card.h + under).toFixed(1)}px`;
          box.style.borderRadius = `${above}px ${above}px ${below.toFixed(1)}px ${below.toFixed(1)}px`;
          fitCard(box, card.h, boxWidth);
          show(box, handed ? 0 : 1);
        });
      }

      scenes.forEach((scene, i) => {
        const lane = boxes.current[i]?.parentElement;
        if (lane) lane.inert = presence[i] === 0;
        const t = landAt(leaving, i, scenes.length, 0);
        const own = strip.filter((_, k) => clips[k].scene === scene);
        const last = own[own.length - 1];
        const target = landing({ x: own[0].x, y: own[0].y - 28, w: last.x + last.w - own[0].x, h: 24 }, cut?.scenes.get(scene.sceneNode?.id ?? ''));
        // The heading itself lands on the name of the scene, so the card reaches out by its own edge and padding.
        const rect = target ? blend(slots[i], { ...target, x: target.x - 17, w: target.w + 17 }, t) : slots[i];
        const box = boxes.current[i];
        place(box, rect);
        fitCard(box, rect.h, rect.w);
        box?.toggleAttribute('data-flying', t > 0);
        if (box && t > 0) {
          box.style.setProperty('--note', '0');
          // On its way to the timeline it is only a heading.
          box.dataset.picture = 'none';
          box.style.setProperty('--beside', '0px');
          box.style.setProperty('--title', `${mix(Math.min(14, parseFloat(box.style.getPropertyValue('--title'))), 12, t).toFixed(1)}px`);
          box.style.setProperty('--title-lines', '1');
        }
        show(box, (handed && !covered ? 1 : 0) * presence[i] * (target ? 1 : 1 - t));
        if (box) {
          const round = (edge: boolean) => (edge ? '12px' : '0');
          const top = round(presence.findIndex((p) => p > 0.5) === i);
          const bottom = round(presence.map((p) => p > 0.5).lastIndexOf(true) === i);
          box.style.borderRadius = `${top} ${top} ${bottom} ${bottom}`;
        }
      });

      const spaces = scenes.map((scene, i) => {
        const last = frameRect(rows[i], Math.max(1, scene.shots.length) - 1, { viewWidth: view.w, aspect, captioned });
        const content = last.x + last.w;
        const loose = landAt(leaving, i, scenes.length, 0) > 0;
        const shelf = shelves.current[i];
        const origin = { x: view.x - GUTTER, y: rows[i].y - BLEED };
        place(shelf, { ...origin, w: view.w + GUTTER + BLEED, h: rows[i].h + BLEED });
        if (fills.current[i]) fills.current[i].style.width = `${(content + GUTTER + BLEED).toFixed(1)}px`;
        // On the way to the timeline frames leave their row, so it lets go of them and holds its place by hand.
        if (shelf && shelf.hasAttribute('data-loose') !== loose) {
          shelf.toggleAttribute('data-loose', loose);
          shelf.scrollLeft = loose ? 0 : (pans.current[i] ?? 0);
        }
        // Wait for the final frame widths, then leave the shelf to the user.
        if (panToMatch.current && filter !== 'all' && settled && shelf && !loose && shownScenes[i]) {
          const order = scene.shots.findIndex((shot) => matches(shot, filter));
          const slot = frameRect(rows[i], order, { viewWidth: view.w, aspect, captioned });
          shelf.scrollLeft = Math.max(slot.x + slot.w - view.w, Math.min(slot.x, shelf.scrollLeft));
          pans.current[i] = shelf.scrollLeft;
        }
        const pan = Math.min(pans.current[i] ?? 0, Math.max(0, content - view.w));
        const pitch = last.x / Math.max(1, scene.shots.length - 1) || last.w;
        const first = Math.floor((pan + STAGE.frameGap) / pitch);
        const visible = Math.max(1, Math.min(scene.shots.length, Math.ceil(view.w / pitch)));
        const arrival = (order: number) => {
          const t = ease(shotArrival(rows[i].y, scriptEnd, Math.max(0, order - first), visible));
          return still ? Math.round(t) : t;
        };
        const arrived = arrival(first + visible - 1);
        if (shelf) shelf.style.visibility = presence[i] > 0 && arrival(first) > 0 ? 'visible' : 'hidden';
        const pager = pagers.current[i];
        place(pager, { x: view.x, y: rows[i].y, w: view.w, h: last.h });
        show(pager, loose || rows[i].h < Math.min(STAGE.minRow, 84) || content <= view.w + 1 ? 0 : arrived * presence[i]);
        pager?.toggleAttribute('data-before', pan > 4);
        pager?.toggleAttribute('data-after', content - view.w - pan > 4);
        return { origin, pan: loose ? pan : 0, seen: pan, end: Math.min(content - pan, view.w), arrived, arrival };
      });

      if (settled || progress.cut > 0) panToMatch.current = false;

      let inHand: Rect | undefined;
      clips.forEach((clip, k) => {
        const parts = frames.current[k];
        if (!parts?.frame) return;
        const i = clip.scene.index;
        const row = rows[i];
        const away = landAt(leaving, i, scenes.length, clip.count - 1 - clip.order);
        const { origin, pan, seen, end: rowEnd, arrived, arrival } = spaces[i];
        const shown = arrival(clip.order);
        const slot = frameRect(row, clip.order, { viewWidth: view.w, aspect, captioned });
        // It appears where it will stay, growing the last little bit.
        const inset = 0.04 * (1 - shown);
        const from = {
          x: view.x + slot.x - pan + (slot.w * inset) / 2,
          y: slot.y + (slot.h * inset) / 2,
          w: slot.w * (1 - inset),
          h: slot.h * (1 - inset),
        };
        const planId = clip.shot?.plan?.id;
        const target = landing(strip[k], clip.shot ? cut?.shots.get(planId ?? '') : cut?.empty.get(clip.scene.sceneNode?.id ?? ''));
        const onStage = target ? blend(from, target, away) : from;
        if (planId && planId === cut?.inHand) inHand = onStage;
        const rect = { ...onStage, x: onStage.x - origin.x, y: onStage.y - origin.y };
        place(parts.frame, rect);
        // What was scrolled out of sight unrolls as the frames set off, instead of popping up.
        const hidden = away > 0 ? 1 - ease(away * 2) : 0;
        const before = clamp01((seen - slot.x) / slot.w) * hidden;
        const after = clamp01((slot.x + slot.w - seen - view.w) / slot.w) * hidden;
        parts.frame.style.clipPath =
          before + after > 0 ? `inset(0 ${(after * 100).toFixed(1)}% 0 ${(before * 100).toFixed(1)}%)` : '';
        parts.frame.toggleAttribute('data-tiny', rect.w < 56 || rect.h < 28 || leaving > 0);
        parts.frame.toggleAttribute('data-small', rect.w < 56 || rect.h < 60 || leaving > 0);
        show(parts.frame, covered ? 0 : shown * presence[i] * (target ? 1 : 1 - away));
        // A portrait frame is narrow, so its field is taller.
        const field = rect.w < 180 ? rect.h * 0.6 - 6 : Math.min(96, rect.h * 0.6 - 6);
        // Leave the retry icon beside an undescribed shot's field.
        const besideField = parts.describe && parts.problem && rect.w >= 96 && rect.h >= 90;
        place(parts.describe, { x: rect.x + 6, y: rect.y + rect.h - field - 6, w: rect.w - (besideField ? 44 : 12), h: field });
        place(parts.tools, {
          x: besideField ? rect.x + rect.w - 34 : rect.x + 6, y: rect.y + rect.h - 6,
          w: besideField ? 28 : rect.w - 12, h: 0,
        });
        parts.tools?.toggleAttribute('data-narrow', besideField || rect.w < 96 || rect.h < 90);
        parts.tools?.toggleAttribute('data-short', rect.w < 130);
        show(parts.tools, rect.w < 40 || rect.h < 70 || leaving > 0 ? 0 : shown * presence[i]);
        show(parts.describe, rect.w < 96 || rect.h < 90 || leaving > 0 ? 0 : shown * presence[i]);
        const room = captionHeight(row.h, captioned);
        place(parts.caption, { x: rect.x, y: rect.y + rect.h + 4, w: rect.w, h: Math.max(0, room - 4) });
        parts.caption?.toggleAttribute('data-wide', rect.w > 180);
        show(parts.caption, Math.min(shown, clamp01((room - 14) / 8), 1 - clamp01(leaving * 5), before + after > 0 ? 0 : 1, presence[i]));
        if (clip.order === clip.count - 1) {
          const end = ends.current[i];
          place(end, { x: view.x + rowEnd + 12, y: slot.y, w: STAGE.endWidth - 14, h: slot.h });
          show(end, Math.min(arrived, clamp01((slot.h - 40) / 12), 1 - clamp01(leaving * 5), presence[i]));
        }
      });
      if (lap) showArrival(lap, leaving, arrived, cut, inHand);

      setStep(moment.step);
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(draw);
    };
    drawRef.current = draw;
    draw();
    scroller.addEventListener('scroll', schedule, { passive: true });
    script?.addEventListener('focusin', schedule);
    script?.addEventListener('focusout', schedule);
    // Typing, showing or hiding a section moves everything below it.
    const observer = new ResizeObserver(schedule);
    if (script) observer.observe(script);
    observer.observe(outer);
    // Scenes added, deleted or reordered bring cards that have no place yet.
    const cards = new MutationObserver(draw);
    if (railHost) cards.observe(railHost, { childList: true, subtree: true });
    // The editor opens on its own time. Its parts take their places as they come.
    const editor = new MutationObserver(schedule);
    const lap = scroller.querySelector('[data-edit-lap]');
    if (lap) editor.observe(lap, { childList: true, subtree: true });
    return () => {
      cards.disconnect();
      editor.disconnect();
      if (raf) cancelAnimationFrame(raf);
      scroller.removeEventListener('scroll', schedule);
      script?.removeEventListener('focusin', schedule);
      script?.removeEventListener('focusout', schedule);
      observer.disconnect();
    };
  }, [scrollRef, railHost, plan, clips, scenes, strip, width, height, beside, overlap, lead, boxWidth, view, aspect, captioned, limit, still, withEdit, shownScenes, filter]);

  useLayoutEffect(() => {
    expandedRef.current = expanded;
    drawRef.current();
  }, [expanded]);

  // Scenes on the page are at least as tall as their cards, so a short one stays level with its own.
  useLayoutEffect(() => {
    const script = railHost?.parentElement;
    if (!script || !beside) return;
    // An empty script has the page to itself.
    const row = scenes.length === 0 ? height : Math.min(limit, (height - STAGE.top - STAGE.bottom) / scenes.length);
    script.style.setProperty('--scene-height', `${Math.ceil(row >= STAGE.minRow ? row : 170)}px`);
    return () => {
      script.style.removeProperty('--scene-height');
    };
  }, [railHost, beside, height, limit, scenes.length]);

  const scrollToStage = useCallback(
    (position: number, behavior?: ScrollBehavior) => {
      const scroller = scrollRef.current;
      const outer = outerRef.current;
      if (!scroller || !outer) return 0;
      const start = outer.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
      const top = Math.round(start + position);
      scroller.scrollTo({ top, behavior });
      return top;
    },
    [scrollRef],
  );

  const goTo = useCallback(
    (target: StageStep, behavior?: ScrollBehavior) => {
      scrollToStage(target === 'cut' ? plan.length : walkTo(plan, 0), behavior);
    },
    [plan, scrollToStage],
  );

  const revealShot = useCallback((index: number, planId?: string | null) => {
    const shot = planId && scenes[index]?.shots.find((entry) => entry.plan?.id === planId);
    if (!shownScenes[index] || (shot && !matches(shot, filter))) {
      // The room transition measures its destination immediately after the update.
      panToMatch.current = false;
      visibility.current = [];
      setFilter('all');
      return true;
    }
    return false;
  }, [scenes, shownScenes, filter]);

  const positionFor = useCallback((index: number, planId?: string) => {
    panToMatch.current = false;
    if (revealShot(index, planId) || filter === 'all') return walkTo(plan, index);
    const rank = shownScenes.slice(0, index).filter(Boolean).length;
    return walkTo({ ...plan, sceneCount: shownCount }, rank);
  }, [filter, plan, revealShot, shownCount, shownScenes]);

  const showScene = useCallback(
    (index: number, behavior?: ScrollBehavior) => {
      const scroller = scrollRef.current;
      const outer = outerRef.current;
      if (!scroller || !outer) return;
      const now = scroller.getBoundingClientRect().top - outer.getBoundingClientRect().top;
      const { shots, cut } = plan.spans;
      const last = withEdit ? cut.from : plan.length;
      const here = now >= shots.to && now <= last && plan.spans.walk.from === plan.spans.walk.to;
      const position = positionFor(index);
      const at = here ? now : position;
      magnified.current = { scene: index, at: scrollToStage(at, behavior), arrived: false };
      drawRef.current();
    },
    [plan, withEdit, scrollRef, scrollToStage, positionFor],
  );

  const showShot = useCallback(
    (index: number, planId?: string, cover = false) => {
      const at = positionFor(index, planId);
      magnified.current = { scene: index, at: scrollToStage(at, still ? 'instant' : 'smooth'), arrived: false };
      drawRef.current();
      if (!planId && !cover) return;
      const lane = shelves.current[index];
      if (!lane) return;
      const frame = planId && lane.querySelector<HTMLElement>(`[data-shot-frame="${CSS.escape(planId)}"]`)?.closest<HTMLElement>('button');
      const reveal = () => {
        if (!frame) return;
        const seen = lane.getBoundingClientRect();
        const box = frame.getBoundingClientRect();
        lane.scrollLeft += Math.min(0, box.left - seen.left - GUTTER) + Math.max(0, box.right - seen.right + BLEED);
      };
      // A long film changes the width of the frames as their scene comes into focus.
      reveal();
      const until = performance.now() + 1500;
      const settle = () => {
        const field = planId && lane.querySelector<HTMLElement>(`[data-describe="${CSS.escape(planId)}"] textarea`);
        const wanted = cover ? ends.current[index]?.querySelector('button')
          : field && getComputedStyle(field).visibility === 'visible' ? field : frame;
        if (!wanted) {
          if (performance.now() < until) requestAnimationFrame(settle);
          return;
        }
        const arrived = getComputedStyle(wanted).visibility === 'visible' && magnified.current?.arrived !== false;
        if (arrived || performance.now() > until) {
          reveal();
          wanted.focus({ preventScroll: true });
        } else requestAnimationFrame(settle);
      };
      requestAnimationFrame(settle);
    },
    [positionFor, scrollToStage, still],
  );

  const foldedPanel = openSceneState !== null && !shownScenes[openSceneState.index];
  const closeScene = useCallback(
    async (returnFocus = false) => {
      if (openSceneState === null) return;
      if (onFlushScene && !(await onFlushScene())) {
        if (foldedPanel) setFilter('all');
        return;
      }
      const closedIndex = openSceneState.index;
      setOpenSceneState((current) => current === openSceneState ? null : current);
      if (returnFocus) {
        requestAnimationFrame(() => {
          boxes.current[closedIndex]
            ?.querySelector<HTMLElement>('[data-scene-settings-trigger]')
            ?.focus({ preventScroll: true });
        });
      }
    },
    [openSceneState, onFlushScene, foldedPanel],
  );

  useEffect(() => {
    if (foldedPanel) void closeScene();
  }, [foldedPanel, closeScene]);

  const openScene = useCallback(
    async (index: number, options?: OpenScene) => {
      const token = ++openingRef.current;
      if (openSceneState !== null && openSceneState.index !== index) {
        if (onFlushScene && !(await onFlushScene())) return;
        if (token !== openingRef.current) return;
      }
      if (step === 'cut') {
        suppressCutCloseRef.current = true;
      }
      showScene(index);
      setOpenSceneState({
        index,
        panel: options?.panel ?? 'settings',
        focusDirection: Boolean(options?.focusDirection),
      });
    },
    [openSceneState, onFlushScene, step, showScene],
  );

  useEffect(() => {
    if (step !== 'cut') {
      suppressCutCloseRef.current = false;
      return;
    }
    if (!suppressCutCloseRef.current && openSceneState !== null) {
      void closeScene();
    }
  }, [step, openSceneState, closeScene]);

  useImperativeHandle(
    ref,
    () => ({
      revealShot,
      showScene,
      openScene: (index, options) => {
        void openScene(index, options);
      },
      showShot,
      goTo,
    }),
    [revealShot, showScene, openScene, showShot, goTo],
  );

  const open = (clip: Clip, from: HTMLElement | null) => {
    if (!clip.shot) {
      void actions.planShots([clip.scene]);
      return;
    }
    onOpenRoom(
      {
        sceneIndex: clip.scene.index,
        planId: clip.shot.plan?.id ?? null,
        step: shotStatus(clip.shot).step,
      },
      from,
    );
  };

  const shotsLabel = (n: number) => `${n} ${n === 1 ? 'shot' : 'shots'}`;
  const choice = (value: 'camera' | 'take', label: string, icon: React.ReactNode) => ({
    value,
    label: `${label}, ${shotsLabel(counts[value])}`,
    disabled: counts[value] === 0,
    content: <>{width < 520 ? icon : label} {counts[value]}</>,
  });

  const card = (i: number) => {
    const readable = boxWidth >= 190 && step !== 'cut';
    const pills: React.ReactNode[] = [];
    const icons: React.ReactNode[] = [];
    for (const node of [scenes[i].sceneNode, scenes[i].previsNode]) {
      if (!readable || !node) continue;
      const named = variantsOf(project, node).length > 1 || Boolean(customLabel(node));
      const slot = named ? pills : icons;
      slot.push(
        <BranchPill key={node.stage} iconOnly={!named} project={project} node={node} of={`scene ${i + 1}`} onUpdateProject={onUpdateProject} />,
      );
    }
    return (
      <div
        ref={(el) => {
          boxes.current[i] = el;
        }}
        data-scene-card={i}
        data-title-length={scenes[i].scriptScene.slugline.length}
        data-note-length={scenes[i].scriptScene.objective.length}
        className={cn(
          CARD,
          'absolute top-0 transition-colors duration-fast hover:bg-surface',
        )}
      >
        <SceneCard
          scene={scenes[i]}
          expanded={expanded === i && readable}
          settingsOpen={openSceneState?.index === i && openSceneState.panel === 'settings'}
          actions={step === 'cut' ? undefined : sceneActions({ scene: scenes[i], primary: i === nextScene, actions })}
          variants={icons}
          pill={pills.length > 0 && pills}
          onToggle={readable ? () => setExpanded(expanded === i ? null : i) : undefined}
          onToggleSettings={() => {
            if (openSceneState?.index === i && openSceneState.panel === 'settings') {
              void closeScene();
            } else {
              void openScene(i);
            }
          }}
          onOpenScript={() => onOpenScript(i)}
        />
      </div>
    );
  };

  return (
    <div
      ref={outerRef}
      data-film-stage={step}
      className="pointer-events-none relative"
      style={{ height: height + plan.length, marginTop: -overlap }}
    >
      {withEdit && (
        <div
          data-step-anchor="edit"
          data-turn={plan.spans.cut.to - plan.spans.cut.from}
          aria-hidden="true"
          className="absolute"
          style={{ top: plan.spans.cut.to }}
        />
      )}
      <div ref={stageRef} className="sticky top-0" style={{ height }}>
        <div ref={titleRef} className="absolute inset-x-0 top-6 flex items-center justify-between">
          <StepTitle>Shots</StepTitle>
          <SegmentedControl
            label="Show shots"
            className={cn('pointer-events-auto flex-nowrap whitespace-nowrap', width < 520 && '[&_button]:px-2')}
            variant="inset"
            value={filter}
            options={[
              { value: 'all', label: 'All' },
              choice('camera', 'Needs a camera', <Camera aria-hidden="true" />),
              choice('take', 'Needs a take', <Clapperboard aria-hidden="true" />),
            ]}
            onValueChange={(value) => {
              magnified.current = null;
              panToMatch.current = value !== 'all';
              setFilter(value as ShotFilter);
            }}
          />
        </div>
        <div className="sr-only" role="status">
          {shotsLabel(counts[filter])} in {shownCount} {shownCount === 1 ? 'scene' : 'scenes'}
        </div>
        <ol>
          {scenes.map((scene, i) => {
            const title = scene.scriptScene.slugline || `Scene ${i + 1}`;
            const versions = scene.previsVersions;
            const unheard = scene.uncoveredBeats;
            return (
              <li key={scene.scriptScene.id} data-lane-index={i} aria-label={`Scene ${i + 1}: ${title}`}>
                {card(i)}
                <div
                  ref={(el) => {
                    shelves.current[i] = el;
                  }}
                  data-shot-shelf={i}
                  onScroll={(e) => {
                    const shelf = e.currentTarget;
                    if (shelf.hasAttribute('data-loose')) return;
                    pans.current[i] = shelf.scrollLeft;
                    drawRef.current();
                  }}
                  className="pointer-events-auto absolute left-0 top-0 overflow-x-auto overflow-y-hidden overscroll-x-contain [scrollbar-width:none] data-[loose]:pointer-events-none data-[loose]:overflow-visible"
                >
                  <div
                    ref={(el) => {
                      fills.current[i] = el;
                    }}
                    aria-hidden="true"
                    className="h-px"
                  />
                  {clips.map((clip, k) =>
                    clip.scene !== scene ? null : (
                      <ClipFrame
                        key={clip.id}
                        project={project}
                        clip={clip}
                        draftStill={drafts[clip.shot?.plan?.id ?? '']}
                        stacked={step !== 'cut' && versions.length > 1}
                        dimmed={
                          dimmed?.has(planKey(scene.sceneNode?.id ?? '', clip.shot?.plan?.id ?? '')) ||
                          (!leavingStage && !!clip.shot && !matches(clip.shot, filter))
                        }
                        parts={(frames.current[k] ??= {})}
                        take={step !== 'cut' && clip.shot?.shotNode && (
                          <TakePill project={project} shot={clip.shot.shotNode} of={`shot ${clip.order + 1} of scene ${i + 1}`}
                            onUpdateProject={onUpdateProject} onMakeTake={() => open(clip, null)} className="pointer-events-auto h-[18px]" />
                        )}
                        describing={step !== 'cut'}
                        tools={
                          clip.shot && step !== 'cut'
                            ? shotTools({ scene, shot: clip.shot, order: clip.order, actions, onOpen: () => open(clip, null) })
                            : null
                        }
                        onDescribe={(planId, text) => actions.describe(scene, planId, text)}
                        onOpen={(from) => open(clip, from)}
                      />
                    ),
                  )}
                </div>
                <div
                  ref={(el) => {
                    pagers.current[i] = el;
                  }}
                  className="group/pager pointer-events-none absolute left-0 top-0 flex items-center justify-between px-2"
                >
                  {([-1, 1] as const).map((way) => (
                    <button
                      key={way}
                      type="button"
                      aria-label={`${way < 0 ? 'Earlier' : 'More'} shots in scene ${i + 1}`}
                      onClick={() => {
                        const shelf = shelves.current[i];
                        shelf?.scrollBy({ left: way * shelf.clientWidth * 0.8, behavior: still ? 'auto' : 'smooth' });
                      }}
                      className={cn(
                        'pointer-events-auto invisible flex size-8 items-center justify-center rounded-full border border-control bg-surface text-text-primary shadow-lg transition-colors duration-fast hover:bg-hover focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-focus',
                        way < 0 ? 'group-data-[before]/pager:visible' : 'group-data-[after]/pager:visible',
                      )}
                    >
                      {way < 0 ? (
                        <ChevronLeft className="size-4" aria-hidden="true" />
                      ) : (
                        <ChevronRight className="size-4" aria-hidden="true" />
                      )}
                    </button>
                  ))}
                </div>
                <div
                  ref={(el) => {
                    ends.current[i] = el;
                  }}
                  className="pointer-events-auto absolute left-0 top-0 flex flex-col items-start justify-center gap-1.5 text-xs text-text-muted"
                >
                  {step !== 'cut' && scene.shots.length > 0 && unheard.length > 0 && (
                    <>
                      <span title={`Dialogue and sound no shot covers yet:\n${unheard.map(beatText).join('\n')}`}>
                        {unheard.length} script {unheard.length === 1 ? 'line has' : 'lines have'} no shot
                      </span>
                      <button
                        type="button"
                        onClick={() => void actions.addShot(scene, unheard)}
                        className="rounded text-left text-text-primary underline decoration-white/30 underline-offset-4 hover:decoration-current focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus"
                      >
                        Add a shot for {unheard.length === 1 ? 'it' : 'them'}
                      </button>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ol>

        {openSceneState !== null && renderScene && scenes[openSceneState.index] && (() => {
          const activeScene = scenes[openSceneState.index];
          const readableCards = boxWidth >= 190 && step !== 'cut';
          const content = renderScene(activeScene, {
            panel: openSceneState.panel,
            focusDirection: openSceneState.focusDirection,
            onClose: () => void closeScene(true),
          });
          if (!content) return null;
          return (
            <div
              role="group"
              aria-label={openSceneState.panel === 'shots' ? `Shots of scene ${activeScene.index + 1}` : `Scene ${activeScene.index + 1} settings`}
              onKeyDown={(e) => {
                // A menu inside the panel closes on its own Escape.
                if (e.key === 'Escape' && !e.defaultPrevented) {
                  e.stopPropagation();
                  void closeScene(true);
                }
              }}
              style={{
                left: readableCards ? boxWidth + GUTTER : 0,
                right: 0,
                top: STAGE.titledTop,
                maxHeight: height - STAGE.titledTop,
              }}
              className="pointer-events-auto absolute z-30 overflow-y-auto rounded-xl border border-subtle bg-surface p-5 shadow-2xl"
            >
              <div className="mb-4 flex items-center justify-between gap-3 border-b border-subtle pb-3">
                <h3 className="min-w-0 truncate text-heading font-semibold text-text-primary">
                  Scene {activeScene.index + 1}: {activeScene.scriptScene.slugline || 'Untitled'}
                </h3>
                <button
                  type="button"
                  onClick={() => void closeScene(true)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-subtle px-2.5 py-1 text-sm font-medium text-text-secondary transition hover:bg-hover hover:text-text-primary"
                >
                  <X className="size-3.5" aria-hidden="true" />
                  <span>Close</span>
                </button>
              </div>
              {content}
            </div>
          );
        })()}
      </div>
    </div>
  );
}

const BADGE = 'absolute left-1.5 top-1.5 max-w-[calc(100%-12px)] truncate rounded bg-black/70 px-1.5 text-xs leading-[18px] text-white group-data-[small]:hidden';

function ClipFrame({
  project,
  clip,
  draftStill,
  stacked,
  dimmed,
  parts,
  take: takePill,
  describing,
  tools,
  onDescribe,
  onOpen,
}: {
  project: FilmProject;
  clip: Clip;
  /** Its camera as it is set up now, while nobody has approved it. */
  draftStill?: string;
  /** Other previs versions lie behind this one. */
  stacked: boolean;
  dimmed?: boolean;
  parts: FrameParts;
  /** The take the film plays, beside the shot's name. A narrow frame only has room for how many there are. */
  take?: React.ReactNode;
  /** A shot without a description can be described right here. */
  describing: boolean;
  /** Tools at the foot of the frame. */
  tools: React.ReactNode;
  onDescribe: (planId: string, text: string) => Promise<boolean>;
  onOpen: (from: HTMLElement | null) => void;
}) {
  const { shot, scene, order } = clip;
  const [editing, setEditing] = useState(false);
  const frameClass =
    'pointer-events-auto absolute left-0 top-0 rounded-md text-left focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-focus';
  if (!shot) {
    const { planning } = scene;
    const working = planning?.state === 'working';
    const again = planning ? 'Try again' : 'Plan the shots';
    return (
      <button
        ref={(el) => {
          parts.frame = el;
        }}
        type="button"
        disabled={working}
        onClick={(e) => onOpen(e.currentTarget)}
        aria-label={working ? `Planning the shots for scene ${scene.index + 1}` : `Plan the shots for scene ${scene.index + 1}`}
        title={planning?.error}
        className={cn(
          frameClass,
          'group flex flex-col items-center justify-center gap-1.5 overflow-hidden border border-dashed border-control px-3 text-center text-xs text-text-muted hover:text-text-primary',
        )}
      >
        {planning?.error && <span className="line-clamp-2 text-warning group-data-[tiny]:hidden">{planning.error}</span>}
        <span className="flex max-w-full items-center gap-1.5">
          {working ? (
            <Loader2 className="size-3.5 shrink-0 animate-spin" aria-hidden="true" />
          ) : (
            <Plus className="size-3.5 shrink-0" aria-hidden="true" />
          )}
          <span className="line-clamp-2 group-data-[tiny]:hidden">{working ? 'Planning the shots…' : again}</span>
        </span>
      </button>
    );
  }
  const progress = shotStatus(shot);
  const heard = shot.beats.filter(isHeard);
  const badge = shotBadge(shot, Boolean(draftStill));
  const marks = shotMarks(shot);
  const summary = [
    marks.described ? 'Described' : 'Description missing',
    marks.camera ? 'camera ready' : 'camera missing',
    marks.take ? 'take ready' : 'take missing',
  ];
  // A frame awaiting approval precedes the camera, but the cut still uses the approved picture.
  const waitingFrame = shot.hasFrames && shot.bestLayer !== 'take' && shot.bestLayer !== 'keyframe'
    ? workingFrame(shot.shotNode)?.mediaUrl : undefined;
  const picture = waitingFrame ? { previewPath: waitingFrame }
    : draftStill && (shot.bestLayer === 'sketch' || shot.bestLayer === 'slate') ? { schematicUrl: draftStill } : shot;
  return (
    <>
      <button
        ref={(el) => {
          parts.frame = el;
        }}
        type="button"
        aria-label={`Open shot ${order + 1}, ${shot.label}. ${progress.label}. ${summary.join(', ')}`}
        title={[`${shot.label} (${shot.durationSec.toFixed(1)}s). ${progress.label}`, ...heard.map(beatText)].join('\n')}
        onClick={(e) => onOpen(e.currentTarget.querySelector<HTMLElement>('[data-shot-frame]'))}
        className={cn(
          'group peer',
          frameClass,
          stacked && 'shadow-[4px_-4px_0_-1px_#111,4px_-4px_0_0_rgba(255,255,255,.22)]',
        )}
      >
        <span
          data-shot-frame={shot.plan?.id ?? shot.id}
          className={cn('absolute inset-0 block overflow-hidden rounded-md bg-black transition-opacity duration-normal', dimmed && 'opacity-25')}
        >
          <ShotPicture project={project} shot={picture} className="absolute inset-0 size-full bg-black object-cover" />
          {badge && (
            <span className={cn(BADGE, progress.tone === 'warning' && 'text-warning')}>
              {badge}
            </span>
          )}
          <span className="absolute inset-0 rounded-md ring-1 ring-inset ring-white/15 transition-shadow duration-normal group-hover:ring-white/50" />
        </span>
      </button>
      {tools && (
        <div
          ref={(el) => {
            parts.tools = el;
            parts.problem = Boolean(el?.querySelector('[role="alert"]'));
          }}
          className="group/tools pointer-events-auto absolute left-0 top-0"
        >
          {/* Grows up from the foot of the frame. */}
          <div className="absolute inset-x-0 bottom-0 flex justify-start">{tools}</div>
        </div>
      )}
      {shot.plan && (editing || (describing && !shot.plan.action.trim())) && (
        <div
          ref={(el) => {
            parts.describe = el;
          }}
          data-describe={shot.plan.id}
          className="pointer-events-auto absolute left-0 top-0"
        >
          <DescribeShot
            label={`Describe shot ${order + 1} of scene ${scene.index + 1}`}
            action={shot.plan.action}
            onSave={(text) => onDescribe(shot.plan!.id, text)}
            onEditing={setEditing}
          />
        </div>
      )}
      <span
        ref={(el) => {
          parts.caption = el;
        }}
        className="group/caption pointer-events-none absolute left-0 top-0 block overflow-hidden text-xs leading-[18px] peer-hover:[&_[data-status]]:opacity-100 peer-focus-visible:[&_[data-status]]:opacity-100"
      >
        <span className={cn('flex h-[18px] items-center gap-1.5 transition-opacity duration-normal', dimmed && 'opacity-25')}>
          <span className="font-mono tabular-nums text-text-muted">{order + 1}</span>
          <span className="min-w-0 truncate text-text-primary">{shot.label}</span>
          {takePill && (
            <span className="ml-auto flex min-w-0 max-w-[60%] shrink-0 group-data-[wide]/caption:ml-0 [&_[data-pill-name]]:hidden group-data-[wide]/caption:[&_[data-pill-name]]:inline">
              {takePill}
            </span>
          )}
          {heard[0] && (heard[0].kind === 'dialogue'
            ? <MessageSquareQuote className="size-3 shrink-0 text-text-muted" aria-hidden="true" />
            : <Volume2 className="size-3 shrink-0 text-text-muted" aria-hidden="true" />)}
          <span className="flex-1" />
          {shot.status.state === 'running' && <Loader2 className="size-3 shrink-0 animate-spin" aria-hidden="true" />}
          {/* What to do next shows on the frame itself, or when pointed at; only a problem stays on show. */}
          <span
            data-status
            className={cn('hidden shrink-0 transition-opacity duration-fast group-data-[wide]/caption:inline', TONE[progress.tone], progress.tone !== 'warning' && 'opacity-0')}
          >
            {progress.label}
          </span>
        </span>
        <span aria-hidden="true" className="mt-1 flex gap-1">
          {[marks.described, marks.camera, marks.take].map((done, i) => (
            <span key={i} className={cn('h-[3px] flex-1', done ? 'bg-text-primary' : 'bg-control')} />
          ))}
        </span>
      </span>
    </>
  );
}
