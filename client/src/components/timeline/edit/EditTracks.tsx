import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { Blend, MoreHorizontal, Volume2, VolumeX } from 'lucide-react';
import { cn } from '../../ui/cn';
import { IconButton } from '../../ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '../../ui/dropdown-menu';
import {
  assemblyGroups, dragItem, itemStart, joinShots, overruns, placeShot, reconcileAssemblyTransitions, shotStart, snapTime, trimShots,
  type AssemblyItem, type AssemblyShot, type JoinKind,
} from '../assemblyModel';
import type { AssemblyDocument } from '../productionAssembly';
import { dropSlot, nameRoom, rulerStep, shortClock, stackItems } from './cutGeometry';
import { PEAKS_PER_SEC, useAudioPeaks } from './useAudioPeaks';

/** Width of the column that names the tracks. */
const LABELS = 112;
const PICTURE = 116;
const GRIP = 'absolute inset-y-0 z-20 w-[min(12px,24%)] touch-none cursor-ew-resize outline-none focus-visible:bg-text-primary';

/** An edge being trimmed, for the preview to show both sides of the cut. */
export interface TrimmedEdge { id: string; edge: 'start' | 'end' }

export interface ClipLook {
  picture?: string;
  video?: boolean;
  /** What stands in for the take. */
  tag?: string;
}

interface Drag {
  id: string;
  x: number;
  px: number;
  kind: 'move' | 'start' | 'end';
  duration: number;
  trim: number;
  moved: boolean;
}

const JOINS: [JoinKind, string][] = [['cut', 'Cut'], ['dissolve', 'Dissolve'], ['fade-black', 'Fade through black']];

export interface EditTracksProps {
  doc: AssemblyDocument;
  setDoc: (change: (doc: AssemblyDocument) => AssemblyDocument) => void;
  beginGesture: () => void;
  endGesture: () => void;
  cancelGesture: () => void;
  canEdit: boolean;
  fps: number;
  total: number;
  time: number;
  playing: boolean;
  zoom: number;
  snapping: boolean;
  /** The shot the preview is on. */
  current?: AssemblyShot;
  /** A placed sound, title or overlay. */
  selectedItem?: string;
  look: (shot: AssemblyShot) => ClipLook;
  /** The planned shot a clip plays, for the page to find it by. */
  planOf: (shot: AssemblyShot) => string | undefined;
  sceneName: (shot: AssemblyShot) => string;
  onSeek: (time: number) => void;
  onSelectItem: (id: string | undefined) => void;
  onTrim: (edge: TrimmedEdge | undefined) => void;
  onNotice: (text: string) => void;
}

