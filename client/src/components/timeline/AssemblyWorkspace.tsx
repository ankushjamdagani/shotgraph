import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type Dispatch,
  type SetStateAction,
} from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Film,
  Layers,
  Repeat,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  StepBack,
  StepForward,
  Type,
  Volume2,
  VolumeX,
  Scissors,
  Undo2,
  Redo2,
} from 'lucide-react';
import { Button, IconButton } from '../ui/button';
import { Input } from '../ui/input';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui/select';
import {
  emptyAssembly,
  splitAssembly,
  removeAssemblyShot,
  type AssemblyDocument,
} from './productionAssembly';
import {
  sampleShots,
  sampleItems,
  shotStart,
  itemStart,
  overruns,
  type AssemblyItem,
} from './assemblyModel';

type Panel = 'preview' | 'timeline';
type Layout = {
  preview: 'right' | 'bottom';
  timeline: 'right' | 'bottom';
  width: number;
  height: number;
  rightSplit: number;
  bottomSplit: number;
  previewCollapsed: boolean;
  timelineCollapsed: boolean;
};
const defaults: Layout = {
  preview: 'right',
  timeline: 'bottom',
  width: 360,
  height: 360,
  rightSplit: 0.5,
  bottomSplit: 0.5,
  previewCollapsed: false,
  timelineCollapsed: false,
};
function readLayout(): Layout {
  try {
    const saved = JSON.parse(
      localStorage.getItem('shotgraph:assembly-layout') || '{}',
    );
    return {
      preview: saved.preview === 'bottom' ? 'bottom' : 'right',
      timeline: saved.timeline === 'right' ? 'right' : 'bottom',
      width: Math.max(280, Math.min(600, Number(saved.width) || 360)),
      height: Math.max(180, Math.min(500, Number(saved.height) || 360)),
      rightSplit: Math.max(0.2, Math.min(0.8, Number(saved.rightSplit) || 0.5)),
      bottomSplit: Math.max(
        0.2,
        Math.min(0.8, Number(saved.bottomSplit) || 0.5),
      ),
      previewCollapsed: saved.previewCollapsed === true,
      timelineCollapsed: saved.timelineCollapsed === true,
    };
  } catch {
    return defaults;
  }
}
const clock = (t: number, fps = 30) =>
  `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}:${String(Math.floor(t * fps) % Math.round(fps)).padStart(2, '0')}`;
