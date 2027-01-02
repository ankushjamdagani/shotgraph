import React, { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { effectiveShotAspectRatio } from '../../../../server/src/domain/aspectRatio';
import type { FilmProject } from '../../types';
import { planKey } from '../cast/castModel';
import { cn } from '../ui/cn';
import { usePhone } from '../ui/usePhone';
import { SegmentedControl } from '../ui/segmented-control';
import { StepTitle } from '../variants/VariantPill';
import { measureCut, showArrival } from './cutArrival';
import { FilmMap } from './FilmMap';
import { sceneColor } from './filmMapModel';
import type { PipelineFlowModel, SceneFlowEntry, SceneRailStation, SceneShotEntry } from './pipelineFlowModel';
import { prefersReducedMotion } from './roomMorph';
import { PhoneFilter, PhoneScenes } from './PhoneShots';
import { MissingLines, PlanCard, ShotCard } from './scene/BoardFrames';
import { PhoneCard } from './scene/PhoneCard';
import { SceneButton } from './scene/SceneActions';
import { SceneLine } from './scene/SceneLine';
import { SetCamerasNotice } from './SetCameras';
import { StepNotice } from './StepNotice';
import { useAiAction } from '../ai/useAiAction';
import { filterCounts, matches, scenesShown, type ShotFilter } from './shotFilter';
import { STAGE_NAME, STAGES, type ShotStage } from './shotStages';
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
  /** The timeline is open, so the map of the film grows into it at the end. */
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
  /** The map is about to leave for the timeline, so the editor should open. */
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

/** Lays the editor over the last stretch of the stage's scroll, from where the map leaves to the end. */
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
  /** Absent for a scene with no shots, which has one empty bar on the map. */
  shot?: SceneShotEntry;
  durationSec: number;
}

interface Resting { el: HTMLElement; rect?: Rect }

/** Where a shot opens when one of its stages was being looked at on its card. */
const PLACE: Record<ShotStage, Pick<RoomTarget, 'step' | 'view'>> = {
  camera: { step: 'previs' },
  frame: { step: 'shots', view: 'frame' },
  take: { step: 'shots', view: 'take' },
};

