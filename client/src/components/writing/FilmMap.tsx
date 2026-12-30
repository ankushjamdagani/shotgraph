import { useEffect, useMemo, useRef, useState } from 'react';
import type { FilmProject } from '../../types';
import { resolveMediaPreviewSrc } from '../../utils/storyboardPreview';
import { cn } from '../ui/cn';
import { layMap, sceneColor, sceneSeconds } from './filmMapModel';
import { workingFrame, type PipelineFlowModel, type SceneShotEntry } from './pipelineFlowModel';
import { SCREENPLAY_FONT } from './sceneCard';
import { matches, waitsForYou, type ShotFilter } from './shotFilter';
import { ShotPicture } from './ShotFrame';
import { STAGE_BAR, shotTone } from './StageBars';

const FOCUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus';
const TONE_WORDS = { done: 'Finished', waiting: 'Waits for you', make: 'To be made', later: 'To be made' };
const isVideo = (path?: string) => Boolean(path && /\.(mp4|webm|mov)(\?|$)/i.test(path));

/** A still of the shot, side by side as in the timeline. A take has none of its own, so its frame stands for it. */
function BarPicture({ project, shot, draft }: { project: FilmProject; shot: SceneShotEntry; draft?: string }) {
  const still = isVideo(shot.previewPath) || (shot.hasFrames && !shot.dots.keyframe) ? workingFrame(shot.shotNode)?.mediaUrl : shot.previewPath;
  // The diagram of a plan is drawn to its own shape and would be squeezed in a stretched bar.
  const src = resolveMediaPreviewSrc(project.id, still) ?? draft;
  return src ? <span className="absolute inset-0 bg-left bg-repeat-x opacity-0" style={{ backgroundImage: `url("${src}")` }} /> : null;
}

/** Four small pictures side by side. */
const POP = 600;

/**
 * The whole film as a strip: a bar for every shot, as wide as it is long, coloured by what it needs. Pointing at a scene
 * shows its shots, and pressing it goes there. On the way into Edit the bars themselves become the clips of the timeline.
 */
