import { startAudition } from '../../services/audioAudition';
import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type DragEvent,
  type Dispatch,
  type SetStateAction,
} from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Film,
  GripVertical,
  Layers,
  Maximize,
  Maximize2,
  Minimize2,
  SkipBack,
  SkipForward,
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
import { Tabs } from 'radix-ui';
import { Button, IconButton } from '../ui/button';
import { Input } from '../ui/input';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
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
  trimPlacement, trimShortcut, assemblyDuration,assemblyGroups,snapTime,reconcileAssemblyTransitions,
  sampleShots,
  sampleItems,
  shotStart,
  itemStart,
  overruns,
  type AssemblyItem,
} from './assemblyModel';

type Panel = 'preview' | 'timeline';
type Dock = 'left' | 'right' | 'top' | 'bottom';
type LayoutMode = 'docked' | 'split' | 'tabs';
const docks: Dock[] = ['left', 'right', 'top', 'bottom'];
const panelLabel = { preview: 'Preview', timeline: 'Timeline' };
const defaultAxis = (dock: Dock) => dock === 'left' || dock === 'right' ? 'vertical' : 'horizontal';
type DropTarget = { dock: Dock } | { panel: Panel; position: Dock | 'tabs' };
type Layout = {
  mode: LayoutMode;
  activeTab: Panel;
  hidden: boolean;
  preview: Dock;
  timeline: Dock;
  first: Panel;
  splitAxis?: 'horizontal' | 'vertical';
  sizes: Record<Dock, number>;
  rightSplit: number;
  bottomSplit: number;
  previewCollapsed: boolean;
  timelineCollapsed: boolean;
};
const defaults: Layout = {
  mode: 'docked',
  activeTab: 'timeline',
  first: 'preview',
  hidden: false,
  preview: 'right',
  timeline: 'bottom',
  sizes: { left: 360, right: 360, top: 360, bottom: 360 },
  rightSplit: 0.5,
  bottomSplit: 0.5,
  previewCollapsed: false,
  timelineCollapsed: false,
};
function readLayout(kind:string): Layout {
  try {
    const saved = JSON.parse(
      localStorage.getItem('shotgraph:timeline-layout:'+kind) || '{}',
    );
    return {
      mode: saved.mode === 'split' || saved.mode === 'tabs' ? saved.mode : 'docked',
      activeTab: saved.activeTab === 'preview' ? 'preview' : 'timeline',
      hidden: saved.hidden === true,
      preview: saved.mode !== 'docked' && saved.preview !== saved.timeline ? 'bottom' : docks.includes(saved.preview) ? saved.preview : 'right',
      timeline: saved.mode !== 'docked' && saved.preview !== saved.timeline ? 'bottom' : docks.includes(saved.timeline) ? saved.timeline : 'bottom',
      first: saved.first === 'timeline' ? 'timeline' : 'preview',
      splitAxis: saved.splitAxis === 'horizontal' || saved.splitAxis === 'vertical' ? saved.splitAxis : undefined,
      sizes: {
        left: Math.max(280, Math.min(900, Number(saved.sizes?.left) || 360)),
        right: Math.max(280, Math.min(900, Number(saved.sizes?.right ?? saved.width) || 360)),
        top: Math.max(180, Math.min(800, Number(saved.sizes?.top) || 360)),
        bottom: Math.max(180, Math.min(800, Number(saved.sizes?.bottom ?? saved.height) || 360)),
      },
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
  kind?:'video'|'motion';
  standalone?: boolean;
  layoutId?: string;
  documentScope?: string;
  renderTimeline?: (time: number, seek: (time: number) => void) => ReactNode;
  request?: import('../canvas/workingCuts').TimelineRequest;
  children?: ReactNode;
  initial?: AssemblyDocument;
  document?: AssemblyDocument;
  production?: boolean;
  canEdit?: boolean;
  playbackReady?: boolean;
  playbackBuffering?: boolean;
  fps?: number;
  onChange?: (doc: AssemblyDocument) => void;
  onEditing?: (editing: boolean) => void;
  onSelectSource?: (id: string) => void;
  onOpenSource?: (id: string) => void;
  sourceUpdate?: (placementId: string) => ReactNode;
  selectedSource?: string | null;
  onImport?: (file: File, placementId?: string) => Promise<void>;
  onPickSource?: (kind: 'audio' | 'overlay') => void;
  audioOptions?: { id: string; title: string; duration?: number }[];
  onReplaceAudio?: (layerId: string, replacementNodeId: string) => void;
  renderPreview?: (
    doc: AssemblyDocument,
    time: number,
    playing: boolean,
    pause: () => void,
    options: { muted: boolean; guides: boolean },
  ) => ReactNode;
  safeAreas?: boolean;
  onToggleSafeAreas?: () => void;
  defaultTitleSize?: number;
  takeOptions?: (
    shot: AssemblyDocument['shots'][number],
  ) => { id: string; title: string; duration?: number }[];
  toolbar?: ReactNode;
  addOptions?: ReactNode;
}
/** Requests already carried out, so an editor that opens again does not repeat them. */
const answered = new WeakSet<object>();

export function AssemblyWorkspace({
  kind='video',
  standalone = false,
  layoutId,
  documentScope,
  renderTimeline,
  safeAreas = false,
  onToggleSafeAreas,
  defaultTitleSize = 32,
  request,
  children,
  initial,
  document: controlledDocument,
  production = false,
  canEdit = true,
  playbackReady = true,
  playbackBuffering = false,
  fps = 30,
  onChange,
  onEditing,
  onSelectSource,
  onOpenSource = onSelectSource,
  sourceUpdate,
  selectedSource,
  onImport,
  onPickSource,
  audioOptions,
  onReplaceAudio,
  renderPreview,
  takeOptions,
  toolbar,
  addOptions,
}: WorkspaceProps) {
  const layoutKey = layoutId ? `${layoutId}:${kind}` : kind;
  const [layout, setLayout] = useState(() => readLayout(layoutKey));
  /** Full-screen Edit: the canvas steps aside and the preview and timeline take the whole window. */
  const [fullEdit, setFullEdit] = useState(false);
  const effectiveHidden = !standalone && layout.hidden;
  const sideUsed = !effectiveHidden && (['left', 'right'] as const).some(dock => layout.preview === dock || layout.timeline === dock);
  const [dragPanel, setDragPanel] = useState<Panel>();
  const [highlight, setHighlight] = useState('');
  const movePanel = (name: Panel, target: DropTarget) => {
    setLayout(old => {
      const other = name === 'preview' ? 'timeline' : 'preview';
      const dock = 'dock' in target ? target.dock : old[target.panel];
      if ('dock' in target) {
        return { ...old, [name]: dock, mode: old[other] === dock ? 'split' : 'docked',
          splitAxis: defaultAxis(dock), hidden: false, [`${name}Collapsed`]: false };
      }
      if (target.panel === name) return old;
      if (target.position === 'tabs') {
        return { ...old, [name]: dock, mode: 'tabs', activeTab: name, hidden: false };
      }
      const first = target.position === 'top' || target.position === 'left' ? name : other;
      return { ...old, [name]: dock, first, mode: 'split', hidden: false,
        splitAxis: defaultAxis(target.position) === 'vertical' ? 'horizontal' : 'vertical',
        ...(target.position === 'left' || target.position === 'right' ? { bottomSplit: 0.5 } : { rightSplit: 0.5 }),
        [`${name}Collapsed`]: false, [`${other}Collapsed`]: false };
    });
  };
  const finishDrag = () => { setDragPanel(undefined); setHighlight(''); };
  const startDrag = (event: DragEvent, name: Panel) => {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('application/x-shotgraph-panel', name);
    setDragPanel(name);
  };
  const initialDoc = initial ?? {
    ...emptyAssembly,
    shots: sampleShots,
    items: sampleItems,
    lanes: ['Text', 'Music', 'Station ambience', 'Overlays'],
  };
  const [localDoc, setLocalDoc] = useState<AssemblyDocument>(initialDoc);
  const doc = controlledDocument ?? localDoc;
  const currentDoc = useRef(doc); currentDoc.current = doc;
  const setDoc: Dispatch<SetStateAction<AssemblyDocument>> = action => {
    const next = typeof action === 'function' ? action(currentDoc.current) : action;
    currentDoc.current = next;
    if (controlledDocument) onChange?.(next); else setLocalDoc(next);
  };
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
  const cancelGesture = () => {
    const previous = pendingSnapshot.current;
    pendingSnapshot.current = undefined;
    gesture.current = false;
    if (previous) {
      lastNotified.current = previous;
      setDoc(previous);
    }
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
  const lastScope = useRef(documentScope);
  useEffect(() => {
    if (lastScope.current !== documentScope) {
      lastScope.current = documentScope;
      lastNotified.current = doc;
      pendingSnapshot.current = undefined;
      history.current = [];
      future.current = [];
      setSelected((id) => doc.shots.some((clip) => clip.id === id) || doc.items.some((clip) => clip.id === id) ? id : doc.shots[0]?.id ?? '');
      updateHistory((count) => count + 1);
      return;
    }
    if (doc === lastNotified.current || !canEdit) {
      lastNotified.current = doc;
      return;
    }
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
  }, [doc, onChange, documentScope, canEdit]);
  const [selected, setSelected] = useState(initialDoc.shots[0]?.id ?? '');
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!playing) return;
    const run = startAudition();
    const pause = () => setPlaying(false);
    run.signal.addEventListener('abort', pause, { once: true });
    return () => {
      run.signal.removeEventListener('abort', pause);
      run.abort();
    };
  }, [playing]);
  const pendingPlay = useRef(false);
  const previewPanel = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!playbackReady) setPlaying(false);
    else if (pendingPlay.current) { pendingPlay.current = false; if (request) answered.add(request); setPlaying(true); }
  }, [playbackReady]);
  const [loop, setLoop] = useState(false);
  const [screeningMuted, setScreeningMuted] = useState(false);
  const [screeningGuides, setScreeningGuides] = useState<boolean>();
  const guides = onToggleSafeAreas ? safeAreas : screeningGuides ?? safeAreas;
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
        from === to
      )
        return all;
      const next = [...all];
      const [shot] = next.splice(from, 1);
      next.splice(to, 0, shot);
      setNotice(`${shot.name} moved to position ${to + 1}.`);
      return reconcileAssemblyTransitions(next, fps);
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
        if (!canEdit || s.id !== id) return s;
        const duration = initialDuration ?? s.duration;
        const trim = initialTrim ?? s.trimStart ?? 0;
        const minimum=Math.max(1/fps,(all[all.findIndex(v=>v.id===id)-1]?.transition?.duration??0)+(s.transition?.duration??0)+1/fps);
        const boundary=shotStart(all,s.id)+(edge==='end'?duration:0);
        const frames = initialDuration!==undefined&&snapping?snapTime(boundary+delta,fps,[time,...all.filter(v=>v.id!==id).flatMap(v=>[shotStart(all,v.id),shotStart(all,v.id)+v.duration])],.08)-boundary:Math.round(delta*fps)/fps;
        return trimPlacement(s, edge, frames, minimum, duration, trim);
      }),
    );
  const total = assemblyDuration(shots, kind === 'motion' && shots.length ? [] : items);
  const sceneGroups=assemblyGroups(shots);
  const sceneBands = sceneGroups.map((group, index) => {
    const start = shotStart(shots, group.shots[0].id);
    const next = sceneGroups[index + 1]?.shots[0];
    const last = group.shots.at(-1)!;
    const end = next ? shotStart(shots, next.id) : shotStart(shots, last.id) + last.duration;
    const hue = Array.from(group.scene).reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) % 360, 197);
    return { start, end, group, hue };
  });
  const [snapping,setSnapping]=useState(true);
  const snap=(value:number,exclude?:string)=>snapTime(value,fps,snapping?[time,...shots.filter(s=>s.id!==exclude).flatMap(s=>[shotStart(shots,s.id),shotStart(shots,s.id)+s.duration]),...items.filter(i=>i.id!==exclude).flatMap(i=>[itemStart(shots,i),itemStart(shots,i)+i.duration])]:[],.08);
  const moveScene=(from:string,to:string)=>setShots(all=>{const groups=assemblyGroups(all),a=groups.findIndex(g=>g.key===from),b=groups.findIndex(g=>g.key===to);if(a<0||b<0)return all;const [group]=groups.splice(a,1);groups.splice(b,0,group);return reconcileAssemblyTransitions(groups.flatMap(g=>g.shots),fps);});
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
    // An editor opened again, for another cut say, does not start playing on an old request.
    if (!request || answered.has(request)) return;
    if (!request.sceneId && !request.pendingTake) setTime(0);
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
    pendingPlay.current = request.play && !playbackReady;
    if (!pendingPlay.current) answered.add(request);
    setPlaying(request.play && playbackReady);
  }, [request]);
  const activeShot =
    shots.find(
      (s) =>
        time >= shotStart(shots, s.id) &&
        time < shotStart(shots, s.id) + s.duration,
    ) || shots[shots.length - 1];
  useEffect(() => {
    try {
      localStorage.setItem('shotgraph:timeline-layout:'+layoutKey, JSON.stringify(layout));
    } catch {
      /* Layout remains usable when storage is unavailable. */
    }
  }, [layout, layoutKey]);
  useEffect(() => () => urls.current.forEach(URL.revokeObjectURL), []);
  useEffect(() => {
    setTime((t) => Math.min(t, total));
  }, [total]);
  useEffect(() => {
    if (!playing || playbackBuffering) return;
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
    playbackBuffering,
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
      size: kind === 'text' ? defaultTitleSize : sampleItems[0].size,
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
  const resize = (dock: Dock, axis: 'width' | 'height', delta: number) =>
    setLayout(old => {
      const side = axis === 'width';
      const min = side ? 280 : 180;
      const max = side ? Math.min(900, window.innerWidth * 0.7) : Math.min(800, window.innerHeight * 0.75);
      return { ...old, sizes: { ...old.sizes, [dock]: Math.max(min, Math.min(max, old.sizes[dock] + delta)) } };
    });
  const togglePanel = (name: Panel) =>
    setLayout(previous => ({ ...previous, [`${name}Collapsed`]: !previous[`${name}Collapsed`] }));
  const previewHidden = layout.hidden || (layout.mode === 'tabs' ? layout.activeTab !== 'preview' : layout.previewCollapsed);
  const handle = (axis: 'width' | 'height', dock: Dock) => (
    <div
      role="separator"
      tabIndex={0}
      aria-label={`Resize ${dock} dock`}
      aria-orientation={axis === 'width' ? 'vertical' : 'horizontal'}
      aria-valuenow={layout.sizes[dock]}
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
          resize(dock, axis, (['ArrowLeft', 'ArrowUp'].includes(e.key) ? 20 : -20) * (dock === 'left' || dock === 'top' ? -1 : 1));
        }
      }}
      style={{ touchAction: 'none' }}
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId))
          resize(dock, axis, (axis === 'width' ? e.movementX : e.movementY) * (dock === 'left' || dock === 'top' ? 1 : -1));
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
  const panelMenu = (name: Panel) => {
    const other = name === 'preview' ? 'timeline' : 'preview';
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild><IconButton size="icon-sm" label={`${panelLabel[name]} docking options`}><MoreHorizontal /></IconButton></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {docks.map(dock => (
            <DropdownMenuItem key={dock} onSelect={() => movePanel(name, { dock })}>Dock {dock}</DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => movePanel(name, { panel: other, position: 'tabs' })}>Tab with {panelLabel[other]}</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => movePanel(name, { panel: other, position: 'left' })}>Split beside {panelLabel[other]}</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => movePanel(name, { panel: other, position: 'bottom' })}>Split below {panelLabel[other]}</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setLayout(defaults)}>Reset docking</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  };

  const dropZone = (key: string, label: string, target: DropTarget, className: string) => (
    <div key={key} aria-label={label} data-panel-drop={key} data-active={highlight === key}
      className={`pointer-events-auto ${className}`}
      onDragOver={event => {
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = 'move';
        setHighlight(current => current === key ? current : key);
      }}
      onDragLeave={() => setHighlight(current => current === key ? '' : current)}
      onDrop={event => {
        event.preventDefault();
        event.stopPropagation();
        if (dragPanel) movePanel(dragPanel, target);
        finishDrag();
      }}
    />
  );

  const dockPreview = (label: string, placement: string, style?: React.CSSProperties) => (
    <div data-dock-preview aria-hidden="true" style={style}
      className={`pointer-events-none absolute z-10 flex items-center justify-center border-2 border-sky-500 bg-sky-500/20 ${placement}`}>
      <span className="max-w-[90%] rounded bg-surface px-2.5 py-1 text-center text-xs font-medium text-text-primary shadow-dialog">
        {label}
      </span>
    </div>
  );

  const edgeTarget = (dock: Dock, source: Panel) => {
    const side = dock === 'left' || dock === 'right';
    const edge = { top: 'inset-x-0 top-0', bottom: 'inset-x-0 bottom-0',
      left: 'inset-y-0 left-0', right: 'inset-y-0 right-0' }[dock];
    const active = highlight === `dock-${dock}`;
    const opposite = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' }[dock];
    const cap = layout[source === 'preview' ? 'timeline' : 'preview'] === opposite ? '42%' : '65%';
    return (
      <div key={dock} className="pointer-events-none absolute inset-0">
        {active && dockPreview(`Dock ${panelLabel[source]} ${dock}`, edge,
          side ? { width: `min(${layout.sizes[dock]}px, ${cap})` } : { height: `min(${layout.sizes[dock]}px, ${cap})` })}
        {dropZone(`dock-${dock}`, `Dock ${dock}`, { dock },
          `absolute z-20 ${edge} ${side ? 'w-6 border-x' : 'h-6 border-y'} border-sky-500/35 bg-sky-500/10`)}
      </div>
    );
  };

  const shotIndex = shots.indexOf(activeShot);
  const panel = (name: Panel, tabbed = false) => {
    const collapsed = !tabbed && layout[`${name}Collapsed`];
    const targetPanel = tabbed && dragPanel === name ? name === 'preview' ? 'timeline' : 'preview' : name;
    return (
      <section ref={name === 'preview' ? previewPanel : undefined}
        key={name}
        aria-label={
          name === 'preview' ? 'Assembly preview' : 'Assembly timeline'
        }
        className={`relative flex min-h-0 min-w-0 flex-col overflow-hidden bg-surface ${dragPanel === name && !tabbed ? "opacity-65" : ""} ${collapsed ? 'shrink-0' : 'flex-1'}`}
      >
        <header className="flex min-h-10 shrink-0 flex-wrap items-center gap-1 border-b border-subtle px-2 py-1">
          {!tabbed && <div draggable aria-label={`Drag ${panelLabel[name]}`} title="Drag to dock"
            onDragStart={event => startDrag(event, name)} onDragEnd={finishDrag}
            className="flex min-h-7 cursor-grab select-none items-center gap-1.5 rounded px-1.5 hover:bg-hover active:cursor-grabbing">
            <GripVertical aria-hidden className="size-3.5 text-text-muted" />
            <h2 className="text-xs font-semibold">{panelLabel[name]}</h2>
          </div>}
          {name === 'preview' && !collapsed && activeShot && <span className="min-w-0 truncate border-l border-subtle pl-2 text-xs text-text-muted" title={activeShot.name}>{activeShot.name}</span>}
          {name === 'timeline' && !collapsed && previewHidden && <>
            <Button size="sm" variant="quiet" disabled={total <= 0 || !playbackReady}
              onClick={() => { if (!playing && time >= total) setTime(0); setPlaying(!playing); }}>
              {playing ? 'Pause' : 'Play'}
            </Button>
            <input type="range" aria-label="Timeline playback position" min={0} max={total || 0}
              step={1 / fps} value={time} onChange={(event) => setTime(Number(event.target.value))} />
          </>}
          {name==='timeline'&&!collapsed&&!renderTimeline&&<Button size="sm" variant="quiet" aria-pressed={snapping} onClick={()=>setSnapping(v=>!v)}>Snap</Button>}
          {name === 'timeline' && !collapsed && items.some((i) => overruns(shots, i)) && (
            <span
              role="status"
              className="text-xs text-danger"
              title="Some items extend beyond their attachment. Adjust timing before delivery."
            >
              Timing warning
            </span>
          )}
          {name === 'timeline' && !collapsed && !renderTimeline && (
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
            {name === 'preview' && !collapsed && (kind === 'motion' ? 'Motion' : 'Film')}
          </span>
          {name === 'timeline' && !collapsed && !renderTimeline && (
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
              <div role="group" aria-label="Timeline zoom" className="flex items-center rounded border border-subtle">
                <Button size="sm" variant="quiet" aria-pressed={zoom === 1} onClick={() => setZoom(1)}>Fit</Button>
                <Button size="sm" variant="quiet" aria-pressed={zoom === 2} onClick={() => setZoom(2)}>2×</Button>
              </div>
            </>
          )}
          {!tabbed && (!collapsed || layout.preview !== layout.timeline) && panelMenu(name)}
          {!tabbed && <IconButton
            size="icon-sm"
            label={`${collapsed ? 'Restore' : 'Collapse'} ${name}`}
            aria-expanded={!collapsed}
            onClick={() => togglePanel(name)}
          >
            {collapsed ? <ChevronDown /> : <ChevronUp />}
          </IconButton>}
        </header>
        {(!collapsed || name === 'preview') &&
          (name === 'preview' ? (
            <>
              <div className={collapsed ? "hidden" : "flex min-h-20 flex-1 items-center justify-center overflow-hidden bg-app p-3"}>
                {renderPreview ? (
                  renderPreview(doc, time, playing, () => setPlaying(false), { muted: screeningMuted, guides })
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
              <div className={collapsed ? "hidden" : "space-y-2 border-t border-subtle p-3"}>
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
                    <IconButton size="icon-sm" label="Previous shot" disabled={shotIndex <= 0}
                      onClick={() => { setPlaying(false); setTime(shotStart(shots, shots[shotIndex - 1]?.id)); }}><SkipBack /></IconButton>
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
                      disabled={total <= 0 || !playbackReady}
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
                    <IconButton size="icon-sm" label="Next shot" disabled={shotIndex < 0 || shotIndex >= shots.length - 1}
                      onClick={() => { setPlaying(false); setTime(shotStart(shots, shots[shotIndex + 1]?.id)); }}><SkipForward /></IconButton>
                    <IconButton size="icon-sm" label="Fullscreen preview" onClick={() => {
                      if (document.fullscreenElement === previewPanel.current) void document.exitFullscreen().catch(() => {});
                      else void previewPanel.current?.requestFullscreen?.().catch(() => {});
                    }}><Maximize /></IconButton>
                  </div>
                </div>
                {renderPreview && <div className="flex flex-wrap gap-1">
                  <Button size="sm" variant="quiet" aria-pressed={screeningMuted} onClick={() => setScreeningMuted(!screeningMuted)}>
                    {screeningMuted ? 'Audio muted' : 'Audio on'}
                  </Button>
                  <Button size="sm" variant="quiet" aria-pressed={guides} onClick={onToggleSafeAreas ?? (() => setScreeningGuides(!guides))}>Guides</Button>
                </div>}
                {!renderTimeline && <Button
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
                </Button>}
              </div>
            </>
          ) : renderTimeline ? renderTimeline(time, (next) => { setPlaying(false); setTime(next); }) : (
            <>
              <div
                className="min-h-20 flex-1 overflow-auto"
                inert={!canEdit || undefined}
              >
                <div className="relative" style={{ minWidth: 460, width: `${zoom * 100}%` }}>
                  {kind === 'video' && <div aria-hidden="true" data-testid="scene-bands" className="pointer-events-none absolute inset-y-8 left-40 right-0">
                    {sceneBands.map(({ start, end, group, hue }) => <div key={group.key} className="absolute inset-y-0 border-l"
                      style={{ left: `${start / (total || 1) * 100}%`, width: `${(end - start) / (total || 1) * 100}%`,
                        backgroundColor: `hsl(${hue} 58% 55% / 0.12)`, borderColor: `hsl(${hue} 58% 55% / 0.45)` }} />)}
                  </div>}
                  <div className="sticky top-0 z-30 flex h-8 border-b border-subtle bg-surface">
                    <span className="sticky left-0 z-40 bg-surface w-40 shrink-0 px-3 pt-1 font-mono text-xs text-text-muted">
                      {clock(time, fps)}
                    </span>
                    <div className="relative flex flex-1 justify-between px-2 font-mono text-xs text-text-muted">
                      <input type="range" aria-label="Track ruler position" min={0} max={total} step={1 / fps} value={time}
                        className="peer absolute inset-0 z-10 size-full cursor-ew-resize opacity-0"
                        onChange={(event) => { setPlaying(false); setTime(event.currentTarget.valueAsNumber); }} />
                      {[0, 1, 2, 3, 4].map((n) => <span key={n} aria-hidden="true" className="self-center">{((total * n) / 4).toFixed(1)}s</span>)}
                      <div className="pointer-events-none absolute inset-0 peer-focus-visible:ring-1 peer-focus-visible:ring-inset peer-focus-visible:ring-focus" aria-hidden="true" />
                    </div>
                  </div>
                  <div className="flex h-7 border-b border-subtle">
                    <span className="sticky left-0 z-20 w-40 shrink-0 bg-surface px-3 text-xs text-text-muted">
                      Scenes
                    </span>
                    <div className="flex flex-1">
                      {sceneBands.map(({ group, start, end, hue }, index) => {
                        return <button key={group.key} draggable className="min-w-0 truncate border-r border-subtle px-2 text-left text-xs text-text-muted focus-visible:ring-1 focus-visible:ring-focus" style={{width:`${((end-start)/(total||1))*100}%`, backgroundColor: `hsl(${hue} 58% 55% / 0.18)`}} aria-label={`Move scene ${group.shots[0].scene}`}
                          onDragStart={event=>{dragScene.current=group.key;event.dataTransfer.setData('text/plain',group.key);}}
                          onDragOver={event=>{if(dragScene.current)event.preventDefault();}}
                          onDrop={event=>{event.preventDefault();if(dragScene.current)moveScene(dragScene.current,group.key);dragScene.current=undefined;}}
                          onDragEnd={()=>{dragScene.current=undefined;}}
                          onKeyDown={event=>{if(!event.altKey||!['ArrowLeft','ArrowRight'].includes(event.key))return;event.preventDefault();const target=sceneGroups[index+(event.key==='ArrowLeft'?-1:1)];if(target)moveScene(group.key,target.key);}}>{group.shots[0].scene}</button>;
                      })}
                    </div>
                  </div>
                  {kind === 'video' && shots.length > 0 && <div className="relative flex h-7 border-b border-subtle" role="group" aria-label="Shot markers">
                    <span className="sticky left-0 z-20 w-40 shrink-0 bg-surface px-3 text-xs leading-7 text-text-muted">Shot markers</span>
                    <div className="relative flex-1">
                      {shots.map((shot, index) => <button key={shot.id} type="button"
                        aria-label={`Go to shot ${index + 1}: ${shot.name}`} title={shot.name}
                        className="absolute inset-y-1 z-10 min-w-0 truncate border-l border-focus/60 pl-1 text-left font-mono text-xs text-text-muted hover:text-text-primary focus-visible:ring-1 focus-visible:ring-focus"
                        style={{ left: `${shotStart(shots, shot.id) / (total || 1) * 100}%`,
                          maxWidth: `${((shots[index + 1] ? shotStart(shots, shots[index + 1].id) - shotStart(shots, shot.id) : shot.duration) / (total || 1)) * 100}%` }}
                        onClick={() => { setPlaying(false); setSelected(shot.id); setTime(shotStart(shots, shot.id)); }}>
                        {String(index + 1).padStart(2, '0')}
                      </button>)}
                    </div>
                  </div>}
                  <div className="flex border-b border-subtle">
                    <div className="sticky left-0 z-20 flex w-40 shrink-0 items-center gap-2 bg-surface px-3 text-xs">
                      <Film size={14} />
                      Picture
                    </div>
                    <div className="relative flex h-20 flex-1 py-1">
                      {shots.map((s, index) => (
                        <div
                          key={s.id}
                          className={`group absolute inset-y-1 min-w-0 rounded-sm border ${selected === s.id ? 'border-control bg-card' : 'border-subtle bg-app/75'}`}
                          style={{
                            left:`${(shotStart(shots,s.id)/(total||1))*100}%`,width: `${(s.duration / (total || 1)) * 100}%`,zIndex:selected===s.id?15:index,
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
                            style={{paddingLeft:index>0&&shots[index-1].transition?`calc(${100*shots[index-1].transition!.duration/s.duration}% + 12px)`:undefined}}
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
                            {s.thumbnail && <img alt="" className="absolute right-2 bottom-1 h-8 max-w-[40%] object-contain" src={s.thumbnail} />}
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
                                !index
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
                                index === shots.length - 1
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
                                                take: take.title, takeId: take.id, thumbnail: undefined,
                                                videoSourceDuration: take.duration, sourceDuration: take.duration,
                                              }
                                            : shot,
                                        ),
                                      )
                                    }
                                  >

                                    {take.title}
                                    {(s.takeId ?? s.take) === take.id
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
                          {s.transition&&<span className="pointer-events-none absolute inset-y-0 right-0 border-l border-subtle bg-hover" style={{width:`${100*s.transition.duration/s.duration}%`}} title={`${s.transition.kind} · ${s.transition.duration.toFixed(2)}s`}/>}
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
                              className={`absolute inset-y-0 z-10 w-[min(8px,24%)] cursor-ew-resize rounded-sm hover:bg-hover focus-visible:bg-focus ${edge === 'start' ? 'left-0' : 'right-0'}`}
                              onKeyDown={(e) => {
                                if (
                                  e.key === 'ArrowLeft' ||
                                  e.key === 'ArrowRight'
                                ) {
                                  e.preventDefault();
                                  trimShot(
                                    s.id,
                                    edge,
                                    (e.key === 'ArrowLeft' ? -1 : 1) / fps,
                                  );
                                }
                              }}
                              onPointerDown={(e) => {
                                if (e.button !== 0 || s.placeholder) return;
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
                                cancelGesture();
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
                  {lanes.map((lane) => {
                    const trackItems = items.filter((item) => item.lane === lane);
                    const ends: number[] = [];
                    const rows = new Map(trackItems.slice().sort((a, b) => itemStart(shots, a) - itemStart(shots, b)).map((item) => {
                      const start = itemStart(shots, item);
                      const available = ends.findIndex((end) => end <= start + 0.00001);
                      const row = available < 0 ? ends.length : available;
                      ends[row] = start + item.duration;
                      return [item.id, row];
                    }));
                    return <div
                      key={lane}
                      style={{ height: Math.max(40, ends.length * 32 + 8) }}
                      className="flex border-b border-subtle"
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
                        {trackItems.map((i) => (
                            <div
                              key={i.id}
                              className={`absolute h-7 rounded-sm border ${overruns(shots, i) ? 'border-danger' : selected === i.id ? 'border-control' : 'border-subtle'} ${muted.includes(lane) ? 'opacity-40' : ''}`}
                              style={{
                                top: 4 + (rows.get(i.id) ?? 0) * 32,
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
                                        ? i.placeholder ? `${i.name} · Take missing` : i.name
                                        : `Trim ${i.name} ${edge}`
                                    }
                                    className={
                                      edge === 'move'
                                        ? `absolute inset-0 truncate rounded-sm px-2 text-left text-xs focus-visible:ring-1 focus-visible:ring-focus ${i.placeholder ? 'bg-surface/70 italic text-text-muted' : 'bg-card/90'}`
                                        : `absolute inset-y-0 z-10 w-[min(8px,24%)] cursor-ew-resize hover:bg-hover focus-visible:bg-focus ${edge === 'start' ? 'left-0' : 'right-0'}`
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
                                                snap(g.start + delta + shotStart(shots,item.shotId),g.id)-shotStart(shots,item.shotId),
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
                                      cancelGesture();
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
                                        {i.name}{i.placeholder ? ' · Take missing' : ''}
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
                  })}
                </div>
              </div>
              {selectedShot&&!selectedItem&&<div className="max-h-[42%] shrink-0 overflow-y-auto border-t border-subtle p-3" inert={!canEdit||undefined}>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h3 className="text-xs font-semibold">{selectedShot.name}</h3>{sourceUpdate?.(selectedShot.id)}<Button size="sm" variant="quiet" disabled={!onOpenSource || !(selectedShot.nodeId ?? selectedShot.takeId)} onClick={()=>{ setPlaying(false); onOpenSource?.((selectedShot.nodeId ?? selectedShot.takeId)!); }}>Open source</Button></div>
                <div className="grid gap-2" style={{gridTemplateColumns:'repeat(auto-fit,minmax(120px,1fr))'}}>
                {number('Clip volume (%)',selectedShot.volume??100,volume=>setShots(all=>all.map(s=>s.id===selectedShot.id?{...s,volume}:s)),0,100)}
                <label className="text-xs text-text-muted">Transition to next
                  <Select value={selectedShot.transition?.kind??'cut'} disabled={shots.at(-1)?.id===selectedShot.id} onValueChange={value=>{
                    setShots(all=>all.map((shot,index)=>{
                      if(shot.id!==selectedShot.id)return shot;
                      if(value==='cut')return{...shot,transition:undefined};
                      const duration=Math.max(1/fps,Math.floor(Math.min(.5,shot.duration/3,(all[index+1]?.duration??shot.duration)/3)*fps)/fps);
                      return{...shot,transition:{kind:value as 'dissolve'|'fade-black',duration}};
                    }));
                  }}><SelectTrigger aria-label="Transition to next"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="cut">Cut</SelectItem><SelectItem value="dissolve">Cross-dissolve</SelectItem><SelectItem value="fade-black">Fade through black</SelectItem></SelectContent></Select>
                </label>
                {selectedShot.transition&&number('Transition duration (s)',selectedShot.transition.duration,duration=>setShots(all=>all.map(s=>s.id===selectedShot.id?{...s,transition:{...s.transition!,duration:Math.round(duration*fps)/fps}}:s)),1/fps,Math.min(selectedShot.duration,shots[shots.findIndex(s=>s.id===selectedShot.id)+1]?.duration??selectedShot.duration)-1/fps)}
                </div>
              </div>}
              {selectedItem && (
                <div
                  className="max-h-[42%] shrink-0 overflow-y-auto border-t border-subtle p-3"
                  inert={!canEdit || undefined}
                >
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <h3 className="truncate text-xs font-semibold">
                      {selectedItem?.name || selectedShot?.name}
                    </h3>
                    {sourceUpdate?.(selectedItem.id)}
                    {selectedItem.nodeId && onOpenSource && <Button size="sm" variant="quiet"
                      onClick={() => { setPlaying(false); onOpenSource(selectedItem.nodeId!); }}>Open source node</Button>}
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
                          audioOptions &&
                          audioOptions.length > 0 &&
                          onReplaceAudio && (
                            <label className="col-span-2 min-w-0 text-xs text-text-muted">
                              Audio source / take
                              <Select
                                value={selectedItem.nodeId ?? ''}
                                onValueChange={(value) => {
                                  if (value && value !== selectedItem.nodeId) {
                                    onReplaceAudio(selectedItem.id, value);
                                  }
                                }}
                              >
                                <SelectTrigger
                                  aria-label="Replace placed audio take"
                                  className="mt-1 h-7 w-full min-w-0 [&>span]:truncate"
                                >
                                  <SelectValue placeholder="Choose audio take" />
                                </SelectTrigger>
                                <SelectContent>
                                  {audioOptions.map((opt) => (
                                    <SelectItem key={opt.id} value={opt.id}>
                                      {opt.title}
                                      {typeof opt.duration === 'number'
                                        ? ` (${opt.duration.toFixed(2)}s)`
                                        : ''}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </label>
                          )}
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
                        {selectedItem.kind === 'audio' && <Button size="sm" variant="quiet"
                          disabled={time < shotStart(shots, selectedItem.shotId) || (kind === 'motion' && shots.length > 0 && time + selectedItem.duration > total)}
                          onClick={() => patch({ start: Math.max(0, time - shotStart(shots, selectedItem.shotId)) })}>
                          Place at playhead
                        </Button>}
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
                            <label className="min-w-0 text-xs text-text-muted">
                              Blend mode
                              <Select
                                value={selectedItem.blendMode || 'normal'}
                                onValueChange={(blendMode) =>
                                  patch({
                                    blendMode: blendMode as
                                      | 'normal'
                                      | 'screen'
                                      | 'multiply'
                                      | 'additive',
                                  })
                                }
                              >
                                <SelectTrigger
                                  aria-label="Blend mode"
                                  className="mt-1 h-7 w-full min-w-0 [&>span]:truncate"
                                >
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  {(
                                    [
                                      ['normal', 'Normal'],
                                      ['screen', 'Screen'],
                                      ['multiply', 'Multiply'],
                                      ['additive', 'Additive (Linear Dodge)'],
                                    ] as const
                                  ).map(([value, label]) => (
                                    <SelectItem key={value} value={value}>
                                      {label}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </label>
                          </>
                        ) : null}
                        {selectedItem.kind !== 'text' && (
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
                            {selectedItem.kind === 'audio' && (
                              <label className="flex items-center gap-2 text-xs">
                                <input type="checkbox" checked={!!selectedItem.loop}
                                  onChange={(event) => patch(event.target.checked ? { loop: true, sourceDuration: undefined } : { loop: undefined })} />
                                Loop to fill the clip
                              </label>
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
        {dragPanel && dragPanel !== targetPanel && !collapsed && (!tabbed || layout.activeTab === name) && (
          <div className="pointer-events-none absolute inset-0 z-30 grid grid-cols-[24%_1fr_24%] grid-rows-[24%_1fr_24%]">
            {([
              ['top', 'Split above', 'col-span-3 col-start-1 row-start-1', 'inset-x-0 top-0 h-1/2'],
              ['left', 'Split left', 'col-start-1 row-start-2', 'inset-y-0 left-0 w-1/2'],
              ['tabs', 'Tab with', 'col-start-2 row-start-2', 'inset-0'],
              ['right', 'Split right', 'col-start-3 row-start-2', 'inset-y-0 right-0 w-1/2'],
              ['bottom', 'Split below', 'col-span-3 col-start-1 row-start-3', 'inset-x-0 bottom-0 h-1/2'],
            ] as const).map(([position, label, hitArea, previewArea]) => {
              const key = `${targetPanel}-${position}`;
              return (
                <div key={key} className="contents">
                  {dropZone(key, label, { panel: targetPanel, position }, `z-20 ${hitArea}`)}
                  {highlight === key && dockPreview(position === 'tabs'
                    ? `Tab with ${panelLabel[targetPanel]}`
                    : `${panelLabel[dragPanel]} ${position === 'left' || position === 'right' ? `${position} of` : position === 'top' ? 'above' : 'below'} ${panelLabel[targetPanel]}`, previewArea)}
                </div>
              );
            })}
          </div>
        )}
      </section>
    );
  };
  const renderDock = (dock: Dock) => {
    const second: Panel = layout.first === 'preview' ? 'timeline' : 'preview';
    const names = [layout.first, second].filter(name => layout[name] === dock);
    if (!names.length) return null;
    const side = dock === 'left' || dock === 'right';
    const opposingDock = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' } as const;
    const opposing = !effectiveHidden && [layout.preview, layout.timeline].includes(opposingDock[dock]);
    const tabbed = names.length === 2 && layout.mode === 'tabs';
    const collapsed = !tabbed && names.every(name => layout[`${name}Collapsed`]);
    const horizontal = (layout.splitAxis ?? defaultAxis(dock)) === 'horizontal';
    const splitKey = horizontal ? 'bottomSplit' : 'rightSplit';
    const ratio = layout[splitKey];
    const resizeSplit = (value: number) => setLayout(old => ({ ...old, [splitKey]: Math.max(0.2, Math.min(0.8, value)) }));
    const divider = names.length === 2 && names.every(name => !layout[`${name}Collapsed`]) && (
      <div role="separator" tabIndex={0} aria-label="Resize preview and timeline split"
        aria-orientation={horizontal ? 'vertical' : 'horizontal'} aria-valuemin={20} aria-valuemax={80}
        aria-valuenow={Math.round(ratio * 100)}
        className={`shrink-0 touch-none bg-subtle hover:bg-hover focus-visible:bg-focus ${horizontal ? 'w-1.5 cursor-col-resize' : 'h-1.5 cursor-row-resize'}`}
        onKeyDown={event => {
          const keys = horizontal ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
          if (!keys.includes(event.key)) return;
          event.preventDefault();
          resizeSplit(ratio + (event.key === keys[0] ? -0.05 : 0.05));
        }}
        onPointerDown={event => {
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={event => {
          if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
          const rect = event.currentTarget.closest('[data-panel-dock]')?.getBoundingClientRect();
          if (rect) resizeSplit(horizontal ? (event.clientX - rect.left) / rect.width : (event.clientY - rect.top) / rect.height);
        }}
      />
    );
    const expandPanels = standalone || fullEdit;
    const grow = expandPanels && !collapsed && (side || !sideUsed);
    const resizeHandle = !effectiveHidden && !collapsed && !grow && handle(side ? 'width' : 'height', dock);
    return (
      <>
        {(dock === 'right' || dock === 'bottom') && resizeHandle}
        {!effectiveHidden && collapsed && side && (
          <div className="flex w-10 shrink-0 flex-col items-center gap-1 border-x border-subtle bg-surface py-1">
            {names.map(name => (
              <IconButton key={name} size="icon-sm" label={`Restore ${name}`} aria-expanded={false} draggable
                onDragStart={event => startDrag(event, name)} onDragEnd={finishDrag} onClick={() => togglePanel(name)}>
                {name === 'preview' ? <Film /> : <Layers />}
              </IconButton>
            ))}
          </div>
        )}
        <div data-panel-dock={dock}
          className={effectiveHidden || (side && collapsed) ? 'hidden' : grow ? `flex min-h-0 min-w-0 flex-1 overflow-hidden ${horizontal ? '' : 'flex-col'}` :
            `flex min-h-0 min-w-0 shrink-0 overflow-hidden ${side ? opposing ? 'max-w-[42%]' : 'max-w-[65%]' : opposing ? 'max-h-[42%]' : 'max-h-[65%]'} ${horizontal ? '' : 'flex-col'}`}
          style={grow ? undefined : side ? { width: layout.sizes[dock] } : { height: collapsed ? 40 : layout.sizes[dock] }}>
          {tabbed ? (
            <Tabs.Root value={layout.activeTab} onValueChange={value => setLayout(old => ({ ...old, activeTab: value as Panel }))}
              className="flex min-h-0 min-w-0 flex-1 flex-col bg-surface">
              <Tabs.List aria-label="Editing panels" className="flex shrink-0 gap-1 border-b border-subtle px-1">
                {names.map(name => (
                  <div key={name} className="flex min-w-0 items-center data-[tab-drop-active=true]:bg-sky-500/20 data-[tab-drop-active=true]:ring-1 data-[tab-drop-active=true]:ring-inset data-[tab-drop-active=true]:ring-sky-500"
                    onDragOver={event => {
                      if (!dragPanel || dragPanel === name) return;
                      event.preventDefault();
                      setHighlight(`tab-${name}`);
                    }}
                    onDragLeave={() => setHighlight(current => current === `tab-${name}` ? '' : current)}
                    data-tab-drop-active={highlight === `tab-${name}`}
                    onDrop={event => {
                      if (!dragPanel || dragPanel === name) return;
                      event.preventDefault();
                      const position = names[0] === name ? dragPanel : name;
                      setLayout(old => ({ ...old, first: position, activeTab: dragPanel }));
                      finishDrag();
                    }}>
                    <Tabs.Trigger value={name} draggable onDragStart={event => startDrag(event, name)} onDragEnd={finishDrag}
                      aria-label={panelLabel[name]} title="Drag to dock"
                      className="flex min-w-0 cursor-grab items-center gap-1 border-b-2 border-transparent px-2 py-2 text-xs text-text-muted focus-visible:ring-2 focus-visible:ring-focus data-[state=active]:border-focus data-[state=active]:text-text-primary">
                      <GripVertical aria-hidden className="size-3.5 shrink-0" /><span className="truncate">{panelLabel[name]}</span>
                    </Tabs.Trigger>
                    {panelMenu(name)}
                  </div>
                ))}
              </Tabs.List>
              {names.map(name => (
                <Tabs.Content key={name} value={name} forceMount className="flex min-h-0 min-w-0 flex-1 data-[state=inactive]:hidden">
                  {panel(name, true)}
                </Tabs.Content>
              ))}
            </Tabs.Root>
          ) : names.map((name, index) => (
            <div key={name} className="contents">
              <div className="flex min-h-0 min-w-0 overflow-hidden" style={{
                flex: names.length === 1 ? '1 1 0%' : layout[`${name}Collapsed`]
                  ? `0 0 ${horizontal ? 104 : 40}px` : `${index === 0 ? ratio : 1 - ratio} 1 0%`,
              }}>
                {panel(name)}
              </div>
              {index === 0 && divider}
            </div>
          ))}
        </div>
        {(dock === 'left' || dock === 'top') && resizeHandle}
      </>
    );
  };
  return (
    <div className={standalone && fullEdit
      ? 'fixed inset-0 z-50 flex min-h-0 min-w-0 flex-col overflow-hidden bg-app text-text-primary'
      : 'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden text-text-primary'}
      data-full-edit={(standalone || fullEdit) || undefined}
      onKeyDown={event => {
        if (event.key === 'Escape' && fullEdit && !(event.target as HTMLElement).closest('[role=dialog],[role=menu],input,textarea')) {
          setFullEdit(false);
          return;
        }
        if (!canEdit || !selected || selected !== selectedShot?.id || event.metaKey || event.ctrlKey || event.altKey ||
            (event.target as HTMLElement).closest('input,textarea,select,[contenteditable=true]')) return;
        const shortcut = trimShortcut(event, fps);
        if (!shortcut) return;
        event.preventDefault();
        trimShot(selected, shortcut.edge, shortcut.delta);
      }}>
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
        <div className="ml-auto flex items-center gap-1">
          <IconButton size="icon-sm" aria-pressed={fullEdit}
            label={fullEdit ? 'Exit full-screen edit' : 'Full-screen edit'}
            onClick={() => { setFullEdit(value => !value); setLayout(old => old.hidden ? { ...old, hidden: false } : old); }}>
            {fullEdit ? <Minimize2 /> : <Maximize2 />}
          </IconButton>
          {!standalone && !fullEdit && <IconButton size="icon-sm" aria-expanded={!layout.hidden}
            label={layout.hidden ? 'Restore editing panels' : 'Collapse editing panels'}
            onClick={() => { if (!layout.hidden) setPlaying(false); setLayout(old => ({ ...old, hidden: !old.hidden })); }}>
            {layout.hidden ? <ChevronDown /> : <ChevronUp />}
          </IconButton>}
        </div>
      </div>
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        {renderDock('top')}
        <div className={(standalone || fullEdit) && !sideUsed ? 'hidden' : 'relative flex min-h-0 flex-1'}>
          {renderDock('left')}
          <div className={standalone || fullEdit ? 'hidden' : 'relative min-h-0 min-w-0 flex-1'}>
            {children || <div className="flex h-full items-center justify-center bg-app text-sm text-text-muted">Your scene canvas</div>}
          </div>
          {renderDock('right')}
          {dragPanel && <div className="pointer-events-none absolute inset-0 z-40">{edgeTarget('left', dragPanel)}{edgeTarget('right', dragPanel)}</div>}
        </div>
        {renderDock('bottom')}
        {dragPanel && (
          <div className="pointer-events-none absolute inset-0 z-40">
            {edgeTarget('top', dragPanel)}{edgeTarget('bottom', dragPanel)}
          </div>
        )}
      </div>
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