/**
 * The board of every shot, scene under scene, with the map of the film over it. It scrolls like any page; at its end it
 * stays, and the bars of the map grow into the clips of the editor's timeline. That journey is drawn from the scroll
 * offset alone, so scrolling back rewinds it.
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
  const boardRef = useRef<HTMLOListElement>(null);
  const titleRef = useRef<HTMLDivElement>(null);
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
  const [current, setCurrent] = useState(0);
  /** The shot that plays on its card. `on` goes on to the next of its scene. */
  const [playing, setPlaying] = useState<{ scene: number; id: string; on: boolean }>();
  /** How far the bars have turned from the place the timeline was expected in to where it is. */
  const found = useRef(0);
  const nearEdit = useRef(onNearEdit);
  nearEdit.current = onNearEdit;
  const [reduced] = useState(prefersReducedMotion);

  const clips = useMemo<Clip[]>(() => {
    const seconds = new Map(combinedCut.map((clip) => [clip.sceneIndex, clip.durationSec]));
    return scenes.flatMap((scene): Clip[] =>
      scene.shots.length > 0
        ? scene.shots.map((shot) => ({ id: shot.id, scene, shot, durationSec: shot.durationSec }))
        : [{ id: scene.scriptScene.id, scene, durationSec: seconds.get(scene.index) ?? 10 }],
    );
  }, [scenes, combinedCut]);

  const drafts = useDraftStills(project, flowModel, active);
  const { width, view, board } = size;
  const aspect = aspectNumber(project);
  const phone = usePhone();
  const { columns, frameWidth } = phone ? { columns: width < STAGE.rowsFrom ? 2 : 4 } : boardFrames(width, aspect);
  const header = phone ? STAGE.phoneHeader : STAGE.header;
  const narrow = phone || columns === undefined;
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
    /** The map where it belongs, measured as it sets off. Bars on their way have no place to measure. */
    let rest: { bars: Resting[]; lines: Resting[]; numbers: HTMLElement[] } | undefined;

    const putBack = () => {
      for (const el of stage.querySelectorAll<HTMLElement>('[data-map-bar], [data-map-line], [data-map-number]')) {
        for (const name of ['transform', 'transform-origin', 'border-radius', 'opacity']) el.style.removeProperty(name);
      }
      rest = undefined;
    };
    const leave = (el: HTMLElement | null, opacity: number) => {
      if (!el) return;
      el.style.opacity = opacity < 1 ? opacity.toFixed(3) : '';
      el.style.visibility = opacity > 0 ? '' : 'hidden';
    };
    const place = ({ el, rect }: Resting, to: Rect | undefined, t: number, opacity: number) => {
      el.style.opacity = opacity.toFixed(3);
      if (!rect || !to || rect.w === 0 || rect.h === 0) return rect;
      const at = blend(rect, to, t);
      el.style.transformOrigin = '0 0';
      el.style.borderRadius = '0';
      el.style.transform = `translate(${(at.x - rect.x).toFixed(1)}px, ${(at.y - rect.y).toFixed(1)}px) scale(${(at.w / rect.w).toFixed(4)}, ${(at.h / rect.h).toFixed(4)})`;
      return at;
    };
    putBack();

    const draw = () => {
      raf = 0;
      const lap = withEdit ? scroller.querySelector<HTMLElement>('[data-edit-lap]') : null;
      if (lap) overlapEdit(lap, outer, plan);
      if (outer.getClientRects().length === 0) return;
      const top = scroller.getBoundingClientRect().top;
      const scroll = top - outer.getBoundingClientRect().top;
      const progress = travelled(plan, scroll);
      setLeavingStage(progress > 0);
      setStep(progress > 0.5 ? 'cut' : 'shots');
      if (withEdit && scroll > plan.cut.from - 90) nearEdit.current();
      const leaving = reduced ? Math.round(progress) : progress;
      stage.toggleAttribute('data-flying', leaving > 0);
      leave(boardRef.current, 1 - ease(leaving / 0.3));
      leave(titleRef.current, 1 - ease(leaving / 0.2));
      if (leaving === 0) {
        if (rest) putBack();
        found.current = 0;
        if (lap) showArrival(lap, 0, arrivalAt(0), null, undefined);
        const line = top + header + 60;
        let under = Math.max(0, shownScenes.indexOf(true));
        lanes.current.slice(0, scenes.length).forEach((lane, i) => { if (shownScenes[i] && lane && lane.getBoundingClientRect().top <= line) under = i; });
        setCurrent(under);
        return;
      }

      const now = performance.now();
      const moved = reduced ? 1 : Math.min(32, now - drawnAt) / 240;
      drawnAt = now;
      const cut = lap && leaving < 1 ? measureCut(lap, stage) : null;
      const known = Boolean(cut && cut.shots.size + cut.empty.size > 0);
      found.current = !known ? 0 : leaving < 0.05 ? 1 : Math.min(1, found.current + moved);
      if (known && found.current < 1) schedule();
      /** Where a bar or a scene's line lands. Nothing once the cut is known not to have it. */
      const landing = (guess: Rect, real: Rect | undefined) => (!known ? guess : real && blend(guess, real, ease(found.current)));
      const arrived = arrivalAt(leaving);
      // The timeline has faded in over the bars by then.
      const covered = leaving === 1 || (known && arrived.tracks === 1);

      const origin = stage.getBoundingClientRect();
      if (!rest) {
        const measured = (name: string) => [...stage.querySelectorAll<HTMLElement>(`[${name}]`)].map((el): Resting => {
          const box = el.getBoundingClientRect();
          return { el, rect: { x: box.left - origin.left, y: box.top - origin.top, w: box.width, h: box.height } };
        });
        rest = { bars: measured('data-map-bar'), lines: measured('data-map-line'), numbers: [...stage.querySelectorAll<HTMLElement>('[data-map-number]')] };
      }
      const strip = stripRects(clips, { width, stageHeight: view }).map((rect) => ({ ...rect, y: rect.y + board - view }));
      const t = landAt(leaving);
      let inHand: Rect | undefined;
      rest.bars.forEach((bar, k) => {
        const clip = clips[k];
        if (!clip) return;
        const planId = clip.shot?.plan?.id;
        const target = landing(strip[k], clip.shot ? cut?.shots.get(planId ?? '') : cut?.empty.get(clip.scene.sceneNode?.id ?? ''));
        const at = place(bar, target, t, covered ? 0 : target ? 1 : 1 - t);
        const picture = bar.el.firstElementChild as HTMLElement | null;
        if (picture && at && bar.rect) {
          picture.style.opacity = ease((t - 0.1) / 0.6).toFixed(3);
          // The bar is stretched, so its picture is drawn narrower by as much and keeps its shape.
          picture.style.backgroundSize = `${((at.h * aspect * bar.rect.w) / at.w).toFixed(2)}px 100%`;
        }
        if (planId && planId === cut?.inHand) inHand = at;
      });
      let first = 0;
      rest.lines.forEach((line, i) => {
        const scene = scenes[i];
        if (!scene) return;
        const own = strip.slice(first, first + Math.max(1, scene.shots.length));
        first += own.length;
        const last = own[own.length - 1];
        const name = cut?.scenes.get(scene.sceneNode?.id ?? '');
        const target = landing({ x: own[0].x, y: own[0].y - 28, w: last.x + last.w - own[0].x, h: 2 }, name && { ...name, h: 2 });
        place(line, target, t, covered ? 0 : target ? 1 : 1 - t);
      });
      for (const number of rest.numbers) number.style.opacity = (1 - ease(leaving / 0.2)).toFixed(3);
      if (lap) showArrival(lap, leaving, arrived, cut, inHand);
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(draw);
    };
    draw();
    scroller.addEventListener('scroll', schedule, { passive: true });
    // Typing, showing or hiding a section moves everything below it.
    const observer = new ResizeObserver(() => { if (rest) putBack(); schedule(); });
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
  }, [scrollRef, plan, clips, scenes, width, view, board, aspect, reduced, withEdit, shownScenes, header]);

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
    const line = lane.getBoundingClientRect().top - top - header;
    const scroll = scroller.getBoundingClientRect().top - outer.getBoundingClientRect().top;
    const from = at.top - top;
    const to = at.bottom - top;
    // The tools lie over the foot of the page.
    const room = scroller.clientHeight - 80;
    const seen = scroll >= 0 && scroll <= plan.cut.from && from >= scroll + header && to <= scroll + room;
    if (!seen || toTop) scrollTo(Math.max(0, Math.min(plan.cut.from, to - line <= room ? line : from - header - 48)), behavior);
    const shelf = part?.closest<HTMLElement>('[data-shot-shelf]');
    if (shelf && part) {
      const row = shelf.getBoundingClientRect();
      shelf.scrollLeft += Math.min(0, at.left - row.left) + Math.max(0, at.right - row.right);
    }
  }, [scrollRef, plan, scrollTo, header]);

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

  const open = (scene: SceneFlowEntry, shot: SceneShotEntry, from: HTMLElement | null, stage?: ShotStage) =>
    onOpenRoom({ sceneIndex: scene.index, planId: shot.plan?.id ?? null, ...(stage ? PLACE[stage] : { step: shotStatus(shot).step }) }, from);

  const changeFilter = (value: ShotFilter) => {
    setFilter(value);
    const scroller = scrollRef.current;
    const outer = outerRef.current;
    // Other scenes are under the title now, so the list starts from its top.
    if (scroller && outer && outer.getBoundingClientRect().top < scroller.getBoundingClientRect().top) goTo('shots', 'instant');
  };

  const away = leavingStage || !active;
  const playingShown = playing && !away && shownScenes[playing.scene]
    && scenes[playing.scene]?.shots.some((shot) => shot.id === playing.id && matches(shot, filter));
  if (playing && !playingShown) setPlaying(undefined);
  const played = (scene: SceneFlowEntry, id: string, ended: boolean) => {
    const shots = scene.shots.filter((shot) => matches(shot, filter));
    const next = shots[shots.findIndex((shot) => shot.id === id) + 1];
    setPlaying((now) => (now?.id !== id || now.scene !== scene.index ? now : ended && now.on && next ? { ...now, id: next.id } : undefined));
  };

  const takeAction = useAiAction(project, 'take.generate', onUpdateProject);
  const needsTakeModel = !takeAction.loading && takeAction.options.length === 0
    && scenes.some((scene) => scene.shots.some((shot) => shot.bestLayer !== 'take'));
  const noVideoModel = needsTakeModel ? (
    <StepNotice
      muted
      label="No video model is connected"
      onOpen={() => window.dispatchEvent(new CustomEvent('studio:open-settings'))}
    />
  ) : null;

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
        <div
          className="sticky top-0 z-20 [@media(max-height:479px)]:relative bg-[var(--project-body-background)] before:absolute before:inset-y-0 before:-left-[100vw] before:-right-[100vw] before:-z-10 before:bg-[var(--project-body-background)]"
          style={{ height: header }}
        >
        <div ref={titleRef} className="flex h-[60px] items-center justify-between gap-3">
          <StepTitle className={narrow ? 'sr-only' : undefined}>Shots</StepTitle>
          {!narrow && <div className="mr-auto flex min-w-0 items-center gap-4"><SetCamerasNotice project={project} />{noVideoModel}</div>}
          {phone ? <PhoneFilter filter={filter} counts={counts} onFilter={changeFilter} /> : <SegmentedControl
            label="Show shots"
            className={cn('flex-nowrap whitespace-nowrap', narrow && 'w-full overflow-x-auto [scrollbar-width:none] [&_button]:h-11 [&_button]:flex-1 [&_button]:px-2')}
            variant="inset"
            value={filter}
            options={(['all', 'waiting', ...STAGES] as const).map((value) => ({
              value,
              label: `${value === 'all' ? 'All' : value === 'waiting' ? 'Waiting for you' : `Needs a ${value}`}, ${shotsLabel(counts[value])}`,
              disabled: value !== 'all' && counts[value] === 0,
              content: <>{value === 'all' ? 'All' : value === 'waiting' ? (narrow ? 'Waiting' : 'Waiting for you') : narrow ? STAGE_NAME[value] : `Needs ${value}`} <span className="font-mono opacity-75">{counts[value]}</span></>,
            }))}
            onValueChange={(value) => changeFilter(value as ShotFilter)}
          />}
        </div>
        <FilmMap project={project} flow={flowModel} current={current} filter={filter} drafts={drafts} away={away} flying={leavingStage} onScene={showScene} onShot={(index, planId) => showShot(index, planId)} />
        {phone && <PhoneScenes scenes={scenes} current={current} onScene={showScene} />}
        </div>
        {narrow && <SetCamerasNotice project={project} />}
        {narrow && noVideoModel}
        <div className="sr-only" role="status">
          {shotsLabel(counts[filter])} in {shownCount} {shownCount === 1 ? 'scene' : 'scenes'}
        </div>
        <ol ref={boardRef}>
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
                hidden={!shown}
                className="relative isolate pb-[26px] pt-[18px]"
              >
                <div aria-hidden="true" className="absolute inset-y-0 -left-[100vw] -right-[100vw] -z-10"
                  style={{ background: `linear-gradient(180deg, ${sceneColor(scene)}8c 0, ${sceneColor(scene)}33 110px, ${sceneColor(scene)}00 250px)` }} />
                <SceneLine
                  project={project}
                  scene={scene}
                  actions={actions}
                  primary={i === nextScene}
                  narrow={narrow}
                  phone={phone}
                  shown={scene.shots.filter((shot) => matches(shot, filter)).length}
                  playing={playing?.scene === i && playing.on}
                  onPlay={() => {
                    const first = scene.shots.find((shot) => matches(shot, filter));
                    setPlaying(playing?.scene === i && playing.on || !first ? undefined : { scene: i, id: first.id, on: true });
                  }}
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
                    className="relative mb-4 rounded-xl border border-subtle bg-surface p-5 pr-16"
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
                  className={cn('gap-3', phone && 'gap-y-5', !columns ? 'flex snap-x snap-proximity overflow-x-auto [scrollbar-width:none] [&>*]:shrink-0 [&>*]:snap-start' : 'grid')}
                  style={!columns ? undefined : { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
                >
                  {(scene.shots.length ? scene.shots : [undefined]).map((shot, order) => (
                    <div key={shot?.id ?? id} hidden={Boolean(shot && !matches(shot, filter))} className="min-w-0" style={{ width: frameWidth }}>
                      {shot && phone ? (
                        <PhoneCard project={project} scene={scene} shot={shot} order={order} aspect={aspect} draftStill={drafts[shot.plan?.id ?? '']}
                          dimmed={dimmed?.has(planKey(scene.sceneNode?.id ?? '', shot.plan?.id ?? '')) ?? false} playing={playing?.id === shot.id && playing.scene === i} onPlayed={(ended) => played(scene, shot.id, ended)}
                          onOpen={(from) => open(scene, shot, from)} />
                      ) : shot ? (
                        <ShotCard
                          project={project}
                          scene={scene}
                          shot={shot}
                          order={order}
                          aspect={aspect}
                          draftStill={drafts[shot.plan?.id ?? '']}
                          dimmed={dimmed?.has(planKey(scene.sceneNode?.id ?? '', shot.plan?.id ?? '')) ?? false}
                          playing={playing?.id === shot.id && playing.scene === i}
                          onPlay={() => setPlaying({ scene: i, id: shot.id, on: false })}
                          onPlayed={(ended) => played(scene, shot.id, ended)}
                          actions={actions}
                          onOpen={(from, stage) => open(scene, shot, from, stage)}
                          onUpdateProject={onUpdateProject}
                        />
                      ) : <PlanCard scene={scene} aspect={aspect} onPlan={() => void actions.planShots([scene])} />}
                    </div>
                  ))}
                  {filter === 'all' && <MissingLines scene={scene} aspect={aspect} width={frameWidth} actions={actions} />}
                </div>
                {narrow && <div className="mt-3 flex gap-2"><SceneButton scene={scene} actions={actions} primary={i === nextScene} onlyWork={phone} className="h-11 flex-1" /></div>}
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