interface WorkspaceProps {
  request?: import('../canvas/workingCuts').TimelineRequest;
  children?: ReactNode;
  initial?: AssemblyDocument;
  production?: boolean;
  canEdit?: boolean;
  fps?: number;
  onChange?: (doc: AssemblyDocument) => void;
  onEditing?: (editing: boolean) => void;
  onSelectSource?: (id: string) => void;
  selectedSource?: string | null;
  onImport?: (file: File, placementId?: string) => Promise<void>;
  onPickSource?: (kind: 'audio' | 'overlay') => void;
  renderPreview?: (
    doc: AssemblyDocument,
    time: number,
    playing: boolean,
    pause: () => void,
  ) => ReactNode;
  takeOptions?: (
    shot: AssemblyDocument['shots'][number],
  ) => { id: string; title: string; duration?: number; three?: boolean }[];
  toolbar?: ReactNode;
  addOptions?: ReactNode;
}
export function AssemblyWorkspace({
  request,
  children,
  initial,
  production = false,
  canEdit = true,
  fps = 30,
  onChange,
  onEditing,
  onSelectSource,
  selectedSource,
  onImport,
  onPickSource,
  renderPreview,
  takeOptions,
  toolbar,
  addOptions,
}: WorkspaceProps) {
  const [layout, setLayout] = useState(readLayout);
  const initialDoc = initial ?? {
    ...emptyAssembly,
    shots: sampleShots,
    items: sampleItems,
    lanes: ['Text', 'Music', 'Station ambience', 'Overlays'],
  };
  const [doc, setDoc] = useState<AssemblyDocument>(initialDoc);
  const { shots, items, lanes, laneVolumes, muted, laneNames, laneKinds } = doc;
  const setter =
    <K extends keyof AssemblyDocument>(
      key: K,
    ): Dispatch<SetStateAction<AssemblyDocument[K]>> =>
    (action) =>
      setDoc((old) => ({
        ...old,
        [key]:
          typeof action === 'function'
            ? (
                action as (previous: AssemblyDocument[K]) => AssemblyDocument[K]
              )(old[key])
            : action,
      }));
  const setShots = setter('shots'),
    setItems = setter('items'),
    setLanes = setter('lanes'),
    setLaneVolumes = setter('laneVolumes'),
    setMuted = setter('muted');
  const [, updateHistory] = useState(0);
  const history = useRef<AssemblyDocument[]>([]),
    future = useRef<AssemblyDocument[]>([]);
  const gesture = useRef(false),
    pendingSnapshot = useRef<AssemblyDocument | undefined>(undefined);
  const docRef = useRef(doc);
  docRef.current = doc;
  const change = (next: AssemblyDocument) => {
    if (next === docRef.current) return;
    if (!pendingSnapshot.current) pendingSnapshot.current = docRef.current;
    setDoc(next);
  };
  const beginGesture = () => {
    pendingSnapshot.current ??= docRef.current;
    gesture.current = true;
    onEditing?.(true);
  };
  const endGesture = () => {
    gesture.current = false;
    if (pendingSnapshot.current && pendingSnapshot.current !== docRef.current) {
      history.current.push(pendingSnapshot.current);
      future.current = [];
      pendingSnapshot.current = undefined;
      lastNotified.current = docRef.current;
      updateHistory((n) => n + 1);
    }
    onChange?.(docRef.current);
    onEditing?.(false);
  };
  const undo = (redo = false) => {
    const from = redo ? future : history,
      to = redo ? history : future;
    const next = from.current.pop();
    if (!next) return;
    to.current.push(docRef.current);
    pendingSnapshot.current = undefined;
    lastNotified.current = next;
    setDoc(next);
    onChange?.(next);
  };
  const lastNotified = useRef(doc);
  useEffect(() => {
    if (doc === lastNotified.current) return;
    const before = lastNotified.current;
    onChange?.(doc);
    const timeout = window.setTimeout(() => {
      if (!gesture.current) {
        history.current.push(pendingSnapshot.current ?? before);
        future.current = [];
        pendingSnapshot.current = undefined;
      }
      lastNotified.current = doc;
      updateHistory((n) => n + 1);
    }, 150);
    return () => clearTimeout(timeout);
  }, [doc, onChange]);
  const [selected, setSelected] = useState(initialDoc.shots[0]?.id ?? '');
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [loop, setLoop] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [notice, setNotice] = useState('');
  const upload = useRef<HTMLInputElement>(null);
  const urls = useRef<string[]>([]);
  const itemGesture = useRef<
    | {
        id: string;
        x: number;
        start: number;
        duration: number;
        sourceStart: number;
        secondsPerPixel: number;
        edge: 'move' | 'start' | 'end';
      }
    | undefined
  >(undefined);
  const dragScene = useRef<string | undefined>(undefined);
  const dragShot = useRef<string | undefined>(undefined);
  const trimGesture = useRef<
    | {
        id: string;
        edge: 'start' | 'end';
        x: number;
        duration: number;
        trim: number;
        secondsPerPixel: number;
      }
    | undefined
  >(undefined);
  const moveShot = (id: string, target: string) =>
    setShots((all) => {
      const from = all.findIndex((s) => s.id === id);
      const to = all.findIndex((s) => s.id === target);
      if (
        from < 0 ||
        to < 0 ||
        from === to ||
        all[from].sceneId !== all[to].sceneId
      )
        return all;
      const next = [...all];
      const [shot] = next.splice(from, 1);
      next.splice(to, 0, shot);
      setNotice(`${shot.name} moved to position ${to + 1}.`);
      return next;
    });
  const trimShot = (
    id: string,
    edge: 'start' | 'end',
    delta: number,
    initialDuration?: number,
    initialTrim?: number,
  ) =>
    setShots((all) =>
      all.map((s) => {
        if (!canEdit || s.id !== id || s.placeholder) return s;
        const duration = initialDuration ?? s.duration;
        const trim = initialTrim ?? s.trimStart ?? 0;
        const frames = Math.round(delta * fps) / fps;
        if (edge === 'end')
          return {
            ...s,
            duration: Math.max(
              1 / fps,
              Math.min(
                s.sourceDuration === undefined ? 120 : s.sourceDuration - trim,
                duration + frames,
              ),
            ),
          };
        const applied = Math.max(-trim, Math.min(duration - 1 / fps, frames));
        return {
          ...s,
          trimStart: trim + applied,
          duration: duration - applied,
        };
      }),
    );
  const total = shots.reduce((sum, s) => sum + s.duration, 0);
  const selectedItem = items.find((i) => i.id === selected);
  const selectedShot =
    shots.find((s) => s.id === (selectedItem?.shotId || selected)) ||
    shots.find(
      (s) =>
        time >= shotStart(shots, s.id) &&
        time < shotStart(shots, s.id) + s.duration,
    ) ||
    shots[0];
  useEffect(() => {
    const select = (event: Event) => {
      const id = (event as CustomEvent<string>).detail;
      const item = docRef.current.items.find((i) => i.nodeId === id);
      if (item) setSelected(item.id);
    };
    window.addEventListener('studio:assembly-select', select);
    return () => window.removeEventListener('studio:assembly-select', select);
  }, []);
  useEffect(() => {
    if (!selectedSource) return;
    const item = docRef.current.items.find((i) => i.nodeId === selectedSource);
    const shot = docRef.current.shots.find(
      (s) => s.nodeId === selectedSource || s.takeId === selectedSource,
    );
    if (item || shot) setSelected(item?.id ?? shot!.id);
  }, [selectedSource]);
  useEffect(() => {
    if (!request) return;
    const target = docRef.current.shots.find((s) =>
      request.pendingTake
        ? s.nodeId === request.pendingTake.shotId
        : s.sceneId === request.sceneId,
    );
    if (target) {
      setSelected(target.id);
      setTime(shotStart(docRef.current.shots, target.id));
      if (request.pendingTake)
        setShots((all) =>
          all.map((s) =>
            s.id === target.id
              ? {
                  ...s,
                  takeId: request.pendingTake!.takeId,
                  take:
                    takeOptions?.(s).find(
                      (t) => t.id === request.pendingTake!.takeId,
                    )?.title ?? s.take,
                }
              : s,
          ),
        );
    }
    setPlaying(request.play);
  }, [request]);
  const activeShot =
    shots.find(
      (s) =>
        time >= shotStart(shots, s.id) &&
        time < shotStart(shots, s.id) + s.duration,
    ) || shots[shots.length - 1];
  useEffect(() => {
    try {
      localStorage.setItem('shotgraph:assembly-layout', JSON.stringify(layout));
    } catch {
      /* Layout remains usable when storage is unavailable. */
    }
  }, [layout]);
  useEffect(() => () => urls.current.forEach(URL.revokeObjectURL), []);
  useEffect(() => {
    setTime((t) => Math.min(t, total));
  }, [total]);
  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      const delta = (now - last) / 1000;
      last = now;
      setTime((t) => {
        const start = loop ? shotStart(shots, selectedShot?.id) : 0;
        const end = loop ? start + (selectedShot?.duration ?? 0) : total;
        if (t + delta >= end) {
          if (loop) return start;
          setPlaying(false);
          return total;
        }
        return t < start ? start : t + delta;
      });
    }, 33);
    return () => clearInterval(timer);
  }, [
    playing,
    loop,
    shots,
    selectedShot?.id,
    selectedShot?.duration ?? 0,
    total,
  ]);
  const patch = (patch: Partial<AssemblyItem>) =>
    setItems((all) =>
      all.map((i) => {
        if (i.id === selected) return { ...i, ...patch };
        if (
          !selectedItem ||
          (i.nodeId ?? i.id) !== (selectedItem.nodeId ?? selectedItem.id)
        )
          return i;
        const { text, font, size, color, align, name } = patch;
        return {
          ...i,
          ...(text !== undefined ? { text } : {}),
          ...(font !== undefined ? { font } : {}),
          ...(size !== undefined ? { size } : {}),
          ...(color !== undefined ? { color } : {}),
          ...(align !== undefined ? { align } : {}),
          ...(name !== undefined ? { name } : {}),
        };
      }),
    );
  const add = (kind: 'text' | 'audio' | 'overlay') => {
    if (production && kind === 'overlay') {
      onPickSource?.('overlay');
      return;
    }
    if (production && kind === 'audio') {
      const id = crypto.randomUUID();
      setDoc((old) => ({
        ...old,
        lanes: [...old.lanes, id],
        laneNames: { ...old.laneNames, [id]: 'Audio' },
        laneKinds: { ...old.laneKinds, [id]: 'audio' },
      }));
      return;
    }
    const lane =
      production && kind === 'text'
        ? (lanes.find((l) => laneKinds[l] === 'text') ?? 'Text')
        : kind === 'text'
          ? 'Text'
          : kind === 'overlay'
            ? 'Overlays'
            : `Audio ${lanes.filter((l) => l.startsWith('Audio')).length + 1}`;
    setLanes((all) => (all.includes(lane) ? all : [...all, lane]));
    const item: AssemblyItem = {
      ...sampleItems[0],
      kind,
      id: crypto.randomUUID(),
      lane,
      name:
        kind === 'text'
          ? 'New title'
          : kind === 'audio'
            ? 'Audio clip'
            : 'Overlay',
      text: kind === 'text' ? 'Your title' : undefined,
      shotId:
        selectedShot?.nodeId || !production ? selectedShot?.id : undefined,
      start: 0,
      duration: Math.min(3, selectedShot?.duration ?? 3),
    };
    item.nodeId = item.id;
    setItems((all) => [...all, item]);
    setDoc((old) => ({
      ...old,
      laneKinds: { ...old.laneKinds, [lane]: kind },
    }));
    setSelected(item.id);
  };
  const resize = (axis: 'width' | 'height', delta: number) =>
    setLayout((l) => ({
      ...l,
      [axis]: Math.max(
        axis === 'width' ? 280 : 180,
        Math.min(
          axis === 'width'
            ? Math.min(600, window.innerWidth * 0.6)
            : Math.min(500, window.innerHeight * 0.65),
          l[axis] + delta,
        ),
      ),
    }));
  const handle = (axis: 'width' | 'height') => (
    <div
      role="separator"
      tabIndex={0}
      aria-label={`Resize ${axis === 'width' ? 'right' : 'bottom'} dock`}
      aria-orientation={axis === 'width' ? 'vertical' : 'horizontal'}
      aria-valuenow={layout[axis]}
      className={
        axis === 'width'
          ? 'w-1.5 shrink-0 cursor-col-resize bg-subtle hover:bg-hover focus-visible:bg-focus'
          : 'h-1.5 shrink-0 cursor-row-resize bg-subtle hover:bg-hover focus-visible:bg-focus'
      }
      onKeyDown={(e) => {
        if (
          ['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown'].includes(e.key)
        ) {
          e.preventDefault();
          resize(axis, ['ArrowLeft', 'ArrowUp'].includes(e.key) ? 20 : -20);
        }
      }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId))
          resize(axis, -(axis === 'width' ? e.movementX : e.movementY));
      }}
      onPointerUp={(e) => e.currentTarget.releasePointerCapture(e.pointerId)}
    />
  );
  const number = (
    label: string,
    value: number,
    change: (v: number) => void,
    min = 0,
    max = 100,
  ) => (
    <label className="flex min-w-0 flex-col gap-1 text-xs text-text-muted">
      {label}
      <Input
        type="number"
        className="h-7 w-full"
        value={value}
        min={min}
        max={max}
        step={label.includes('(s)') ? 0.1 : 1}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (Number.isFinite(v)) change(Math.max(min, Math.min(max, v)));
        }}
      />
    </label>
  );
  const panel = (name: Panel) => {
    const collapsed = layout[`${name}Collapsed`];
    return (
      <section
        key={name}
        aria-label={
          name === 'preview' ? 'Assembly preview' : 'Assembly timeline'
        }
        className={`flex min-h-0 min-w-0 flex-col overflow-hidden bg-surface ${collapsed ? 'shrink-0' : 'flex-1'}`}
      >
        <header className="flex min-h-10 shrink-0 flex-wrap items-center gap-1 border-b border-subtle px-2 py-1">
          <span className="text-text-muted">
            {name === 'preview' ? <Film size={14} /> : <Layers size={14} />}
          </span>
          <h2 className="text-xs font-semibold">
            {name === 'preview' ? 'Preview' : 'Timeline'}
          </h2>
          {name === 'timeline' && items.some((i) => overruns(shots, i)) && (
            <span
              role="status"
              className="text-xs text-danger"
              title="Some items extend beyond their attachment. Adjust timing before delivery."
            >
              Timing warning
            </span>
          )}
          {name === 'timeline' && !collapsed && (
            <>
              <IconButton
                size="icon-sm"
                label="Undo timeline edit"
                disabled={!history.current.length}
                onClick={() => undo()}
              >
                <Undo2 />
              </IconButton>
              <IconButton
                size="icon-sm"
                label="Redo timeline edit"
                disabled={!future.current.length}
                onClick={() => undo(true)}
              >
                <Redo2 />
              </IconButton>
            </>
          )}
          <span className="ml-auto text-xs text-text-muted">
            {name === 'preview' ? 'Working cut' : null}
          </span>
          {name === 'timeline' && !collapsed && (
            <>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="sm" disabled={!canEdit}>
                    <Plus />
                    Add
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                  {addOptions}
                  <DropdownMenuItem onSelect={() => add('text')}>
                    Create text
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => upload.current?.click()}>
                    Import title / overlay / audio
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => add('audio')}>
                    {production ? 'Add audio lane' : 'Add audio lane + clip'}
                  </DropdownMenuItem>
                  {production && (
                    <DropdownMenuItem onSelect={() => onPickSource?.('audio')}>
                      Place existing audio
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem onSelect={() => add('overlay')}>
                    Add overlay clip
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <label className="flex items-center gap-1 text-xs text-text-muted">
                <span className="sr-only">Zoom</span>
                <input
                  aria-label="Timeline zoom"
                  type="range"
                  min={1}
                  max={4}
                  step={0.25}
                  value={zoom}
                  onChange={(e) => setZoom(Number(e.target.value))}
                  className="w-12"
                />
              </label>
            </>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <IconButton size="icon-sm" label={`${name} placement`}>
                <MoreHorizontal />
              </IconButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem
                onSelect={() => setLayout((l) => ({ ...l, [name]: 'right' }))}
              >
                <ArrowRight />
                Dock right
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => setLayout((l) => ({ ...l, [name]: 'bottom' }))}
              >
                <ArrowDown />
                Dock bottom
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setLayout(defaults)}>
                Reset layout
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <IconButton
            size="icon-sm"
            label={`${collapsed ? 'Restore' : 'Collapse'} ${name}`}
            aria-expanded={!collapsed}
            onClick={() =>
              setLayout((l) => ({ ...l, [`${name}Collapsed`]: !collapsed }))
            }
          >
            {collapsed ? <ChevronDown /> : <ChevronUp />}
          </IconButton>
        </header>
        {!collapsed &&
          (name === 'preview' ? (
            <>
              <div className="flex min-h-20 flex-1 items-center justify-center overflow-hidden bg-app p-3">
                {renderPreview ? (
                  renderPreview(doc, time, playing, () => setPlaying(false))
                ) : (
                  <div className="relative flex aspect-video max-h-full w-full items-center justify-center overflow-hidden rounded-md bg-neutral-950 text-white">
                    <div className="flex flex-col items-center gap-2 text-neutral-400">
                      <Film size={28} />
                      <span className="text-xs">
                        {activeShot?.name ?? 'No shots in this cut'}
                      </span>
                      <span className="font-mono text-xs">
                        {activeShot?.take}
                      </span>
                    </div>
                    {items
                      .filter(
                        (i) =>
                          time >= itemStart(shots, i) &&
                          time < itemStart(shots, i) + i.duration,
                      )
                      .map((i) =>
                        i.text ? (
                          <span
                            key={i.id}
                            className="absolute whitespace-pre-wrap text-center font-semibold"
                            style={{
                              left: `${i.x}%`,
                              top: `${i.y}%`,
                              transform: `translate(-50%, -50%) scale(${i.scale / 100})`,
                              fontFamily: i.font,
                              fontSize: i.size / 2,
                              color: i.color,
                              opacity: i.opacity / 100,
                              textAlign: i.align || 'center',
                            }}
                          >
                            {i.text}
                          </span>
                        ) : i.source && i.mediaType?.startsWith('image') ? (
                          <img
                            key={i.id}
                            src={i.source}
                            alt={i.name}
                            className="absolute max-h-full max-w-full object-contain"
                            style={{
                              left: `${i.x}%`,
                              top: `${i.y}%`,
                              transform: `translate(-50%, -50%) scale(${i.scale / 100})`,
                              opacity: i.opacity / 100,
                            }}
                          />
                        ) : i.source && i.mediaType?.startsWith('video') ? (
                          <video
                            key={i.id}
                            src={i.source}
                            muted
                            playsInline
                            className="absolute max-h-full max-w-full object-contain"
                            style={{
                              opacity: i.opacity / 100,
                              transform: `scale(${i.scale / 100})`,
                            }}
                          />
                        ) : null,
                      )}
                  </div>
                )}
              </div>
              <div className="space-y-2 border-t border-subtle p-3">
                <input
                  aria-label="Timeline playhead"
                  aria-valuemin={0}
                  aria-valuemax={total}
                  aria-valuenow={time}
                  type="range"
                  min={0}
                  max={total}
                  step={1 / fps}
                  value={time}
                  onChange={(e) => {
                    setTime(Number(e.target.value));
                    setPlaying(false);
                  }}
                  className="w-full accent-current"
                />
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="font-mono text-xs text-text-muted">
                    {clock(time, fps)} / {clock(total, fps)}
                  </span>
                  <div className="flex items-center">
                    <IconButton
                      size="icon-sm"
                      label="Previous frame"
                      onClick={() => {
                        setPlaying(false);
                        setTime((t) => Math.max(0, t - 1 / fps));
                      }}
                    >
                      <StepBack />
                    </IconButton>
                    <IconButton
                      size="icon-sm"
                      label={playing ? 'Pause' : 'Play'}
                      disabled={!shots.length}
                      onClick={() => {
                        if (time >= total) setTime(0);
                        setPlaying((p) => !p);
                      }}
                    >
                      {playing ? <Pause /> : <Play />}
                    </IconButton>
                    <IconButton
                      size="icon-sm"
                      label="Next frame"
                      onClick={() => {
                        setPlaying(false);
                        setTime((t) => Math.min(total, t + 1 / fps));
                      }}
                    >
                      <StepForward />
                    </IconButton>
                  </div>
                </div>
                <Button
                  variant={loop ? 'secondary' : 'quiet'}
                  size="sm"
                  aria-pressed={loop}
                  onClick={() => {
                    setLoop((l) => !l);
                    if (!loop) setTime(shotStart(shots, selectedShot?.id));
                  }}
                >
                  <Repeat />
                  Loop selected shot
                </Button>
              </div>
            </>
          ) : (
            <>
              <div
                className="min-h-20 flex-1 overflow-auto"
                inert={!canEdit || undefined}
              >
                <div style={{ minWidth: Math.max(460, 460 * zoom) }}>
                  <div className="sticky top-0 z-30 flex h-8 border-b border-subtle bg-surface">
                    <span className="sticky left-0 z-40 bg-surface w-40 shrink-0 px-3 pt-1 font-mono text-xs text-text-muted">
                      {clock(time, fps)}
                    </span>
                    <div className="flex flex-1 justify-between px-1 font-mono text-xs text-text-muted">
                      {[0, 1, 2, 3, 4].map((n) => (
                        <button
                          key={n}
                          onClick={() => setTime((total * n) / 4)}
                        >
                          {((total * n) / 4).toFixed(1)}s
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex h-7 border-b border-subtle">
                    <span className="sticky left-0 z-20 w-40 shrink-0 bg-surface px-3 text-xs text-text-muted">
                      Scenes
                    </span>
                    <div className="flex flex-1">
                      {[...new Set(shots.map((s) => s.sceneId ?? s.scene))].map(
                        (sceneId) => {
                          const group = shots.filter(
                            (s) => (s.sceneId ?? s.scene) === sceneId,
                          );
                          return (
                            <button
                              key={sceneId}
                              draggable
                              className="min-w-0 cursor-grab truncate border-r border-subtle px-2 text-left text-xs text-text-muted focus-visible:ring-1 focus-visible:ring-focus"
                              style={{
                                width: `${(group.reduce((sum, s) => sum + s.duration, 0) / (total || 1)) * 100}%`,
                              }}
                              aria-label={`Move scene ${group[0]?.scene}`}
                              onDragStart={(e) => {
                                dragScene.current = sceneId;
                                e.dataTransfer.setData('text/plain', sceneId);
                              }}
                              onDragOver={(e) => {
                                if (dragScene.current) e.preventDefault();
                              }}
                              onDrop={(e) => {
                                e.preventDefault();
                                const from = dragScene.current;
                                if (!from || from === sceneId) return;
                                const groups = [
                                  ...new Set(
                                    shots.map((s) => s.sceneId ?? s.scene),
                                  ),
                                ];
                                groups.splice(groups.indexOf(from), 1);
                                groups.splice(groups.indexOf(sceneId), 0, from);
                                setShots((all) =>
                                  groups.flatMap((id) =>
                                    all.filter(
                                      (s) => (s.sceneId ?? s.scene) === id,
                                    ),
                                  ),
                                );
                                dragScene.current = undefined;
                              }}
                              onDragEnd={() => {
                                dragScene.current = undefined;
                              }}
                              onKeyDown={(e) => {
                                if (
                                  !e.altKey ||
                                  !['ArrowLeft', 'ArrowRight'].includes(e.key)
                                )
                                  return;
                                e.preventDefault();
                                const groups = [
                                  ...new Set(
                                    shots.map((s) => s.sceneId ?? s.scene),
                                  ),
                                ];
                                const index = groups.indexOf(sceneId),
                                  target =
                                    index + (e.key === 'ArrowLeft' ? -1 : 1);
                                if (target < 0 || target >= groups.length)
                                  return;
                                [groups[index], groups[target]] = [
                                  groups[target],
                                  groups[index],
                                ];
                                setShots((all) =>
                                  groups.flatMap((id) =>
                                    all.filter(
                                      (s) => (s.sceneId ?? s.scene) === id,
                                    ),
                                  ),
                                );
                              }}
                            >
                              {group[0]?.scene}
                            </button>
                          );
                        },
                      )}
                    </div>
                  </div>
                  <div className="flex border-b border-subtle">
                    <div className="sticky left-0 z-20 flex w-40 shrink-0 items-center gap-2 bg-surface px-3 text-xs">
                      <Film size={14} />
                      Shots
                    </div>
                    <div className="relative flex h-20 flex-1 py-1">
                      {shots.map((s, index) => (
                        <div
                          key={s.id}
                          className={`group relative min-w-0 rounded-sm border ${selected === s.id ? 'border-control bg-card' : 'border-subtle bg-app'}`}
                          style={{
                            width: `${(s.duration / (total || 1)) * 100}%`,
                          }}
                          onDragOver={(e) => {
                            if (dragShot.current && dragShot.current !== s.id) {
                              e.preventDefault();
                              e.dataTransfer.dropEffect = 'move';
                            }
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            const id = dragShot.current;
                            if (id) moveShot(id, s.id);
                            dragShot.current = undefined;
                          }}
                        >
                          <button
                            draggable
                            aria-label={`Select ${s.name}`}
                            className="flex h-full w-full cursor-grab flex-col justify-center overflow-hidden px-3 text-left text-xs outline-none focus-visible:ring-1 focus-visible:ring-focus active:cursor-grabbing"
                            onClick={() => {
                              setSelected(s.id);
                              setTime(shotStart(shots, s.id));
                              onSelectSource?.(s.nodeId ?? s.takeId ?? s.id);
                            }}
                            onDragStart={(e) => {
                              dragShot.current = s.id;
                              e.dataTransfer.effectAllowed = 'move';
                              e.dataTransfer.setData('text/plain', s.id);
                              setSelected(s.id);
                            }}
                            onDragEnd={() => {
                              dragShot.current = undefined;
                            }}
                            onKeyDown={(e) => {
                              if (
                                e.altKey &&
                                (e.key === 'ArrowLeft' ||
                                  e.key === 'ArrowRight')
                              ) {
                                const target =
                                  shots[
                                    index + (e.key === 'ArrowLeft' ? -1 : 1)
                                  ];
                                if (target) {
                                  e.preventDefault();
                                  moveShot(s.id, target.id);
                                }
                              }
                            }}
                          >
                            <span className="w-full truncate text-text-muted">
                              {s.scene}
                            </span>
                            <span className="w-full truncate font-medium">
                              {s.name}
                            </span>
                            <span className="w-full truncate font-mono text-text-muted">
                              {s.duration.toFixed(2)}s · {s.take}
                            </span>
                          </button>
                          <div className="absolute right-2 top-0.5 flex items-center rounded bg-surface opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100">
                            <IconButton
                              size="icon-sm"
                              label={`Move ${s.name} left`}
                              disabled={
                                !index || shots[index - 1].sceneId !== s.sceneId
                              }
                              onClick={() =>
                                moveShot(s.id, shots[index - 1].id)
                              }
                            >
                              <ArrowLeft />
                            </IconButton>
                            <IconButton
                              size="icon-sm"
                              label={`Move ${s.name} right`}
                              disabled={
                                index === shots.length - 1 ||
                                shots[index + 1]?.sceneId !== s.sceneId
                              }
                              onClick={() =>
                                moveShot(s.id, shots[index + 1].id)
                              }
                            >
                              <ArrowRight />
                            </IconButton>
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <IconButton
                                  size="icon-sm"
                                  label={`Choose take for ${s.name}`}
                                >
                                  <MoreHorizontal />
                                </IconButton>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent>
                                {(
                                  takeOptions?.(s) ??
                                  ['Take 01', 'Take 02', 'Take 03'].map(
                                    (title) => ({
                                      id: title,
                                      title,
                                      duration: undefined as number | undefined,
                                      three: false,
                                    }),
                                  )
                                ).map((take) => (
                                  <DropdownMenuItem
                                    key={take.id}
                                    disabled={
                                      take.duration !== undefined &&
                                      (s.trimStart ?? 0) + s.duration >
                                        take.duration + 1 / fps
                                    }
                                    onSelect={() =>
                                      setShots((all) =>
                                        all.map((shot) =>
                                          shot.id === s.id
                                            ? {
                                                ...shot,
                                                ...(take.three
                                                  ? {
                                                      threeTakeId: take.id,
                                                      threeSourceDuration:
                                                        take.duration,
                                                    }
                                                  : {
                                                      take: take.title,
                                                      takeId: take.id,
                                                      videoSourceDuration:
                                                        take.duration,
                                                    }),
                                                sourceDuration: (() => {
                                                  const durations = [
                                                    take.duration,
                                                    take.three
                                                      ? shot.videoSourceDuration
                                                      : shot.threeSourceDuration,
                                                  ].filter(
                                                    (v): v is number =>
                                                      typeof v === 'number' &&
                                                      Number.isFinite(v),
                                                  );
                                                  return durations.length
                                                    ? Math.min(...durations)
                                                    : undefined;
                                                })(),
                                              }
                                            : shot,
                                        ),
                                      )
                                    }
                                  >
                                    {take.three ? '3D · ' : ''}
                                    {take.title}
                                    {(take.three
                                      ? s.threeTakeId
                                      : (s.takeId ?? s.take)) === take.id
                                      ? ' · selected'
                                      : ''}
                                  </DropdownMenuItem>
                                ))}
                                <DropdownMenuItem
                                  onSelect={() =>
                                    change(removeAssemblyShot(doc, s.id))
                                  }
                                >
                                  Remove from cut
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                            <IconButton
                              size="icon-sm"
                              label={`Split ${s.name} at playhead`}
                              disabled={
                                s.placeholder ||
                                time - shotStart(shots, s.id) < 1 / fps ||
                                shotStart(shots, s.id) + s.duration - time <
                                  1 / fps
                              }
                              onClick={() =>
                                change(
                                  splitAssembly(
                                    doc,
                                    s.id,
                                    time - shotStart(shots, s.id),
                                    fps,
                                  ),
                                )
                              }
                            >
                              <Scissors />
                            </IconButton>
                          </div>
                          {(['start', 'end'] as const).map((edge) => (
                            <div
                              key={edge}
                              role="slider"
                              tabIndex={0}
                              aria-label={`Trim ${s.name} ${edge}`}
                              aria-valuemin={0}
                              aria-valuemax={
                                edge === 'start'
                                  ? (s.trimStart || 0) + s.duration
                                  : 120
                              }
                              aria-valuenow={
                                edge === 'start' ? s.trimStart || 0 : s.duration
                              }
                              aria-valuetext={
                                edge === 'start'
                                  ? `Source starts at ${(s.trimStart || 0).toFixed(2)} seconds`
                                  : `${s.duration.toFixed(2)} seconds long`
                              }
                              className={`absolute inset-y-0 z-10 w-2 cursor-ew-resize rounded-sm hover:bg-hover focus-visible:bg-focus ${edge === 'start' ? 'left-0' : 'right-0'}`}
                              onKeyDown={(e) => {
                                if (
                                  e.key === 'ArrowLeft' ||
                                  e.key === 'ArrowRight'
                                ) {
                                  e.preventDefault();
                                  trimShot(
                                    s.id,
                                    edge,
                                    (e.key === 'ArrowLeft' ? -1 : 1) / 30,
                                  );
                                }
                              }}
                              onPointerDown={(e) => {
                                if ( s.placeholder) return;
                                e.preventDefault();
                                e.stopPropagation();
                                e.currentTarget.setPointerCapture(e.pointerId);
                                beginGesture();
                                setPlaying(false);
                                setSelected(s.id);
                                const width =
                                  e.currentTarget.parentElement?.getBoundingClientRect()
                                    .width || 1;
                                trimGesture.current = {
                                  id: s.id,
                                  edge,
                                  x: e.clientX,
                                  duration: s.duration,
                                  trim: s.trimStart || 0,
                                  secondsPerPixel: s.duration / width,
                                };
                              }}
                              onPointerMove={(e) => {
                                const gesture = trimGesture.current;
                                if (
                                  gesture &&
                                  e.currentTarget.hasPointerCapture(e.pointerId)
                                )
                                  trimShot(
                                    gesture.id,
                                    gesture.edge,
                                    (e.clientX - gesture.x) *
                                      gesture.secondsPerPixel,
                                    gesture.duration,
                                    gesture.trim,
                                  );
                              }}
                              onPointerUp={(e) => {
                                if (
                                  e.currentTarget.hasPointerCapture(e.pointerId)
                                )
                                  e.currentTarget.releasePointerCapture(
                                    e.pointerId,
                                  );
                                trimGesture.current = undefined;
                                endGesture();
                              }}
                              onPointerCancel={() => {
                                trimGesture.current = undefined;
                                endGesture();
                              }}
                            />
                          ))}
                        </div>
                      ))}
                      <div
                        className="pointer-events-none absolute inset-y-0 z-20 w-px bg-focus"
                        style={{ left: `${(time / (total || 1)) * 100}%` }}
                      />
                    </div>
                  </div>
                  {lanes.map((lane) => (
                    <div
                      key={lane}
                      className="flex h-10 border-b border-subtle"
                    >
                      <div className="sticky left-0 z-20 flex w-40 shrink-0 items-center gap-1 bg-surface px-2">
                        <Input
                          aria-label={`Rename ${laneNames[lane] ?? lane} lane`}
                          className="h-7 min-w-0 border-transparent bg-transparent px-1 text-xs"
                          value={laneNames[lane] ?? lane}
                          onChange={(e) => {
                            const next = e.target.value;
                            setDoc((old) => ({
                              ...old,
                              laneNames: { ...old.laneNames, [lane]: next },
                            }));
                          }}
                        />
                        <IconButton
                          size="icon-sm"
                          label={`${muted.includes(lane) ? 'Unmute' : 'Mute'} ${laneNames[lane] ?? lane}`}
                          aria-pressed={muted.includes(lane)}
                          onClick={() =>
                            setMuted((all) =>
                              all.includes(lane)
                                ? all.filter((l) => l !== lane)
                                : [...all, lane],
                            )
                          }
                        >
                          {muted.includes(lane) ? <VolumeX /> : <Volume2 />}
                        </IconButton>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <IconButton
                              size="icon-sm"
                              label={`Lane actions for ${laneNames[lane] ?? lane}`}
                            >
                              <MoreHorizontal />
                            </IconButton>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent>
                            {[-1, 1].map((direction) => (
                              <DropdownMenuItem
                                key={direction}
                                disabled={
                                  lanes.indexOf(lane) + direction < 0 ||
                                  lanes.indexOf(lane) + direction >=
                                    lanes.length
                                }
                                onSelect={() =>
                                  setLanes((all) => {
                                    const next = [...all],
                                      index = next.indexOf(lane);
                                    [next[index], next[index + direction]] = [
                                      next[index + direction],
                                      next[index],
                                    ];
                                    return next;
                                  })
                                }
                              >
                                {direction < 0
                                  ? 'Move lane up'
                                  : 'Move lane down'}
                              </DropdownMenuItem>
                            ))}
                            <DropdownMenuItem
                              onSelect={() =>
                                setDoc((old) => ({
                                  ...old,
                                  lanes: old.lanes.filter((id) => id !== lane),
                                  items: old.items.filter(
                                    (item) => item.lane !== lane,
                                  ),
                                  muted: old.muted.filter((id) => id !== lane),
                                }))
                              }
                            >
                              Remove lane and placements
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                      <div className="relative flex-1">
                        {items
                          .filter((i) => i.lane === lane)
                          .map((i) => (
                            <div
                              key={i.id}
                              className={`absolute top-1 h-7 rounded-sm border ${overruns(shots, i) ? 'border-danger' : selected === i.id ? 'border-control' : 'border-subtle'} ${muted.includes(lane) ? 'opacity-40' : ''}`}
                              style={{
                                left: `${(itemStart(shots, i) / (total || 1)) * 100}%`,
                                width: `${(i.duration / (total || 1)) * 100}%`,
                              }}
                            >
                              {(['move', 'start', 'end'] as const).map(
                                (edge) => (
                                  <button
                                    key={edge}
                                    aria-label={
                                      edge === 'move'
                                        ? i.name
                                        : `Trim ${i.name} ${edge}`
                                    }
                                    className={
                                      edge === 'move'
                                        ? 'absolute inset-0 truncate rounded-sm bg-card px-2 text-left text-xs focus-visible:ring-1 focus-visible:ring-focus'
                                        : `absolute inset-y-0 z-10 w-2 cursor-ew-resize hover:bg-hover focus-visible:bg-focus ${edge === 'start' ? 'left-0' : 'right-0'}`
                                    }
                                    onClick={() => {
                                      setSelected(i.id);
                                      setTime(
                                        Math.min(total, itemStart(shots, i)),
                                      );
                                      onSelectSource?.(i.nodeId ?? i.id);
                                    }}
                                    onPointerDown={(e) => {
                                      if (e.button !== 0) return;
                                      e.preventDefault();
                                      beginGesture();
                                      setSelected(i.id);
                                      setPlaying(false);
                                      e.currentTarget.setPointerCapture(
                                        e.pointerId,
                                      );
                                      const width =
                                        e.currentTarget.parentElement?.parentElement?.getBoundingClientRect()
                                          .width || 1;
                                      itemGesture.current = {
                                        id: i.id,
                                        x: e.clientX,
                                        start: i.start,
                                        duration: i.duration,
                                        sourceStart: i.sourceStart ?? 0,
                                        secondsPerPixel: total / width,
                                        edge,
                                      };
                                    }}
                                    onPointerMove={(e) => {
                                      const g = itemGesture.current;
                                      if (
                                        !g ||
                                        !e.currentTarget.hasPointerCapture(
                                          e.pointerId,
                                        )
                                      )
                                        return;
                                      const delta =
                                        Math.round(
                                          (e.clientX - g.x) *
                                            g.secondsPerPixel *
                                            fps,
                                        ) / fps;
                                      setItems((all) =>
                                        all.map((item) => {
                                          if (item.id !== g.id) return item;
                                          if (g.edge === 'move')
                                            return {
                                              ...item,
                                              start: Math.max(
                                                0,
                                                g.start + delta,
                                              ),
                                            };
                                          if (g.edge === 'end')
                                            return {
                                              ...item,
                                              duration: Math.max(
                                                1 / fps,
                                                Math.min(
                                                  item.sourceDuration ===
                                                    undefined
                                                    ? 120
                                                    : item.sourceDuration -
                                                        g.sourceStart,
                                                  g.duration + delta,
                                                ),
                                              ),
                                            };
                                          const change = Math.max(
                                            -g.start,
                                            -g.sourceStart,
                                            Math.min(
                                              g.duration - 1 / fps,
                                              delta,
                                            ),
                                          );
                                          return {
                                            ...item,
                                            start: g.start + change,
                                            sourceStart: g.sourceStart + change,
                                            duration: g.duration - change,
                                          };
                                        }),
                                      );
                                    }}
                                    onPointerUp={(e) => {
                                      if (
                                        e.currentTarget.hasPointerCapture(
                                          e.pointerId,
                                        )
                                      )
                                        e.currentTarget.releasePointerCapture(
                                          e.pointerId,
                                        );
                                      itemGesture.current = undefined;
                                      endGesture();
                                    }}
                                    onPointerCancel={() => {
                                      itemGesture.current = undefined;
                                      endGesture();
                                    }}
                                    onKeyDown={(e) => {
                                      if (
                                        !['ArrowLeft', 'ArrowRight'].includes(
                                          e.key,
                                        )
                                      )
                                        return;
                                      e.preventDefault();
                                      const delta =
                                        (e.key === 'ArrowLeft' ? -1 : 1) / fps;
                                      setItems((all) =>
                                        all.map((item) =>
                                          item.id !== i.id
                                            ? item
                                            : edge === 'move'
                                              ? {
                                                  ...item,
                                                  start: Math.max(
                                                    0,
                                                    item.start + delta,
                                                  ),
                                                }
                                              : edge === 'end'
                                                ? {
                                                    ...item,
                                                    duration: Math.max(
                                                      1 / fps,
                                                      Math.min(
                                                        item.sourceDuration ===
                                                          undefined
                                                          ? 120
                                                          : item.sourceDuration -
                                                              (item.sourceStart ??
                                                                0),
                                                        item.duration + delta,
                                                      ),
                                                    ),
                                                  }
                                                : {
                                                    ...item,
                                                    start: Math.max(
                                                      0,
                                                      item.start +
                                                        Math.max(
                                                          -(
                                                            item.sourceStart ??
                                                            0
                                                          ),
                                                          delta,
                                                        ),
                                                    ),
                                                    sourceStart: Math.max(
                                                      0,
                                                      (item.sourceStart ?? 0) +
                                                        delta,
                                                    ),
                                                    duration: Math.max(
                                                      1 / fps,
                                                      item.duration - delta,
                                                    ),
                                                  },
                                        ),
                                      );
                                    }}
                                  >
                                    {edge === 'move' ? (
                                      <>
                                        {i.text ? (
                                          <Type
                                            size={12}
                                            className="mr-1 inline"
                                          />
                                        ) : null}
                                        {i.name}
                                      </>
                                    ) : null}
                                  </button>
                                ),
                              )}
                            </div>
                          ))}
                        <div
                          className="pointer-events-none absolute inset-y-0 w-px bg-focus"
                          style={{ left: `${(time / (total || 1)) * 100}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              {selectedItem && (
                <div
                  className="max-h-[42%] shrink-0 overflow-y-auto border-t border-subtle p-3"
                  inert={!canEdit || undefined}
                >
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <h3 className="truncate text-xs font-semibold">
                      {selectedItem?.name || selectedShot?.name}
                    </h3>
                    <span className="text-xs text-text-muted">
                      {selectedItem ? 'Item properties' : 'Shot properties'}
                    </span>
                  </div>
                  {selectedItem ? (
                    <div className="space-y-2">
                      {overruns(shots, selectedItem) && (
                        <p role="alert" className="text-xs text-danger">
                          Extends beyond its attachment. Adjust its start or
                          duration.
                        </p>
                      )}
                      <div
                        className="grid gap-2"
                        style={{
                          gridTemplateColumns:
                            'repeat(auto-fit, minmax(110px, 1fr))',
                        }}
                      >
                        {selectedItem.kind === 'audio' &&
                          number(
                            'Lane volume (%)',
                            laneVolumes[selectedItem.lane] ?? 100,
                            (value) =>
                              setLaneVolumes((all) => ({
                                ...all,
                                [selectedItem.lane]: value,
                              })),
                          )}
                        <label className="col-span-2 min-w-0 text-xs text-text-muted">
                          Attachment
                          <Select
                            value={selectedItem.shotId || 'cut'}
                            onValueChange={(value) => {
                              const absolute = itemStart(shots, selectedItem);
                              patch({
                                shotId: value === 'cut' ? undefined : value,
                                start: Math.max(
                                  0,
                                  absolute - shotStart(shots, value),
                                ),
                              });
                            }}
                          >
                            <SelectTrigger className="mt-1 h-7 w-full min-w-0 [&>span]:truncate">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="cut">Overall cut</SelectItem>
                              {shots
                                .filter((s) => !s.placeholder)
                                .map((s) => (
                                  <SelectItem key={s.id} value={s.id}>
                                    {s.name}
                                  </SelectItem>
                                ))}
                            </SelectContent>
                          </Select>
                        </label>
                        <label className="min-w-0 text-xs text-text-muted">
                          Lane
                          <Select
                            value={selectedItem.lane}
                            onValueChange={(lane) => patch({ lane })}
                          >
                            <SelectTrigger className="mt-1 h-7 w-full min-w-0 [&>span]:truncate">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {lanes
                                .filter(
                                  (l) =>
                                    (laneKinds[l] ??
                                      (l === 'Text'
                                        ? 'text'
                                        : l === 'Overlays'
                                          ? 'overlay'
                                          : 'audio')) === selectedItem.kind,
                                )
                                .map((l) => (
                                  <SelectItem key={l} value={l}>
                                    {laneNames[l] ?? l}
                                  </SelectItem>
                                ))}
                            </SelectContent>
                          </Select>
                        </label>
                        {number(
                          'Start (s)',
                          selectedItem.start,
                          (start) => patch({ start }),
                          0,
                          total,
                        )}
                        {number(
                          'Duration (s)',
                          selectedItem.duration,
                          (duration) => patch({ duration }),
                          1 / fps,
                          Math.max(
                            1 / fps,
                            selectedItem.sourceDuration === undefined
                              ? 120
                              : selectedItem.sourceDuration -
                                  (selectedItem.sourceStart ?? 0),
                          ),
                        )}
                        {selectedItem.text !== undefined && (
                          <>
                            <label className="col-span-2 min-w-0 text-xs text-text-muted">
                              Text
                              <Input
                                className="mt-1 h-7 w-full min-w-0 [&>span]:truncate"
                                value={selectedItem.text}
                                onChange={(e) =>
                                  patch({
                                    text: e.target.value,
                                    name: e.target.value || 'Untitled text',
                                  })
                                }
                              />
                            </label>
                            <label className="min-w-0 text-xs text-text-muted">
                              Font
                              <Select
                                value={selectedItem.font}
                                onValueChange={(font) => patch({ font })}
                              >
                                <SelectTrigger className="mt-1 h-7 w-full min-w-0 [&>span]:truncate">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  {['sans-serif', 'serif', 'monospace'].map(
                                    (font) => (
                                      <SelectItem key={font} value={font}>
                                        {font}
                                      </SelectItem>
                                    ),
                                  )}
                                </SelectContent>
                              </Select>
                            </label>
                            <label className="min-w-0 text-xs text-text-muted">
                              Alignment
                              <Select
                                value={selectedItem.align || 'center'}
                                onValueChange={(align) =>
                                  patch({
                                    align: align as 'left' | 'center' | 'right',
                                  })
                                }
                              >
                                <SelectTrigger className="mt-1 h-7 w-full min-w-0 [&>span]:truncate">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  {['left', 'center', 'right'].map((a) => (
                                    <SelectItem key={a} value={a}>
                                      {a}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </label>
                            {number(
                              'Font size',
                              selectedItem.size,
                              (size) => patch({ size }),
                              8,
                              120,
                            )}
                            <label className="min-w-0 text-xs text-text-muted">
                              Color
                              <input
                                aria-label="Text color"
                                type="color"
                                className="mt-1 block h-7 w-full"
                                value={selectedItem.color}
                                onChange={(e) =>
                                  patch({ color: e.target.value })
                                }
                              />
                            </label>
                          </>
                        )}
                        {selectedItem.kind === 'text' ||
                        selectedItem.kind === 'overlay' ||
                        selectedItem.text !== undefined ||
                        selectedItem.mediaType?.startsWith('image') ? (
                          <>
                            {number('Position X (%)', selectedItem.x, (x) =>
                              patch({ x }),
                            )}
                            {number('Position Y (%)', selectedItem.y, (y) =>
                              patch({ y }),
                            )}
                            {number(
                              'Scale (%)',
                              selectedItem.scale,
                              (scale) => patch({ scale }),
                              10,
                              200,
                            )}
                            {number(
                              'Opacity (%)',
                              selectedItem.opacity,
                              (opacity) => patch({ opacity }),
                            )}
                          </>
                        ) : (
                          <>
                            {number(
                              'Volume (%)',
                              selectedItem.volume,
                              (volume) => patch({ volume }),
                            )}
                            {number(
                              'Fade in (s)',
                              selectedItem.fadeIn ?? selectedItem.fade,
                              (fadeIn) => patch({ fadeIn }),
                              0,
                              selectedItem.duration / 2,
                            )}
                            {number(
                              'Fade out (s)',
                              selectedItem.fadeOut ?? selectedItem.fade,
                              (fadeOut) => patch({ fadeOut }),
                              0,
                              selectedItem.duration / 2,
                            )}
                          </>
                        )}
                      </div>
                      <Button
                        variant="quiet"
                        size="sm"
                        onClick={() => {
                          setItems((all) =>
                            all.filter((i) => i.id !== selected),
                          );
                          setSelected(selectedShot?.id);
                        }}
                      >
                        Remove item
                      </Button>
                    </div>
                  ) : null}
                </div>
              )}
            </>
          ))}
      </section>
    );
  };
  const dockPanels = (names: Panel[], edge: 'right' | 'bottom') =>
    names.length < 2
      ? names.map(panel)
      : names.map((name, index) => {
          const key = edge === 'right' ? 'rightSplit' : 'bottomSplit';
          const ratio = layout[key];
          return (
            <div key={name} className="contents">
              <div
                className="flex min-h-0 min-w-0 overflow-hidden"
                style={{
                  flex:
                    edge === 'right' && layout[`${name}Collapsed`]
                      ? '0 0 40px'
                      : `${index === 0 ? ratio : 1 - ratio} 1 0%`,
                }}
              >
                {panel(name)}
              </div>
              {index === 0 && (
                <div
                  role="separator"
                  tabIndex={0}
                  aria-label="Resize preview and timeline split"
                  aria-orientation={
                    edge === 'right' ? 'horizontal' : 'vertical'
                  }
                  aria-valuemin={20}
                  aria-valuemax={80}
                  aria-valuenow={Math.round(ratio * 100)}
                  className={
                    edge === 'right'
                      ? 'h-1.5 shrink-0 cursor-row-resize bg-subtle hover:bg-hover focus-visible:bg-focus'
                      : 'w-1.5 shrink-0 cursor-col-resize bg-subtle hover:bg-hover focus-visible:bg-focus'
                  }
                  style={{ touchAction: 'none' }}
                  onKeyDown={(event) => {
                    if (
                      ![
                        'ArrowLeft',
                        'ArrowUp',
                        'ArrowRight',
                        'ArrowDown',
                      ].includes(event.key)
                    )
                      return;
                    event.preventDefault();
                    const change = ['ArrowLeft', 'ArrowUp'].includes(event.key)
                      ? -0.05
                      : 0.05;
                    setLayout((old) => ({
                      ...old,
                      [key]: Math.max(0.2, Math.min(0.8, old[key] + change)),
                    }));
                  }}
                  onPointerDown={(event) => {
                    event.preventDefault();
                    event.currentTarget.setPointerCapture(event.pointerId);
                  }}
                  onPointerMove={(event) => {
                    if (!event.currentTarget.hasPointerCapture(event.pointerId))
                      return;
                    const rect =
                      event.currentTarget.parentElement?.parentElement?.getBoundingClientRect();
                    if (!rect) return;
                    const next =
                      edge === 'right'
                        ? (event.clientY - rect.top) / rect.height
                        : (event.clientX - rect.left) / rect.width;
                    setLayout((old) => ({
                      ...old,
                      [key]: Math.max(0.2, Math.min(0.8, next)),
                    }));
                  }}
                  onPointerUp={(event) => {
                    if (event.currentTarget.hasPointerCapture(event.pointerId))
                      event.currentTarget.releasePointerCapture(
                        event.pointerId,
                      );
                  }}
                />
              )}
            </div>
          );
        });
  const right = (['preview', 'timeline'] as Panel[]).filter(
    (p) => layout[p] === 'right',
  );
  const bottom = (['preview', 'timeline'] as Panel[]).filter(
    (p) => layout[p] === 'bottom',
  );
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden text-text-primary">
      <div className="flex min-h-8 shrink-0 flex-wrap items-center gap-2 border-b border-subtle bg-app px-3 text-xs text-text-muted">
        {production ? (
          toolbar
        ) : (
          <>
            <span className="font-medium text-text-primary">
              Assembly prototype
            </span>
            <span className="truncate">
              Sample cut · edits stay in this session
            </span>
            <Button
              variant="quiet"
              size="sm"
              className="ml-auto"
              onClick={() => {
                setShots(sampleShots);
                setItems(sampleItems);
                setLanes(['Text', 'Music', 'Station ambience', 'Overlays']);
                setSelected('arrival');
                setTime(0);
                setPlaying(false);
                setMuted([]);
              }}
            >
              Reset cut
            </Button>
          </>
        )}
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="relative min-h-0 min-w-0 flex-1">
          {children || (
            <div className="flex h-full items-center justify-center bg-app text-sm text-text-muted">
              Your scene canvas
            </div>
          )}
        </div>
        {right.length > 0 && (
          <>
            {handle('width')}
            <aside
              className="flex min-h-0 max-w-[60%] shrink-0 flex-col divide-y divide-subtle"
              style={{ width: layout.width }}
            >
              {dockPanels(right, 'right')}
            </aside>
          </>
        )}
      </div>
      {bottom.length > 0 && (
        <>
          {handle('height')}
          <div
            className="flex min-h-0 shrink-0 divide-x divide-subtle overflow-hidden"
            style={{
              height: bottom.every((p) => layout[`${p}Collapsed`])
                ? 40
                : layout.height,
            }}
          >
            {dockPanels(bottom, 'bottom')}
          </div>
        </>
      )}
      <input
        ref={upload}
        type="file"
        accept="image/*,audio/*,video/*"
        className="sr-only"
        aria-label="Import assembly asset"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          e.target.value = '';
          if (onImport) {
            await onImport(
              file,
              selectedShot?.placeholder
                ? undefined
                : selectedShot?.id,
            );
            return;
          }
          const source = URL.createObjectURL(file);
          urls.current.push(source);
          const lane = file.type.startsWith('audio')
            ? 'Imported audio'
            : 'Overlays';
          setLanes((all) => (all.includes(lane) ? all : [...all, lane]));
          const item: AssemblyItem = {
            ...sampleItems[0],
            kind: file.type.startsWith('audio') ? 'audio' : 'overlay',
            id: crypto.randomUUID(),
            lane,
            name: file.name,
            text: undefined,
            source,
            mediaType: file.type,
            shotId:
              selectedShot?.nodeId || !production
                ? selectedShot?.id
                : undefined,
            start: 0,
            duration: Math.min(3, selectedShot?.duration ?? 3),
          };
          setItems((all) => [...all, item]);
          setSelected(item.id);
          setNotice(`${file.name} placed in ${lane}.`);
          e.target.value = '';
        }}
      />
      <span role="status" className="sr-only">
        {notice}
      </span>
    </div>
  );
}