export function EditTracks({
  doc, setDoc, beginGesture, endGesture, cancelGesture, canEdit, fps, total, time, playing, zoom, snapping,
  current, selectedItem, look, planOf, sceneName, onSeek, onSelectItem, onTrim, onNotice,
}: EditTracksProps) {
  const { shots, lanes } = doc;
  const scroller = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1000);
  useLayoutEffect(() => {
    const element = scroller.current!;
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    setWidth(element.clientWidth);
    return () => observer.disconnect();
  }, []);

  const [drag, setDrag] = useState<Drag>();
  const dragging = useRef<Drag | undefined>(undefined);
  const [slot, setSlot] = useState<number>();
  const film = Math.max(total, 1);
  // While an edge is dragged the scale holds still, or the film would shrink under the pointer.
  const px = drag?.px ?? ((width - LABELS - 12) * zoom) / film;
  const long = film * px;
  // Trimming a start keeps the film before it in place, so the edge stays under the pointer.
  const trimmed = drag?.kind === 'start' ? shots.find((shot) => shot.id === drag.id) : undefined;
  const slide = trimmed ? (drag!.duration - trimmed.duration) * px : 0;
  const at = (seconds: number) => seconds * px;

  // A longer film scrolls to follow the playhead, but never while something is dragged.
  useEffect(() => {
    const element = scroller.current;
    if (!element || drag || element.scrollWidth <= element.clientWidth) return;
    const head = at(time);
    const seen = element.clientWidth - LABELS;
    if (head < element.scrollLeft || head > element.scrollLeft + seen - 40) {
      element.scrollTo({ left: Math.max(0, head - seen * (playing ? 0.1 : 0.4)) });
    }
  }, [time, px]);

  const setShots = (change: (shots: AssemblyShot[]) => AssemblyShot[]) => setDoc((old) => ({ ...old, shots: change(old.shots) }));

  const moveShot = (id: string, to: number) => setShots((all) => {
    const next = placeShot(all, id, to, fps);
    if (next !== all) onNotice(`${all.find((shot) => shot.id === id)?.name} is now shot ${next.findIndex((shot) => shot.id === id) + 1}.`);
    return next;
  });

  const startDrag = (event: ReactPointerEvent<HTMLElement>, shot: AssemblyShot, kind: Drag['kind']) => {
    if (event.button !== 0 || !canEdit || (kind !== 'move' && shot.placeholder)) return;
    event.stopPropagation();
    if (kind !== 'move') event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const next = { id: shot.id, x: event.clientX, px, kind, duration: shot.duration, trim: shot.trimStart ?? 0, moved: false };
    dragging.current = next;
    onSelectItem(undefined);
    if (kind === 'move') return;
    beginGesture();
    onTrim({ id: shot.id, edge: kind });
    // The preview stays on this side of the cut.
    const start = shotStart(shots, shot.id);
    if (current?.id !== shot.id) onSeek(start);
    setDrag(next);
  };
  const continueDrag = (event: ReactPointerEvent<HTMLElement>) => {
    const now = dragging.current;
    if (!now || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const moved = event.clientX - now.x;
    if (now.kind === 'move') {
      if (!now.moved && Math.abs(moved) < 5) return;
      now.moved = true;
      setDrag({ ...now });
      const box = scroller.current!.getBoundingClientRect();
      setSlot(dropSlot(shots, (event.clientX - box.left - LABELS + scroller.current!.scrollLeft) / px));
      return;
    }
    const edge = now.kind;
    setShots((all) => trimShots(all, now.id, edge, moved / now.px, { fps, from: { duration: now.duration, trim: now.trim }, snapTo: snapping && edge === 'end' ? time : undefined }));
  };
  const finishDrag = (cancelled: boolean) => {
    const now = dragging.current;
    if (!now) return;
    dragging.current = undefined;
    if (now.kind === 'move') {
      if (!cancelled && now.moved && slot !== undefined) moveShot(now.id, slot);
      if (!cancelled && !now.moved) onSeek(shotStart(shots, now.id));
    } else {
      onTrim(undefined);
      if (cancelled) cancelGesture();
      else endGesture();
    }
    setSlot(undefined);
    setDrag(undefined);
  };
  const dragEvents = {
    onPointerMove: continueDrag,
    onPointerUp: () => finishDrag(false),
    onPointerCancel: () => finishDrag(true),
  };

  const itemDrag = useRef<{ x: number; edge: 'move' | 'start' | 'end'; from: AssemblyItem; px: number } | undefined>(undefined);
  const setItem = (id: string, change: (item: AssemblyItem) => AssemblyItem) =>
    setDoc((old) => ({ ...old, items: old.items.map((item) => (item.id === id ? change(item) : item)) }));
  const itemHandle = (item: AssemblyItem, edge: 'move' | 'start' | 'end') => ({
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
      if (event.button !== 0 || !canEdit) return;
      event.stopPropagation();
      event.currentTarget.setPointerCapture(event.pointerId);
      onSelectItem(item.id);
      beginGesture();
      itemDrag.current = { x: event.clientX, edge, from: item, px };
    },
    onPointerMove: (event: ReactPointerEvent<HTMLElement>) => {
      const now = itemDrag.current;
      if (!now || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
      let delta = Math.round(((event.clientX - now.x) / now.px) * fps) / fps;
      if (edge === 'move' && snapping) {
        const begin = itemStart(shots, now.from);
        const edges = shots.flatMap((shot) => [shotStart(shots, shot.id), shotStart(shots, shot.id) + shot.duration]);
        delta = snapTime(begin + delta, fps, [time, ...edges], 0.08) - begin;
      }
      setItem(item.id, (old) => dragItem(old, edge, delta, fps, now.from));
    },
    onPointerUp: () => {
      if (!itemDrag.current) return;
      itemDrag.current = undefined;
      endGesture();
    },
    onPointerCancel: () => {
      itemDrag.current = undefined;
      cancelGesture();
    },
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      setItem(item.id, (old) => dragItem(old, edge, (event.key === 'ArrowLeft' ? -1 : 1) / fps, fps));
    },
  });

  const groups = useMemo(() => assemblyGroups(shots), [shots]);
  const step = rulerStep(px);
  const move = drag?.kind === 'move' && drag.moved ? drag : undefined;

  const label = (text: ReactNode, tools?: ReactNode) => (
    <div className="sticky left-0 z-30 flex shrink-0 items-start justify-between bg-app pt-1.5 text-sm text-text-secondary" style={{ width: LABELS }}>
      {text}
      {tools}
    </div>
  );

  return (
    <div
      ref={scroller}
      className="relative min-h-0 overflow-auto bg-app [scrollbar-width:thin]"
      role="region"
      aria-label="Timeline"
      inert={!canEdit || undefined}
    >
      <div className="relative pb-11" style={{ width: LABELS + long + 12 }}>
        <div className="sticky top-0 z-40 flex h-7 bg-app text-xs tabular-nums text-text-muted">
          <div className="sticky left-0 z-40 shrink-0 bg-app" style={{ width: LABELS }} />
          <div className="relative flex-1">
            {Array.from({ length: Math.floor(film / step) + 1 }, (_, n) => (
              <span key={n} aria-hidden="true" className="absolute inset-y-0 border-l border-control pl-1.5 leading-4" style={{ left: at(n * step), height: 16 }}>
                {n * step * px + 34 < long ? shortClock(n * step) : ''}
              </span>
            ))}
            <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 z-10 w-0.5 bg-warning" style={{ left: at(Math.min(time, total)) - 1 }}>
              <span className="-ml-[5px] block size-3 rounded-b-md rounded-t-sm bg-warning" />
            </span>
            <input
              type="range"
              aria-label="Place in the film"
              aria-valuetext={`${time.toFixed(2)} of ${total.toFixed(2)} seconds`}
              min={0}
              max={total}
              step={1 / fps}
              value={Math.min(time, total)}
              onChange={(event) => onSeek(event.currentTarget.valueAsNumber)}
              className="absolute inset-y-0 -left-2 z-10 m-0 cursor-ew-resize opacity-0"
              style={{ width: long + 16 }}
            />
          </div>
        </div>

        <div className="flex h-7">
          {label('Scenes')}
          <div className="relative flex-1" style={{ transform: `translateX(${slide}px)` }}>
            {groups.map((group, index) => {
              const from = shotStart(shots, group.shots[0].id);
              const last = group.shots.at(-1)!;
              const next = groups[index + 1]?.shots[0];
              const to = next ? shotStart(shots, next.id) : shotStart(shots, last.id) + last.duration;
              const here = group.shots.some((shot) => shot.id === current?.id);
              const shift = (by: number) => {
                const target = groups[index + by];
                if (!target) return;
                setShots((all) => {
                  const now = assemblyGroups(all);
                  const [moved] = now.splice(index, 1);
                  now.splice(index + by, 0, moved);
                  return reconcileAssemblyTransitions(now.flatMap((entry) => entry.shots), fps);
                });
                onNotice(`${sceneName(group.shots[0])} moved ${by < 0 ? 'earlier' : 'later'}.`);
              };
              return (
                <DropdownMenu key={group.key}>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label={`Scene ${sceneName(group.shots[0])}`}
                      data-cut-scene={group.shots[0].panelOrigin?.ownerId}
                      onKeyDown={(event) => {
                        if (!event.altKey || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
                        event.preventDefault();
                        shift(event.key === 'ArrowLeft' ? -1 : 1);
                      }}
                      className={cn(
                        'absolute top-0 h-6 truncate border-t-2 pt-0.5 text-left font-screenplay text-xs font-bold uppercase outline-none focus-visible:ring-1 focus-visible:ring-focus',
                        here ? 'border-text-primary text-text-primary' : 'border-control text-text-muted hover:text-text-primary',
                      )}
                      style={{ left: at(from), width: Math.max(4, at(to - from) - 6) }}
                    >
                      {sceneName(group.shots[0])}
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start">
                    <DropdownMenuItem onSelect={() => onSeek(from)}>Go to this scene</DropdownMenuItem>
                    <DropdownMenuItem disabled={index === 0} onSelect={() => shift(-1)}>Move earlier</DropdownMenuItem>
                    <DropdownMenuItem disabled={index === groups.length - 1} onSelect={() => shift(1)}>Move later</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              );
            })}
          </div>
        </div>

        <div className="flex" style={{ height: PICTURE + 14 }}>
          {label(<span style={{ paddingTop: PICTURE / 2 - 18 }}>Picture</span>)}
          <div className="relative flex-1" style={{ transform: `translateX(${slide}px)` }}>
            {shots.map((shot, index) => {
              const { picture, video, tag } = look(shot);
              const chosen = shot.id === current?.id && !selectedItem;
              const lap = index ? shots[index - 1].transition?.duration ?? 0 : 0;
              const wide = at(shot.duration) - 2;
              const held = move?.id === shot.id;
              return (
                <div
                  key={shot.id}
                  data-clip={shot.id}
                  data-clip-plan={planOf(shot)}
                  data-clip-scene={shot.panelOrigin?.ownerId}
                  data-in-hand={shot.id === current?.id || undefined}
                  className={cn('group absolute top-0 overflow-hidden rounded-md bg-card', held && 'opacity-50')}
                  style={{ left: at(shotStart(shots, shot.id)), width: Math.max(3, wide), height: PICTURE, zIndex: chosen ? 12 : index < 10 ? 1 : 2 }}
                >
                  <button
                    type="button"
                    aria-pressed={chosen}
                    aria-label={`Shot ${index + 1}, ${shot.name}, ${shot.duration.toFixed(1)} seconds${tag ? `, ${tag}` : ''}`}
                    title={`${index + 1}  ${shot.name}`}
                    className={cn('absolute inset-0 touch-none text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-text-primary', move ? 'cursor-grabbing' : 'cursor-grab')}
                    onPointerDown={(event) => startDrag(event, shot, 'move')}
                    {...dragEvents}
                    onClick={(event) => {
                      // A pointer already went there when it was released.
                      if (event.detail) return;
                      onSelectItem(undefined);
                      onSeek(shotStart(shots, shot.id));
                    }}
                    onKeyDown={(event) => {
                      if (!event.altKey || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
                      event.preventDefault();
                      moveShot(shot.id, event.key === 'ArrowLeft' ? index - 1 : index + 2);
                    }}
                  >
                    {picture && (video
                      ? <video src={`${picture}#t=${(shot.trimStart ?? 0) + 0.05}`} preload="metadata" muted playsInline aria-hidden="true" className="pointer-events-none size-full object-cover" />
                      : <span aria-hidden="true" className={cn('absolute inset-0 bg-left bg-repeat-x', tag && 'opacity-75')} style={{ backgroundImage: `url("${picture}")`, backgroundSize: 'auto 100%' }} />)}
                    {wide > 26 && (
                      <span className={cn('absolute inset-x-0 bottom-0 flex items-end gap-1.5 bg-gradient-to-t from-black/85 to-transparent pb-1.5 pt-7 text-xs font-medium text-white', chosen ? 'px-[18px]' : 'px-2')}>
                        <span className="shrink-0 tabular-nums">{index + 1}</span>
                        {wide > (chosen ? 94 : 74) && <span className="min-w-0 flex-1 truncate">{shot.name}</span>}
                        {wide > (chosen ? 130 : 110) && <span className="shrink-0 tabular-nums text-white/75">{shot.duration.toFixed(1)}</span>}
                      </span>
                    )}
                    {tag && wide > 60 && (
                      <span className="absolute top-1.5 rounded bg-black/70 px-1.5 text-xs leading-[18px] text-white/85" style={{ left: (chosen ? 18 : 6) + at(lap) }}>{tag}</span>
                    )}
                    {lap > 0 && (
                      <svg aria-hidden="true" viewBox="0 0 10 10" preserveAspectRatio="none" className="absolute left-0 top-0 h-full" style={{ width: at(lap) }}>
                        <path d="M0 0H10L0 10z" fill="#000" fillOpacity=".5" />
                        <path d="M10 0 0 10" stroke="#fff" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
                      </svg>
                    )}
                  </button>
                  {chosen && <span aria-hidden="true" className="pointer-events-none absolute inset-0 z-10 rounded-md ring-2 ring-inset ring-warning" />}
                  {!shot.placeholder && (['start', 'end'] as const).map((edge) => (
                    <div
                      key={edge}
                      role="slider"
                      tabIndex={chosen ? 0 : -1}
                      aria-label={`Trim ${edge} of shot ${index + 1}`}
                      aria-valuemin={0}
                      aria-valuemax={edge === 'start' ? (shot.trimStart ?? 0) + shot.duration : shot.sourceDuration === undefined ? 120 : shot.sourceDuration - (shot.trimStart ?? 0)}
                      aria-valuenow={edge === 'start' ? shot.trimStart ?? 0 : shot.duration}
                      aria-valuetext={edge === 'start' ? `Starts ${(shot.trimStart ?? 0).toFixed(2)} seconds into the take` : `${shot.duration.toFixed(2)} seconds long`}
                      className={cn(GRIP, edge === 'start' ? 'left-0' : 'right-0', chosen ? 'bg-warning' : 'opacity-0 group-hover:bg-warning group-hover:opacity-80')}
                      onPointerDown={(event) => startDrag(event, shot, edge)}
                      {...dragEvents}
                      onKeyDown={(event) => {
                        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
                        event.preventDefault();
                        event.stopPropagation();
                        setShots((all) => trimShots(all, shot.id, edge, (event.key === 'ArrowLeft' ? -1 : 1) / fps, { fps }));
                      }}
                    />
                  ))}
                </div>
              );
            })}
            {!drag && shots.slice(0, -1).map((shot, index) => {
              const kind = shot.transition?.kind ?? 'cut';
              const next = shots[index + 1];
              const where = at(shotStart(shots, next.id)) + at(shot.transition?.duration ?? 0) / 2;
              const beside = shot.id === current?.id || next.id === current?.id;
              if (Math.min(shot.duration, next.duration) * px < 34) return null;
              return (
                <DropdownMenu key={`join-${shot.id}`}>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label={`From shot ${index + 1} to ${index + 2}: ${JOINS.find(([id]) => id === kind)![1]}`}
                      className={cn(
                        'absolute z-20 flex size-6 -translate-x-1/2 items-center justify-center rounded-full border border-control outline-none transition-opacity focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-focus data-[state=open]:opacity-100',
                        kind === 'cut' ? 'bg-app text-text-primary' : 'bg-text-primary text-app',
                        beside || kind !== 'cut' ? 'opacity-100' : 'opacity-0 hover:opacity-100',
                      )}
                      style={{ left: where - 1, top: PICTURE / 2 - 12 }}
                    >
                      {kind === 'cut' ? <span aria-hidden="true" className="h-2.5 w-px bg-current" /> : <Blend aria-hidden="true" className="size-3.5" />}
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="center">
                    <JoinMenu shot={shot} next={next} fps={fps} onChange={(change) => setShots(change)} />
                  </DropdownMenuContent>
                </DropdownMenu>
              );
            })}
            {move && slot !== undefined && (
              <span aria-hidden="true" className="absolute top-0 z-30 w-[3px] rounded bg-warning"
                style={{ height: PICTURE, left: at(slot < shots.length ? shotStart(shots, shots[slot].id) : total) - 2.5 }} />
            )}
          </div>
        </div>

        {lanes.map((lane) => (
          <Lane
            key={lane}
            lane={lane}
            doc={doc}
            setDoc={setDoc}
            px={px}
            slide={slide}
            selected={selectedItem}
            handle={itemHandle}
            onOpen={onSelectItem}
            label={label}
          />
        ))}

        <div aria-hidden="true" className="pointer-events-none absolute bottom-0 top-7 z-20 w-0.5 bg-warning" style={{ left: LABELS + at(Math.min(time, total)) - 1 }}>
        </div>
      </div>
    </div>
  );
}

function JoinMenu({ shot, next, fps, onChange }: {
  shot: AssemblyShot; next: AssemblyShot; fps: number; onChange: (change: (shots: AssemblyShot[]) => AssemblyShot[]) => void;
}) {
  const length = shot.transition?.duration;
  const longest = Math.min(shot.duration, next.duration) / 2;
  const resize = (by: number) => onChange((all) => reconcileAssemblyTransitions(all.map((entry) => entry.id === shot.id && entry.transition
    ? { ...entry, transition: { ...entry.transition, duration: Math.max(1 / fps, Math.min(longest, Math.round((entry.transition.duration + by) * fps) / fps)) } } : entry), fps));
  return (
    <>
      <DropdownMenuRadioGroup value={shot.transition?.kind ?? 'cut'} onValueChange={(value) => onChange((all) => reconcileAssemblyTransitions(joinShots(all, shot.id, value as JoinKind, fps), fps))}>
        {JOINS.map(([id, name]) => <DropdownMenuRadioItem key={id} value={id}>{name}</DropdownMenuRadioItem>)}
      </DropdownMenuRadioGroup>
      {length !== undefined && (
        <div className="mt-1 flex items-center justify-between gap-2 border-t border-subtle px-2 pt-2 text-xs">
          <DropdownMenuItem aria-label="Shorter transition" disabled={length <= 1 / fps + 0.001} onSelect={(event) => { event.preventDefault(); resize(-0.1); }}>−</DropdownMenuItem>
          <span className="tabular-nums">{length.toFixed(2)} s</span>
          <DropdownMenuItem aria-label="Longer transition" disabled={length >= longest - 0.001} onSelect={(event) => { event.preventDefault(); resize(0.1); }}>+</DropdownMenuItem>
        </div>
      )}
    </>
  );
}

const WORDS = 48;
const ROW = 44;

function Lane({ lane, doc, setDoc, px, slide, selected, handle, onOpen, label }: {
  lane: string;
  doc: AssemblyDocument;
  setDoc: EditTracksProps['setDoc'];
  px: number;
  slide: number;
  selected?: string;
  handle: (item: AssemblyItem, edge: 'move' | 'start' | 'end') => object;
  onOpen: (id: string) => void;
  label: (text: ReactNode, tools?: ReactNode) => ReactNode;
}) {
  const { shots, lanes, laneNames, muted } = doc;
  const items = doc.items.filter((item) => item.lane === lane);
  const { rows, count } = stackItems(shots, items);
  const room = nameRoom(shots, items, rows);
  const name = laneNames[lane] ?? lane;
  const off = muted.includes(lane);
  const words = lane === 'editorial-dialogue';
  const row = words ? WORDS : ROW;
  const at = lanes.indexOf(lane);
  const [renaming, setRenaming] = useState(false);
  const shift = (by: number) => setDoc((old) => {
    const next = [...old.lanes];
    [next[at], next[at + by]] = [next[at + by], next[at]];
    return { ...old, lanes: next };
  });
  return (
    <div className="flex" role="group" aria-label={`${name} track`} style={{ height: count * row }}>
      {label(
        renaming ? (
          <input
            autoFocus
            aria-label={`Name of the ${name} track`}
            defaultValue={name}
            className="h-6 w-16 rounded border border-control bg-surface px-1 text-sm text-text-primary outline-none focus:border-focus"
            onBlur={(event) => {
              const next = event.currentTarget.value.trim();
              setRenaming(false);
              if (next && next !== name) setDoc((old) => ({ ...old, laneNames: { ...old.laneNames, [lane]: next } }));
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur();
              if (event.key === 'Escape') { event.currentTarget.value = name; event.currentTarget.blur(); }
            }}
          />
        ) : <span className="min-w-0 truncate" title={name}>{name}</span>,
        <span className="group/tools flex shrink-0 items-center pr-1.5">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <IconButton size="icon-sm" variant="quiet" label={`More for the ${name} track`} className="-my-1 h-6 w-5 opacity-0 focus-visible:opacity-100 group-hover/tools:opacity-100 data-[state=open]:opacity-100"><MoreHorizontal /></IconButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem onSelect={() => setTimeout(() => setRenaming(true))}>Rename</DropdownMenuItem>
              <DropdownMenuItem disabled={at === 0} onSelect={() => shift(-1)}>Move up</DropdownMenuItem>
              <DropdownMenuItem disabled={at === lanes.length - 1} onSelect={() => shift(1)}>Move down</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setDoc((old) => ({
                ...old, lanes: old.lanes.filter((id) => id !== lane), items: old.items.filter((item) => item.lane !== lane), muted: old.muted.filter((id) => id !== lane),
              }))}>Remove track and what is on it</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <IconButton size="icon-sm" variant="quiet" label={`${off ? 'Unmute' : 'Mute'} ${name}`} aria-pressed={off} className={cn('-my-1 size-6', !off && 'text-text-secondary')}
            onClick={() => setDoc((old) => ({ ...old, muted: off ? old.muted.filter((id) => id !== lane) : [...old.muted, lane] }))}>
            {off ? <VolumeX /> : <Volume2 />}
          </IconButton>
        </span>,
      )}
      <div className={cn('relative flex-1', off && 'opacity-40')} style={{ transform: `translateX(${slide}px)` }}>
        {items.map((item) => (
          <Placed key={item.id} item={item} words={words} left={itemStart(shots, item) * px} width={Math.max(4, item.duration * px)} top={(rows.get(item.id) ?? 0) * row} room={room.has(item.id) ? room.get(item.id)! * px : undefined}
            height={row} px={px} chosen={selected === item.id} late={overruns(shots, item)} handle={handle} onOpen={onOpen} />
        ))}
      </div>
    </div>
  );
}

