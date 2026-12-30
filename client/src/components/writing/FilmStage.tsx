import React, { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { effectiveShotAspectRatio } from '../../../../server/src/domain/aspectRatio';
import type { FilmProject } from '../../types';
import { planKey } from '../cast/castModel';
import { cn } from '../ui/cn';
import { SegmentedControl } from '../ui/segmented-control';
import { StepTitle } from '../variants/VariantPill';
import { measureCut, showArrival } from './cutArrival';
import type { PipelineFlowModel, SceneFlowEntry, SceneRailStation, SceneShotEntry } from './pipelineFlowModel';
import { prefersReducedMotion } from './roomMorph';
import { MissingLines, PlanCard, ShotCard } from './scene/BoardFrames';
import { SceneButton } from './scene/SceneActions';
import { SceneLine, STAYS } from './scene/SceneLine';
import { SetCamerasNotice } from './SetCameras';
import { filterCounts, matches, scenesShown, type ShotFilter } from './shotFilter';
import { STAGE_NAME, STAGES } from './shotStages';
import { shotStatus } from './shotStatus';
import type { StageActions } from './useStageActions';
import { useDraftStills } from './useDraftStills';
import {
  STAGE,
  arrivalAt,
  blend,
  boardFrames,
  ease,
  landAt,
  mix,
  planStage,
  stripRects,
  travelled,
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
  /** The camera was asked for, so it is set up if there is none. Left out when passing by; never kept. */
  opened?: 'asked';
}

/** What opens under the scene's line: the scene's settings, or its shot list. */
type ScenePanel = 'settings' | 'shots';
interface OpenScene {
  panel?: ScenePanel;
  focusDirection?: boolean;
}

export interface FilmStageHandle {
  /** Lets go of the filter if it hides or dims this shot. */
  revealShot: (index: number, planId?: string | null) => void;
  /** Brings one scene into view. */
  showScene: (index: number, behavior?: ScrollBehavior) => void;
  openScene: (index: number, options?: OpenScene) => void;
  /** Brings a shot into view, ready to work on. With `cover`, the first line no shot shows. Otherwise the scene. */
  showShot: (index: number, planId?: string, cover?: boolean, behavior?: ScrollBehavior) => void;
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

function aspectNumber(project: FilmProject): number {
  const [w, h] = effectiveShotAspectRatio(undefined, project.aspectRatio).split(':').map(Number);
  return w / h;
}

/** Lays the editor over the last stretch of the stage's scroll, from where the frames leave to the end. */
function overlapEdit(lap: HTMLElement, outer: HTMLElement, plan: StagePlan) {
  // Hidden until shots are planned: then it has no place, and Edit follows the script.
  const shown = outer.getClientRects().length > 0;
  const above = lap.previousElementSibling?.getBoundingClientRect().bottom ?? 0;
  const start = outer.getBoundingClientRect().top + plan.cut.from;
  const pull = shown ? `${Math.round(start - above)}px` : '';
  if (lap.style.marginTop !== pull) lap.style.marginTop = pull;
  const room = lap.querySelector<HTMLElement>(':scope > [data-edit-room]');
  const height = shown ? `${plan.length - plan.cut.from}px` : '';
  if (room && room.style.height !== height) room.style.height = height;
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

const FLOWN = ['transform', 'width', 'height', 'opacity', 'visibility'] as const;
/** The size a scene's heading has over the timeline, against its size on the board. */
const HEADING_SCALE = 12 / 16;

/**
 * The board of every shot, scene under scene. It scrolls like any page; at its end it stays, and the frames land in the
 * editor's timeline. That journey is drawn from the scroll offset alone, so scrolling back rewinds it.
 */
export function FilmStage({
  project,
  flowModel,
  withEdit,
  actions,
  nextScene,
  active = true,
  scrollRef,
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
  const lanes = useRef<Array<HTMLElement | null>>([]);
  const [size, setSize] = useState({ width: 0, view: 0, board: 0 });
  const [step, setStep] = useState<StageStep>('shots');
  const [leavingStage, setLeavingStage] = useState(false);
  const [openPanel, setOpenPanel] = useState<{ index: number; panel: ScenePanel; focusDirection: boolean } | null>(null);
  const openingRef = useRef(0);
  const counts = useMemo(() => filterCounts(scenes), [scenes]);
  const [filter, setFilter] = useState<ShotFilter>('all');
  if (filter !== 'all' && !counts[filter]) setFilter('all');
  const shownScenes = useMemo(() => scenesShown(scenes, filter), [scenes, filter]);
  const shownCount = shownScenes.filter(Boolean).length;
  /** How far the frames have turned from the place the timeline was expected in to where it is. */
  const found = useRef(0);
  const nearEdit = useRef(onNearEdit);
  nearEdit.current = onNearEdit;
  const [reduced] = useState(prefersReducedMotion);

  const clips = useMemo<Clip[]>(() => {
    const seconds = new Map(combinedCut.map((clip) => [clip.sceneIndex, clip.durationSec]));
    return scenes.flatMap((scene): Clip[] =>
      scene.shots.length > 0
        ? scene.shots.map((shot, order) => ({ id: shot.id, scene, order, count: scene.shots.length, shot, durationSec: shot.durationSec }))
        : [{ id: scene.scriptScene.id, scene, order: 0, count: 1, durationSec: seconds.get(scene.index) ?? 10 }],
    );
  }, [scenes, combinedCut]);

  const drafts = useDraftStills(project, flowModel, active);
  const { width, view, board } = size;
  const aspect = aspectNumber(project);
  const { columns, frameWidth } = boardFrames(width, aspect);
  const narrow = columns === undefined;
  // On a phone the frames of a scene are cut off by their own row, and could not leave it.
  const still = reduced || narrow;
  const plan = useMemo(() => planStage(board, view, withEdit), [board, view, withEdit]);

  useEffect(() => onStep(step), [step, onStep]);

  useLayoutEffect(() => {
    const stage = stageRef.current;
    // The page around it has no ref yet the first time.
    const scroller = stage?.closest('main');
    if (!scroller || !stage) return;
    const measure = () => setSize((now) => {
      const next = { width: stage.clientWidth, view: scroller.clientHeight, board: stage.offsetHeight };
      return next.width === now.width && next.view === now.view && next.board === now.board ? now : next;
    });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    const outer = outerRef.current;
    const stage = stageRef.current;
    if (!scroller || !outer || !stage || width === 0) return;
    let raf = 0;
    let drawnAt = 0;
    let flown = true;

    const draw = () => {
      raf = 0;
      const lap = withEdit ? scroller.querySelector<HTMLElement>('[data-edit-lap]') : null;
      if (lap) overlapEdit(lap, outer, plan);
      if (outer.getClientRects().length === 0) return;
      const scroll = scroller.getBoundingClientRect().top - outer.getBoundingClientRect().top;
      const progress = travelled(plan, scroll);
      setLeavingStage(progress > 0);
      setStep(progress > 0.5 ? 'cut' : 'shots');
      if (withEdit && scroll > plan.cut.from - 90) nearEdit.current();
      const leaving = still ? Math.round(progress) : progress;
      stage.toggleAttribute('data-flying', leaving > 0);

      const frames = clips.map((clip) => stage.querySelector<HTMLElement>(`[data-slot="${CSS.escape(clip.id)}"] > [data-board-frame]`));
      const headings = lanes.current.slice(0, scenes.length).map((lane) => lane?.querySelector<HTMLElement>('[data-scene-heading]') ?? null);
      if (leaving === 0) {
        if (flown) {
          for (const el of [...frames, ...headings]) for (const name of FLOWN) el?.style.removeProperty(name);
          for (const el of headings) el?.style.removeProperty('max-width');
        }
        flown = false;
        found.current = 0;
        if (lap) showArrival(lap, 0, arrivalAt(0), null, undefined);
        return;
      }
      flown = true;

      const now = performance.now();
      const moved = still ? 1 : Math.min(32, now - drawnAt) / 240;
      drawnAt = now;
      const cut = lap && leaving < 1 ? measureCut(lap, stage) : null;
      const known = Boolean(cut && cut.shots.size + cut.scenes.size > 0);
      found.current = !known ? 0 : leaving < 0.05 ? 1 : Math.min(1, found.current + moved);
      if (known && found.current < 1) schedule();
      /** Where a frame or a heading lands. Nothing once the cut is known not to have it. */
      const landing = (guess: Rect, real: Rect | undefined) => (!known ? guess : real && blend(guess, real, ease(found.current)));
      const arrived = arrivalAt(leaving);
      // The timeline has faded in over the frames by then.
      const covered = leaving === 1 || (known && arrived.tracks === 1);

      // Everything is measured first: the board keeps the places of its frames while they are away.
      const origin = stage.getBoundingClientRect();
      const local = (el: Element | null | undefined): Rect | undefined => {
        if (!el) return undefined;
        const box = el.getBoundingClientRect();
        return { x: box.left - origin.left, y: box.top - origin.top, w: box.width, h: box.height };
      };
      const slots = frames.map((frame) => local(frame?.parentElement));
      const titles = headings.map((heading) => local(heading?.parentElement));
      const numbers = headings.map((heading) => local(heading?.previousElementSibling));
      const strip = stripRects(clips, { width, stageHeight: view }).map((rect) => ({ ...rect, y: rect.y + board - view }));

      headings.forEach((heading, i) => {
        const line = titles[i];
        const number = numbers[i];
        if (!heading || !line || !number) return;
        const t = landAt(leaving, i, scenes.length, 0);
        const own = strip.filter((_, k) => clips[k].scene === scenes[i]);
        const last = own[own.length - 1];
        const target = landing({ x: own[0].x, y: own[0].y - 28, w: last.x + last.w - own[0].x, h: 24 }, cut?.scenes.get(scenes[i].sceneNode?.id ?? ''));
        const from = { x: number.x + number.w + 12, y: line.y + (line.h - 24) / 2 };
        const scale = mix(1, HEADING_SCALE, t);
        if (target) {
          // The text is centred in its line, on the board and over the timeline.
          const to = { x: target.x, y: target.y + (target.h - 24 * HEADING_SCALE) / 2 };
          heading.style.transformOrigin = '0 0';
          heading.style.transform = `translate(${(mix(from.x, to.x, t) - from.x).toFixed(1)}px, ${(mix(from.y, to.y, t) - from.y).toFixed(1)}px) scale(${scale.toFixed(4)})`;
          heading.style.maxWidth = `${mix(line.w, Math.max(24, target.w / scale), t).toFixed(1)}px`;
        }
        // One that a filter folded away appears on the way.
        const opacity = covered ? 0 : Math.min(shownScenes[i] ? 1 : t, target ? 1 : 1 - t);
        heading.style.opacity = opacity.toFixed(3);
        heading.style.visibility = opacity > 0.02 ? 'visible' : 'hidden';
      });

      let inHand: Rect | undefined;
      clips.forEach((clip, k) => {
        const frame = frames[k];
        const slot = slots[k];
        if (!frame || !slot) return;
        const i = clip.scene.index;
        const t = landAt(leaving, i, scenes.length, clip.count - 1 - clip.order);
        const planId = clip.shot?.plan?.id;
        const target = landing(strip[k], clip.shot ? cut?.shots.get(planId ?? '') : cut?.empty.get(clip.scene.sceneNode?.id ?? ''));
        const rect = target ? blend(slot, target, t) : slot;
        if (planId && planId === cut?.inHand) inHand = rect;
        const opacity = covered ? 0 : Math.min(shownScenes[i] ? 1 : t, target ? 1 : 1 - t);
        frame.style.transform = `translate(${(rect.x - slot.x).toFixed(1)}px, ${(rect.y - slot.y).toFixed(1)}px)`;
        frame.style.width = `${rect.w.toFixed(1)}px`;
        frame.style.height = `${rect.h.toFixed(1)}px`;
        frame.style.opacity = opacity.toFixed(3);
        frame.style.visibility = opacity > 0.02 ? 'visible' : 'hidden';
      });
      if (lap) showArrival(lap, leaving, arrived, cut, inHand);
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(draw);
    };
    draw();
    scroller.addEventListener('scroll', schedule, { passive: true });
    // Typing, showing or hiding a section moves everything below it.
    const observer = new ResizeObserver(schedule);
    observer.observe(outer);
    for (const section of outer.closest('[data-section]')?.parentElement?.children ?? []) observer.observe(section);
    // The editor opens on its own time. Its parts take their places as they come.
    const editor = new MutationObserver(schedule);
    const lap = scroller.querySelector('[data-edit-lap]');
    if (lap) editor.observe(lap, { childList: true, subtree: true });
    return () => {
      editor.disconnect();
      if (raf) cancelAnimationFrame(raf);
      scroller.removeEventListener('scroll', schedule);
      observer.disconnect();
    };
  }, [scrollRef, plan, clips, scenes, width, view, board, still, withEdit, shownScenes]);

  /** Scrolls to a place on the board, measured from its top. */
  const scrollTo = useCallback((position: number, behavior?: ScrollBehavior) => {
    const scroller = scrollRef.current;
    const outer = outerRef.current;
    if (!scroller || !outer) return;
    const start = outer.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
    scroller.scrollTo({ top: Math.round(start + position), behavior });
  }, [scrollRef]);

  const goTo = useCallback(
    (target: StageStep, behavior?: ScrollBehavior) => scrollTo(target === 'cut' ? plan.length : 0, behavior),
    [plan, scrollTo],
  );

  /** Scrolls only as far as needed to see part of a scene, with the scene's line over it where both fit. */
  const reveal = useCallback((index: number, part: HTMLElement | null | undefined, behavior?: ScrollBehavior, toTop = false) => {
    const scroller = scrollRef.current;
    const outer = outerRef.current;
    const stage = stageRef.current;
    const lane = lanes.current[index];
    if (!scroller || !outer || !stage || !lane) return;
    const top = stage.getBoundingClientRect().top;
    const at = (part ?? lane.querySelector<HTMLElement>('[data-scene-card]') ?? lane).getBoundingClientRect();
    const line = lane.getBoundingClientRect().top - top - STAGE.header;
    const scroll = scroller.getBoundingClientRect().top - outer.getBoundingClientRect().top;
    const from = at.top - top;
    const to = at.bottom - top;
    // The tools lie over the foot of the page.
    const room = scroller.clientHeight - 80;
    const seen = scroll >= 0 && scroll <= plan.cut.from && from >= scroll + STAGE.header && to <= scroll + room;
    if (!seen || toTop) scrollTo(Math.max(0, Math.min(plan.cut.from, to - line <= room ? line : from - STAGE.header - 48)), behavior);
    const shelf = part?.closest<HTMLElement>('[data-shot-shelf]');
    if (shelf && part) {
      const row = shelf.getBoundingClientRect();
      shelf.scrollLeft += Math.min(0, at.left - row.left) + Math.max(0, at.right - row.right);
    }
  }, [scrollRef, plan, scrollTo]);

  const revealShot = useCallback((index: number, planId?: string | null) => {
    const shot = planId && scenes[index]?.shots.find((entry) => entry.plan?.id === planId);
    if (shownScenes[index] && !(shot && !matches(shot, filter))) return false;
    setFilter('all');
    return true;
  }, [scenes, shownScenes, filter]);

  /** Waits for the board to be laid out again when something on it has just changed. */
  const latest = useRef(reveal);
  latest.current = reveal;
  const afterLayout = (run: () => void) => requestAnimationFrame(() => requestAnimationFrame(run));
  const behaviour: ScrollBehavior = reduced ? 'instant' : 'smooth';

  const showScene = useCallback((index: number, behavior?: ScrollBehavior) => {
    const show = () => latest.current(index, null, behavior);
    if (revealShot(index)) afterLayout(show);
    else show();
  }, [revealShot]);

  const showShot = useCallback((index: number, planId?: string, cover = false, behavior: ScrollBehavior = behaviour) => {
    const show = () => {
      const lane = lanes.current[index];
      const frame = planId ? lane?.querySelector<HTMLElement>(`[data-shot-frame="${CSS.escape(planId)}"]`)?.closest<HTMLElement>('button') : null;
      const missing = cover ? lane?.querySelector<HTMLElement>('[data-missing-line]') : null;
      latest.current(index, frame?.parentElement ?? missing, behavior);
      const field = planId ? lane?.querySelector<HTMLElement>(`[data-describe="${CSS.escape(planId)}"] textarea`) : null;
      (field ?? frame ?? missing)?.focus({ preventScroll: true });
    };
    if (revealShot(index, planId)) afterLayout(show);
    else show();
  }, [revealShot, behaviour]);

  const foldedPanel = openPanel !== null && !shownScenes[openPanel.index];
  const closeScene = useCallback(async (returnFocus = false) => {
    if (openPanel === null) return;
    if (onFlushScene && !(await onFlushScene())) {
      if (foldedPanel) setFilter('all');
      return;
    }
    setOpenPanel((current) => (current === openPanel ? null : current));
    if (returnFocus) {
      requestAnimationFrame(() => lanes.current[openPanel.index]?.querySelector<HTMLElement>('[data-scene-tools]')?.focus({ preventScroll: true }));
    }
  }, [openPanel, onFlushScene, foldedPanel]);

  useEffect(() => {
    if (foldedPanel) void closeScene();
  }, [foldedPanel, closeScene]);

  const openScene = useCallback(async (index: number, options?: OpenScene) => {
    const token = ++openingRef.current;
    if (openPanel !== null && openPanel.index !== index) {
      if (onFlushScene && !(await onFlushScene())) return;
      if (token !== openingRef.current) return;
    }
    revealShot(index);
    setOpenPanel({ index, panel: options?.panel ?? 'settings', focusDirection: Boolean(options?.focusDirection) });
    afterLayout(() => latest.current(index, null, behaviour, true));
  }, [openPanel, onFlushScene, revealShot, behaviour]);

  // Going on to Edit puts away what was open here. Opening it from there comes back first.
  const wasCut = useRef(false);
  useEffect(() => {
    if (step === 'cut' && !wasCut.current && openPanel !== null) void closeScene();
    wasCut.current = step === 'cut';
  }, [step, openPanel, closeScene]);

  useImperativeHandle(ref, () => ({
    revealShot,
    showScene,
    openScene: (index, options) => void openScene(index, options),
    showShot,
    goTo,
  }), [revealShot, showScene, openScene, showShot, goTo]);

  const open = (scene: SceneFlowEntry, shot: SceneShotEntry, from: HTMLElement | null) =>
    onOpenRoom({ sceneIndex: scene.index, planId: shot.plan?.id ?? null, step: shotStatus(shot).step }, from);

  const shotsLabel = (n: number) => `${n} ${n === 1 ? 'shot' : 'shots'}`;

  return (
    <div
      ref={outerRef}
      data-film-stage={step}
      className="relative"
      style={{ height: board ? Math.max(board, view) + plan.length - Math.max(0, board - view) : undefined }}
    >
      {withEdit && (
        <div
          data-step-anchor="edit"
          data-turn={plan.cut.to - plan.cut.from}
          aria-hidden="true"
          className="absolute"
          style={{ top: plan.cut.to }}
        />
      )}
      {/* Taller than the page, so it is held by its foot: it scrolls until its end is in view, and stays there. */}
      <div ref={stageRef} className="group/stage sticky pb-24 data-[flying]:pointer-events-none" style={{ top: Math.min(0, view - board), minHeight: view || undefined }}>
        <div className={cn('sticky top-0 z-20 flex items-center justify-between gap-3 bg-[var(--project-body-background)]', STAYS)} style={{ height: STAGE.header }}>
          <StepTitle className={narrow ? 'sr-only' : undefined}>Shots</StepTitle>
          {!narrow && <div className="mr-auto min-w-0"><SetCamerasNotice project={project} /></div>}
          <SegmentedControl
            label="Show shots"
            className={cn('flex-nowrap whitespace-nowrap', narrow && 'w-full [&_button]:h-11 [&_button]:flex-1 [&_button]:px-2')}
            variant="inset"
            value={filter}
            options={(['all', ...STAGES] as const).map((value) => ({
              value,
              label: `${value === 'all' ? 'All' : `Needs a ${value}`}, ${shotsLabel(counts[value])}`,
              disabled: value !== 'all' && counts[value] === 0,
              content: <>{value === 'all' ? 'All' : STAGE_NAME[value]} {counts[value]}</>,
            }))}
            onValueChange={(value) => {
              setFilter(value as ShotFilter);
              const scroller = scrollRef.current;
              const outer = outerRef.current;
              // Other scenes are under the title now, so the list starts from its top.
              if (scroller && outer && outer.getBoundingClientRect().top < scroller.getBoundingClientRect().top) goTo('shots', 'instant');
            }}
          />
        </div>
        {narrow && <SetCamerasNotice project={project} />}
        <div className="sr-only" role="status">
          {shotsLabel(counts[filter])} in {shownCount} {shownCount === 1 ? 'scene' : 'scenes'}
        </div>
        <ol>
          {scenes.map((scene, i) => {
            const id = scene.scriptScene.id;
            const shown = shownScenes[i];
            const panel = openPanel?.index === i && renderScene?.(scene, {
              panel: openPanel.panel,
              focusDirection: openPanel.focusDirection,
              onClose: () => void closeScene(true),
            });
            return (
              <li
                key={id}
                ref={(el) => {
                  lanes.current[i] = el;
                }}
                data-lane-index={i}
                aria-label={`Scene ${i + 1}: ${scene.scriptScene.slugline || 'Untitled'}`}
                inert={!shown}
                // Folded away it still holds its frames, which leave for Edit with the others.
                className={cn(shown ? 'pb-5' : 'invisible h-0 overflow-clip group-data-[flying]/stage:overflow-visible')}
              >
                <SceneLine
                  project={project}
                  scene={scene}
                  actions={actions}
                  primary={i === nextScene}
                  narrow={narrow}
                  onOpenScript={() => onOpenScript(i)}
                  onToggleSettings={() => void (openPanel?.index === i && openPanel.panel === 'settings' ? closeScene() : openScene(i))}
                  onUpdateProject={onUpdateProject}
                />
                {panel && openPanel && (
                  <div
                    role="group"
                    aria-label={openPanel.panel === 'shots' ? `Shots of scene ${i + 1}` : `Scene ${i + 1} settings`}
                    onKeyDown={(e) => {
                      // A menu inside the panel closes on its own Escape.
                      if (e.key === 'Escape' && !e.defaultPrevented) {
                        e.stopPropagation();
                        void closeScene(true);
                      }
                    }}
                    className={cn('relative mb-4 rounded-xl border border-subtle bg-surface p-5 pr-16', STAYS)}
                  >
                    <button
                      type="button"
                      aria-label="Close"
                      title="Close"
                      onClick={() => void closeScene(true)}
                      className="absolute right-3 top-3 grid size-9 place-items-center rounded-md text-text-muted hover:bg-hover hover:text-text-primary focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus"
                    >
                      <X className="size-4" aria-hidden="true" />
                    </button>
                    {panel}
                  </div>
                )}
                <div
                  data-shot-shelf={i}
                  className={cn('gap-x-3 gap-y-4', narrow ? 'flex snap-x snap-proximity overflow-x-auto [scrollbar-width:none] [&>*]:shrink-0 [&>*]:snap-start' : 'grid')}
                  style={narrow ? undefined : { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
                >
                  {(scene.shots.length ? scene.shots : [undefined]).map((shot, order) => (
                    <div key={shot?.id ?? id} className="min-w-0" style={{ width: frameWidth }}>
                      {shot ? (
                        <ShotCard
                          project={project}
                          scene={scene}
                          shot={shot}
                          order={order}
                          slot={shot.id}
                          aspect={aspect}
                          draftStill={drafts[shot.plan?.id ?? '']}
                          dimmed={dimmed?.has(planKey(scene.sceneNode?.id ?? '', shot.plan?.id ?? '')) || (!leavingStage && !matches(shot, filter))}
                          actions={actions}
                          onOpen={(from) => open(scene, shot, from)}
                          onUpdateProject={onUpdateProject}
                        />
                      ) : <PlanCard scene={scene} slot={id} aspect={aspect} onPlan={() => void actions.planShots([scene])} />}
                    </div>
                  ))}
                  <MissingLines scene={scene} aspect={aspect} width={frameWidth} actions={actions} />
                </div>
                {narrow && <div className={cn('mt-3 flex gap-2', STAYS)}><SceneButton scene={scene} actions={actions} primary={i === nextScene} className="h-11 flex-1" /></div>}
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