export function FilmMap({ project, flow, current, planId, filter = 'all', drafts, away, flying, onScene, onShot, className }: {
  project: FilmProject;
  flow: PipelineFlowModel;
  /** The scene being looked at. */
  current: number;
  /** The open shot. */
  planId?: string | null;
  filter?: ShotFilter;
  /** Pictures of cameras nobody has approved, by plan. */
  drafts?: Record<string, string>;
  /** There is nothing to point at now. */
  away?: boolean;
  /** They carry the pictures of their shots into the timeline. */
  flying?: boolean;
  onScene: (index: number) => void;
  onShot: (index: number, planId: string) => void;
  className?: string;
}) {
  const nav = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(0);
  const [open, setOpen] = useState<number>();
  const timer = useRef<number>(undefined);
  const { scenes } = flow;
  useEffect(() => {
    const el = nav.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    return () => { observer.disconnect(); window.clearTimeout(timer.current); };
  }, []);
  const places = useMemo(() => layMap(scenes.map(sceneSeconds), width, current), [scenes, width, current]);
  // The pointer may cross a gap on its way into the preview.
  const point = (index: number | undefined, wait: number) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOpen(index), wait);
  };
  const close = () => { window.clearTimeout(timer.current); setOpen(undefined); };
  /** Focus coming back from a preview that was closed does not open it again. */
  const returning = useRef(false);
  const focusScene = (index: number) => nav.current?.querySelectorAll<HTMLElement>('[data-map-scene]')[index]?.focus();
  const shown = !away && open !== undefined && places[open] ? scenes[open] : undefined;
  const popWidth = Math.min(POP, width);

  return (
    <nav
      ref={nav}
      aria-label="Map of the film"
      data-film-map
      className={cn('relative h-[52px]', className)}
      onPointerLeave={() => point(undefined, 140)}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) close(); }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || open === undefined) return;
        event.preventDefault();
        event.stopPropagation();
        if (document.activeElement?.closest('[data-map-preview]')) {
          returning.current = true;
          focusScene(open);
          returning.current = false;
        }
        close();
      }}
    >
      {places.map((place, i) => {
        const scene = scenes[i];
        const waiting = scene.shots.filter(waitsForYou).length;
        const here = i === current;
        return (
          <button
            key={scene.scriptScene.id}
            type="button"
            data-map-scene={i}
            tabIndex={here || (current >= places.length && i === 0) ? 0 : -1}
            aria-current={here ? 'true' : undefined}
            aria-label={`Go to scene ${i + 1}, ${scene.scriptScene.slugline || 'Untitled'}. ${waiting} waiting`}
            onPointerEnter={(event) => { if (event.pointerType === 'mouse') point(i, open === undefined ? 160 : 40); }}
            onFocus={(event) => { if (!returning.current && event.currentTarget.matches(':focus-visible')) setOpen(i); }}
            onKeyDown={(event) => {
              const to = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: places.length - 1 }[event.key];
              if (to !== undefined) {
                event.preventDefault();
                focusScene(Math.min(places.length - 1, Math.max(0, to)));
              } else if (event.key === 'ArrowDown') {
                event.preventDefault();
                nav.current?.querySelector<HTMLElement>('[data-map-preview] button')?.focus();
              }
            }}
            onClick={() => { point(undefined, 0); onScene(i); }}
            className={cn('absolute top-0 h-full rounded-[5px] text-text-muted hover:text-text-primary', FOCUS, open === i && 'bg-hover')}
            style={{ left: place.x, width: place.w }}
          >
            <span className="absolute inset-x-0 top-2 flex h-3.5 gap-px">
              {scene.shots.length ? scene.shots.map((shot) => {
                const left = !matches(shot, filter);
                return (
                  <span
                    key={shot.id}
                    data-map-bar={shot.id}
                    data-map-plan={shot.plan?.id}
                    data-map-left={left || undefined}
                    className={cn('relative h-full min-w-0 rounded-[1px]', left ? 'bg-hover' : STAGE_BAR[shotTone(shot)], shot.plan && shot.plan.id === planId && 'outline outline-2 outline-text-primary')}
                    style={{ flex: `${shot.durationSec || 1} 1 0` }}
                  >
                    {flying && <BarPicture project={project} shot={shot} draft={shot.bestLayer === 'sketch' || shot.bestLayer === 'slate' ? drafts?.[shot.plan?.id ?? ''] : undefined} />}
                  </span>
                );
              }) : <span data-map-bar={scene.scriptScene.id} className="h-full flex-1 rounded-[1px] border border-dashed border-control" />}
            </span>
            <span data-map-line={i} className="absolute inset-x-0 top-[27px] h-0.5" style={{ backgroundColor: sceneColor(scene) }} />
            {place.numbered && (
              <span data-map-number className={cn('absolute left-1/2 top-8 -translate-x-1/2 rounded px-1.5 font-mono text-xs font-semibold tabular-nums leading-[18px]', here && 'bg-text-primary text-app')}>
                {i + 1}
              </span>
            )}
          </button>
        );
      })}
      {shown && open !== undefined && (
        <div
          data-map-preview
          onPointerEnter={() => window.clearTimeout(timer.current)}
          className="absolute top-[52px] z-30 max-h-[60vh] overflow-y-auto rounded-[10px] border border-control bg-card p-3.5 shadow-2xl"
          style={{
            width: popWidth,
            left: Math.max(0, Math.min(width - popWidth, places[open].x + places[open].w / 2 - popWidth / 2)),
            backgroundImage: `linear-gradient(180deg, ${sceneColor(shown)}66, transparent 90px)`,
          }}
        >
          <p className="mb-3 flex items-baseline gap-2.5 text-sm font-bold uppercase text-text-primary" style={{ fontFamily: SCREENPLAY_FONT }}>
            <span>{open + 1}</span>
            <span className="min-w-0 truncate">{shown.scriptScene.slugline || 'Untitled'}</span>
            {shown.shots.some(waitsForYou) && <span className="ml-auto shrink-0 font-sans text-xs font-semibold normal-case text-warning">{shown.shots.filter(waitsForYou).length} waiting</span>}
          </p>
          {shown.shots.length === 0 && <p className="text-sm text-text-muted">No shots yet</p>}
          <div className="grid grid-cols-[repeat(auto-fill,minmax(124px,1fr))] gap-x-2 gap-y-2.5">
            {shown.shots.map((shot, k) => {
              const plan = shot.plan;
              if (!plan) return null;
              const draft = drafts?.[plan.id];
              const tone = shotTone(shot);
              const here = open === current && plan.id === planId;
              return (
                <button
                  key={shot.id}
                  type="button"
                  aria-label={`Go to shot ${k + 1} of scene ${open + 1}, ${shot.label}. ${TONE_WORDS[tone]}`}
                  aria-current={here ? 'true' : undefined}
                  onClick={() => { const at = open; point(undefined, 0); onShot(at, plan.id); }}
                  className={cn('group/th min-w-0 rounded text-left', FOCUS)}
                >
                  <span className={cn('relative block overflow-hidden rounded bg-black group-hover/th:ring-2 group-hover/th:ring-text-primary', here && 'ring-2 ring-text-primary')} style={{ aspectRatio: project.aspectRatio.replace(':', ' / ') }}>
                    <ShotPicture project={project} shot={draft && (shot.bestLayer === 'sketch' || shot.bestLayer === 'slate') ? { diagramUrl: draft } : shot} className="absolute inset-0 size-full object-cover" />
                  </span>
                  <span className={cn('mt-1 block h-[3px] rounded-[1px]', STAGE_BAR[tone])} />
                  <span className="mt-1 flex gap-1.5 text-xs text-text-primary"><span className="text-text-muted">{k + 1}</span><span className="truncate">{shot.label}</span></span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </nav>
  );
}