function Placed({ item, words, left, width, top, height, room, px, chosen, late, handle, onOpen }: {
  item: AssemblyItem; words: boolean; left: number; width: number; top: number; height: number; /** Pixels its name has before the next one starts. */ room?: number; px: number; chosen: boolean; late: boolean;
  handle: (item: AssemblyItem, edge: 'move' | 'start' | 'end') => object; onOpen: (id: string) => void;
}) {
  const peaks = useAudioPeaks(item.kind === 'audio' && !words && !item.placeholder ? item.source : undefined);
  const spoken = words ? item.name.split(' · ').slice(1).join(' · ') || item.name : item.name;
  const wave = useMemo(() => {
    if (!peaks?.length) return undefined;
    let path = '';
    for (let x = 1; x < width; x += 4) {
      const n = Math.floor(((item.sourceStart ?? 0) + x / px) * PEAKS_PER_SEC);
      const peak = item.loop ? peaks[n % peaks.length] : peaks[n] ?? 0;
      const tall = Math.max(0.5, peak * 9);
      path += `M${x} ${10 - tall}V${10 + tall}`;
    }
    return path;
  }, [peaks, width, px, item.sourceStart, item.loop]);
  const missing = item.placeholder && item.kind === 'audio';
  // A name may be longer than its sound, but never runs into the next one.
  const named = { width: room === undefined ? 'max-content' : Math.max(0, room - 8) };
  return (
    <div className="group/item absolute" style={{ left, width, top, height }}>
      <button
        type="button"
        aria-pressed={chosen}
        aria-label={`${item.name}${missing ? ', not recorded yet' : ''}${late ? ', runs past its shot' : ''}`}
        title={late ? `${item.name}. It runs past its shot.` : item.name}
        className={cn('absolute inset-0 cursor-grab touch-none rounded text-left outline-none focus-visible:ring-1 focus-visible:ring-focus active:cursor-grabbing', chosen && 'bg-hover')}
        {...handle(item, 'move')}
        onClick={() => onOpen(item.id)}
      >
        {words ? (
          <>
            <span className={cn('mt-1.5 block h-[3px] rounded-full', late ? 'bg-danger' : missing ? 'bg-control' : 'bg-text-secondary')} />
            <span style={named} className={cn('block truncate pt-1 font-screenplay text-sm', late ? 'text-danger' : chosen ? 'text-text-primary' : 'text-text-secondary')}>{spoken}</span>
          </>
        ) : item.kind === 'audio' ? (
          <>
            <span style={named} className={cn('block truncate pt-0.5 text-xs leading-4', late ? 'text-danger' : missing ? 'italic text-text-muted' : 'text-text-secondary')}>{item.name}</span>
            {wave
              ? <svg aria-hidden="true" width={width} height="20" className="block text-text-muted"><path d={wave} stroke="currentColor" strokeWidth="1.5" /></svg>
              : <span className={cn('mt-2 block h-[3px] rounded-full bg-control', missing && 'bg-transparent border-t border-dashed border-control')} />}
          </>
        ) : (
          <span className={cn('mt-1.5 block h-7 truncate rounded border px-2 text-xs leading-[26px]', late ? 'border-danger' : 'border-control', 'bg-card')}>{item.text ?? item.name}</span>
        )}
      </button>
      {(['start', 'end'] as const).map((edge) => (
        <button key={edge} type="button" tabIndex={chosen ? 0 : -1} aria-label={`Trim ${edge} of ${item.name}`}
          className={cn('absolute inset-y-1 z-10 w-[min(8px,24%)] touch-none cursor-ew-resize rounded-sm outline-none focus-visible:bg-text-primary', edge === 'start' ? 'left-0' : 'right-0', chosen ? 'bg-warning' : 'opacity-0 group-hover/item:bg-warning group-hover/item:opacity-80')}
          {...handle(item, edge)} />
      ))}
    </div>
  );
}
