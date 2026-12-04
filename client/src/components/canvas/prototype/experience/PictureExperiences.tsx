import { useEffect, useRef, useState, type ReactNode, type PointerEvent } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, ChevronUp, Maximize, ScanLine, SkipBack, SkipForward, Volume2, VolumeX } from 'lucide-react';
import { Button, IconButton, buttonVariants } from '../../../ui/button';
import { Input } from '../../../ui/input';
import { SegmentedControl } from '../../../ui/segmented-control';
import { cn } from '../../../ui/cn';
import { Frame, Transport, useTransport } from './ReviewControls';
import { cues, lines, locateFrame, offsetOf, panels, sampleAsset, sceneName, sec } from './sceneFixture';

const initialOrder = [0, 1, 2, 3];
const initialDurations = panels.map((panel) => panel.time);
const sum = (items: number[]) => items.reduce((total, value) => total + value, 0);

function LengthInput({ value, update, label = 'Shot length' }: {
  value: number; update: (value: number) => void; label?: string;
}) {
  return <label className="flex flex-wrap items-center gap-2 text-xs text-text-muted">
    {label}
    <Input type="number" aria-label={label} value={value} min={1} max={30} step={0.5}
      className="w-[4.5rem]" onChange={(event) => update(Math.min(30, Math.max(1, Number(event.currentTarget.value))))} />
    <span>s</span>
  </label>;
}

function PlaybackAudio({ file, start, end, playing, time, gain, inPoint = 0 }: {
  file: string; start: number; end: number; playing: boolean; time: number; gain: number; inPoint?: number;
}) {
  const audio = useRef<HTMLAudioElement>(null);
  const active = time >= start && time < end;
  const local = time - start + inPoint;
  useEffect(() => {
    const clip = audio.current;
    if (!clip || !active || clip.readyState === 0) return;
    if (Math.abs(clip.currentTime - local) > 0.25) clip.currentTime = local;
  }, [local, active]);
  useEffect(() => {
    const clip = audio.current;
    if (!clip) return;
    clip.volume = gain;
    if (playing && active) void clip.play().catch(() => {});
    else clip.pause();
  }, [playing, active, gain]);
  return <audio ref={audio} src={sampleAsset(file)} preload="auto" />;
}

type AudioEdit = { start: number; duration: number; inPoint: number };

function CutAudio({ time, playing, sound, mix, edits = {}, dialogueMuted = false, soundMuted = false }: {
  time: number; playing: boolean; sound: boolean; mix?: boolean; edits?: Record<string, AudioEdit>;
  dialogueMuted?: boolean; soundMuted?: boolean;
}) {
  const audio = [
    ...lines.map((line) => ({ ...line, file: line.files[0], duration: line.length, muted: dialogueMuted, gain: 0.8 })),
    ...(mix ? cues.map((cue) => ({ ...cue, muted: soundMuted, gain: 0.28 })) : []),
  ];
  return <>{audio.map((clip) => {
    const { start, duration, inPoint } = edits[clip.id] ?? { ...clip, inPoint: 0 };
    return <PlaybackAudio key={clip.id} file={clip.file} start={start} end={start + duration}
      inPoint={inPoint} playing={playing && sound && !clip.muted} time={time} gain={clip.gain} />;
  })}</>;
}

function ReviewSurface({ children, label, compact }: { children: ReactNode; label: string; compact: ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  const panel = label.toLowerCase();
  return <section aria-label={`${label} prototype`} className="min-w-0 overflow-hidden rounded-xl border border-subtle bg-surface">
    <div className="flex items-center justify-between gap-2 border-b border-subtle px-3 py-1.5 sm:px-4">
      <span className="text-xs font-semibold">{label}</span>
      <IconButton size="icon-sm" label={`${collapsed ? 'Expand' : 'Collapse'} ${panel}`} aria-expanded={!collapsed}
        onClick={() => setCollapsed(!collapsed)}>{collapsed ? <ChevronDown /> : <ChevronUp />}</IconButton>
    </div>
    <div hidden={collapsed} className="p-3 sm:p-4">{children}</div>
    {collapsed && <div className="p-3 sm:p-4">{compact}</div>}
  </section>;
}

const cutB = [0, 2, 1, 3];

export function PreviewExperience() {
  const [view, setView] = useState('draft');
  const [safe, setSafe] = useState(false);
  const [sound, setSound] = useState(true);
  const total = sum(initialDurations);
  const play = useTransport(total);
  const sourceOrder = view === 'cut' ? cutB : initialOrder;
  const picture = locateFrame(initialDurations, sourceOrder, play.time);
  const position = sourceOrder.indexOf(picture);
  const screening = useRef<HTMLDivElement>(null);
  const seekShot = (delta: number) => {
    play.stop();
    play.seek(offsetOf(sourceOrder[position + delta], initialDurations, sourceOrder));
  };
  const viewSwitch = <SegmentedControl label="Preview source" value={view} onValueChange={setView}
    options={[{ value: 'draft', label: 'Draft' }, { value: 'cut', label: 'Working Cut' }]} />;
  const safeControl = <Button size="sm" variant="quiet" aria-pressed={safe} onClick={() => setSafe(!safe)}><ScanLine /> Guides</Button>;
  const soundControl = <Button size="sm" variant="quiet" aria-pressed={sound} onClick={() => setSound(!sound)}>{sound ? 'Audio on' : 'Audio muted'}</Button>;
  const transport = <Transport {...play} total={sum(initialDurations)} extra={<div className="flex flex-wrap gap-1">
    <IconButton size="icon-sm" label="Previous shot" disabled={position === 0} onClick={() => seekShot(-1)}><SkipBack /></IconButton>
    <IconButton size="icon-sm" label="Next shot" disabled={position === sourceOrder.length - 1} onClick={() => seekShot(1)}><SkipForward /></IconButton>
    {soundControl}{safeControl}
    <IconButton size="icon-sm" label="Fullscreen preview" onClick={() => void screening.current?.requestFullscreen?.().catch(() => {})}><Maximize /></IconButton>
  </div>} />;
  const compact = <div className="grid gap-3 sm:grid-cols-[152px_minmax(0,1fr)] sm:items-center">
    <Frame index={picture} className="max-w-[152px] rounded" />
    <div className="space-y-1">
      <p className="text-xs font-medium">{sceneName}</p>
      <Transport {...play} total={sum(initialDurations)} label="Docked preview position" extra={soundControl} tight />
    </div>
  </div>;
  return <ReviewSurface label="Preview" compact={compact}>
    <CutAudio time={play.time} playing={play.playing} sound={sound} mix={view === 'cut'} />
    <div className="mx-auto max-w-[960px] space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-sm font-semibold">{sceneName}</h2>{viewSwitch}</div>
      <div ref={screening} className="group bg-black fullscreen:grid fullscreen:place-items-center">
        <Frame index={picture} safe={safe} className="max-h-[58vh] rounded-md group-[:fullscreen]:h-full group-[:fullscreen]:max-h-none group-[:fullscreen]:w-full" />
      </div>
      {transport}
      <p className="text-xs text-text-muted">{view === 'draft' ? 'Storyboard picture and selected dialogue' : 'Sample placements with dialogue and sound'}</p>
    </div>
  </ReviewSurface>;
}

export function TimelineExperience() {
  const [order, setOrder] = useState(initialOrder);
  const [durations, setDurations] = useState<number[]>(initialDurations);
  const [selected, setSelected] = useState(1);
  const [audioSelection, setAudioSelection] = useState<string>();
  const [edits, setEdits] = useState<Record<string, AudioEdit>>({});
  const audioClips = [
    ...lines.map((line) => ({ id: line.id, start: line.start, duration: line.length, title: line.name, description: line.text })),
    ...cues.map((cue) => ({ id: cue.id, start: cue.start, duration: cue.duration, title: cue.title, description: cue.title })),
  ].map((clip) => ({ ...clip, sourceDuration: clip.duration, ...(edits[clip.id] ?? { inPoint: 0 }) }));
  const selectedAudio = audioClips.find((clip) => clip.id === audioSelection);
  const total = sum(durations);
  const play = useTransport(total);
  const active = locateFrame(durations, order, play.time);
  const inspect = (index: number) => {
    setSelected(index);
    setAudioSelection(undefined);
    play.stop();
    play.seek(offsetOf(index, durations, order));
  };
  const move = (direction: number) => {
    const from = order.indexOf(selected);
    const to = from + direction;
    if (to < 0 || to >= order.length) return;
    const next = [...order];
    [next[from], next[to]] = [next[to], next[from]];
    setOrder(next);
    play.stop();
    play.seek(offsetOf(selected, durations, next));
  };
  const trim = (value: number) => setDurations((old) => old.map((duration, index) => index === selected ? value : duration));
  const reorder = <div className="flex gap-1">
    <Button size="sm" variant="secondary" disabled={order[0] === selected} onClick={() => move(-1)}><ArrowUp /> Earlier</Button>
    <Button size="sm" variant="secondary" disabled={order.at(-1) === selected} onClick={() => move(1)}><ArrowDown /> Later</Button>
  </div>;
  const transport = <Transport {...play} total={total} label="Timeline playhead" />;
  const [zoom, setZoom] = useState('fit');
  const [muted, setMuted] = useState({ Dialogue: false, Sound: false });
  const maxStart = selectedAudio ? Math.max(0, total - selectedAudio.duration) : 0;
  const placeAudio = (value: number) => {
    if (!selectedAudio || !Number.isFinite(value)) return;
    const start = Math.max(0, Math.min(maxStart, Math.round(value * 100) / 100));
    setEdits((old) => ({ ...old, [selectedAudio.id]: { ...selectedAudio, start } }));
    play.stop();
    play.seek(start);
  };

  const compact = <div className="grid items-center gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(175px,0.7fr)]">
    <div>
      <p className="mb-1 text-xs text-text-muted">Picture · Dialogue · Sound</p>
      <div className="flex h-3 w-full gap-0.5" aria-label="Picture placement lengths">
        {order.map((index) => <button key={index} type="button" aria-label={`Select ${panels[index].title}`}
          aria-pressed={audioSelection === undefined && index === selected} onClick={() => inspect(index)}
          className={cn('rounded-sm bg-hover', audioSelection === undefined && selected === index && 'bg-focus')} style={{ width: `${durations[index] / total * 100}%` }} />)}
      </div>
    </div>
    <Transport {...play} total={total} tight label="Docked timeline playhead" />
  </div>;

  return <ReviewSurface label="Timeline" compact={compact}>
    <CutAudio time={play.time} playing={play.playing} sound mix edits={edits}
      dialogueMuted={muted.Dialogue} soundMuted={muted.Sound} />
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Track edit · Timing</h2>
        <span className="text-xs text-text-muted">{sceneName}</span>
      </div>
      <div className="grid items-center gap-4 sm:grid-cols-[220px_minmax(0,1fr)]"><Frame index={active} className="rounded-md" />{transport}</div>
      <div className="flex justify-end">
        <SegmentedControl label="Timeline zoom" value={zoom} onValueChange={setZoom}
          options={[{ value: 'fit', label: 'Fit' }, { value: '2x', label: '2×' }]} />
      </div>
      <div className="overflow-x-auto rounded-md border border-subtle">
        <div className="grid min-w-[540px] grid-cols-[88px_minmax(0,1fr)] text-xs"
          style={zoom === '2x' ? { width: 'calc(200% - 88px)', minWidth: 992 } : undefined}>
          <div className="sticky left-0 z-10 border-b border-subtle bg-surface p-2 font-mono text-text-muted">{sec(play.time)}</div>
          <div className="relative border-b border-subtle">
            <input type="range" aria-label="Track ruler position" min={0} max={total} step={0.01} value={play.time}
              className="absolute inset-0 z-[3] m-0 size-full cursor-ew-resize opacity-0 peer"
              onChange={(event) => { play.stop(); play.seek(event.currentTarget.valueAsNumber); }} />
            <div aria-hidden="true" className="flex justify-between px-2 py-2 font-mono text-text-muted peer-focus-visible:ring-1 peer-focus-visible:ring-inset peer-focus-visible:ring-focus">
              {[0, .25, .5, .75, 1].map((step) => <span key={step}>{sec(step * total)}</span>)}
            </div>
            <Playhead time={play.time} total={total} />
          </div>
          <div className="sticky left-0 z-10 border-b border-subtle bg-surface p-2 font-medium">Picture</div>
          <div data-track-width className="relative flex h-14 border-b border-subtle">
            {order.map((index) => <div key={index} style={{ width: `${durations[index] / total * 100}%` }} className="relative min-w-0">
              <button type="button" aria-pressed={audioSelection === undefined && selected === index}
                onClick={() => inspect(index)}
                {...dragClip(total, (delta) => {
                  const center = offsetOf(index, durations, order) + durations[index] / 2 + delta;
                  const to = order.indexOf(locateFrame(durations, order, Math.max(0, center)));
                  const next = order.filter((item) => item !== index);
                  next.splice(to, 0, index);
                  setOrder(next);
                  inspect(index);
                  play.seek(offsetOf(index, durations, next));
                })}
                aria-label={`Select ${panels[index].title}`}
                className={cn('relative size-full cursor-grab touch-none overflow-hidden border-r border-black/40 text-left focus-visible:outline-focus',
                  audioSelection === undefined && selected === index && 'ring-1 ring-inset ring-focus')}>
                <img src={panels[index].image} alt="" draggable={false} className="size-full object-cover opacity-75" />
                <span className="absolute bottom-0 left-0 max-w-full truncate bg-black/80 px-1 text-white">{panels[index].title}</span>
              </button>
              <button type="button" aria-label={`Resize ${panels[index].title}`}
                onKeyDown={(event) => {
                  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
                  event.preventDefault();
                  setDurations((old) => old.map((length, i) => i === index ? clamp(roundTime(length + (event.key === 'ArrowLeft' ? -0.1 : 0.1)), 1, 30) : length));
                }}
                {...dragClip(total, (delta) => {
                  setDurations((old) => old.map((length, i) => i === index ? clamp(roundTime(length + delta), 1, 30) : length));
                  inspect(index);
                }, 'end')}
                className="absolute inset-y-0 right-0 w-2 cursor-ew-resize touch-none border-r border-white/60 hover:bg-focus focus-visible:bg-focus" />
            </div>)}
            <Playhead time={play.time} total={total} />
          </div>
          {([
            { name: 'Dialogue', clips: audioClips.slice(0, lines.length) },
            { name: 'Sound', clips: audioClips.slice(lines.length) },
          ] as const).map((lane) => <Lane key={lane.name} {...lane} total={total} time={play.time} selected={audioSelection}
            onSelect={(clip) => { setAudioSelection(clip.id); play.stop(); play.seek(clip.start); }}
            muted={muted[lane.name]} onMute={() => setMuted((old) => ({ ...old, [lane.name]: !old[lane.name] }))}
            onEdit={(clip, mode, delta) => {
              let { start, duration, inPoint } = clip;
              if (mode === 'move') start = clamp(start + delta, 0, Math.max(0, total - duration));
              if (mode === 'start') {
                const shift = clamp(delta, -Math.min(start, inPoint), duration - 0.1);
                start += shift;
                inPoint += shift;
                duration -= shift;
              }
              if (mode === 'end') duration = clamp(duration + delta, 0.1, Math.max(0.1, Math.min(clip.sourceDuration - inPoint, total - start)));
              setEdits((old) => ({ ...old, [clip.id]: { start: roundTime(start), duration: roundTime(duration), inPoint: roundTime(inPoint) } }));
              setAudioSelection(clip.id);
              play.stop();
              play.seek(start);
            }} />)}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {selectedAudio ? <><label className="flex flex-wrap items-center gap-2 text-xs text-text-muted">
          <span title={selectedAudio.description}>{selectedAudio.title} starts</span>
          <Input aria-label="Audio start seconds" type="number" min={0} max={maxStart} step={0.01}
            value={selectedAudio.start} className="w-20" onChange={(event) => placeAudio(event.currentTarget.valueAsNumber)} />
          s
        </label><div className="flex flex-wrap gap-1">
          <Button size="sm" variant="secondary" aria-label="Move audio earlier by 0.1 seconds" disabled={selectedAudio.start <= 0} onClick={() => placeAudio(selectedAudio.start - 0.1)}>−0.1 s</Button>
          <Button size="sm" variant="secondary" aria-label="Move audio later by 0.1 seconds" disabled={selectedAudio.start >= maxStart} onClick={() => placeAudio(selectedAudio.start + 0.1)}>+0.1 s</Button>
          <Button size="sm" variant="secondary" disabled={play.time > maxStart}
            title={play.time > maxStart ? 'The clip would extend past the cut' : undefined}
            onClick={() => placeAudio(play.time)}>Place at playhead</Button>
        </div></> : <>{reorder}<LengthInput value={durations[selected]} update={trim} /></>}
        <a className={buttonVariants({ size: 'sm', variant: 'quiet' })}
          href={selectedAudio ? `?lab=experience&surface=${lines.some((line) => line.id === selectedAudio.id) ? 'voice' : 'sound'}` : panels[selected].image}
          target="_blank" rel="noreferrer">
          {selectedAudio ? (lines.some((line) => line.id === selectedAudio.id) ? 'Open Voice node' : 'Open Sound node') : 'Open storyboard frame'}
        </a>
      </div>
    </div>
  </ReviewSurface>;
}

type AudioPlacement = AudioEdit & { id: string; title: string; description: string; sourceDuration: number };
type EditMode = 'move' | 'start' | 'end';
const roundTime = (time: number) => Math.round(time * 100) / 100;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

const clipGestures = new WeakMap<HTMLButtonElement, { start: number; width: number; dragged: boolean }>();

function dragClip(total: number, commit: (seconds: number) => void, mode: EditMode = 'move') {
  return {
    onPointerDown(event: PointerEvent<HTMLButtonElement>) {
      if (event.button !== 0) return;
      clipGestures.set(event.currentTarget, {
        start: event.clientX,
        width: event.currentTarget.closest('[data-track-width]')?.getBoundingClientRect().width ?? 0,
        dragged: false,
      });
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove(event: PointerEvent<HTMLButtonElement>) {
      const gesture = clipGestures.get(event.currentTarget);
      if (!event.currentTarget.hasPointerCapture(event.pointerId) || !gesture?.width) return;
      const delta = event.clientX - gesture.start;
      gesture.dragged ||= Math.abs(delta) >= 4;
      const clip = event.currentTarget.parentElement;
      if (!gesture.dragged || !clip) return;
      if (mode === 'move') clip.style.translate = `${delta}px`;
      else {
        const sign = mode === 'start' ? -1 : 1;
        const scale = Math.max(0.05, (clip.offsetWidth + sign * delta) / Math.max(1, clip.offsetWidth));
        clip.style.transformOrigin = mode === 'start' ? 'right' : 'left';
        clip.style.transform = `scaleX(${scale})`;
      }
    },
    onPointerUp(event: PointerEvent<HTMLButtonElement>) {
      if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
      const gesture = clipGestures.get(event.currentTarget);
      if (gesture?.dragged && gesture.width) commit((event.clientX - gesture.start) / gesture.width * total);
    },
    onLostPointerCapture(event: PointerEvent<HTMLButtonElement>) {
      const clip = event.currentTarget.parentElement;
      if (clip) {
        clip.style.translate = '';
        clip.style.transform = '';
        clip.style.transformOrigin = '';
      }
    },
    onClickCapture(event: React.MouseEvent<HTMLButtonElement>) {
      if (clipGestures.get(event.currentTarget)?.dragged) event.stopPropagation();
      clipGestures.delete(event.currentTarget);
    },
  };
}

function Lane({ name, clips, total, time, selected, onSelect, muted, onMute, onEdit }: {
  name: string; clips: AudioPlacement[];
  total: number; time: number; selected?: string; onSelect: (clip: AudioPlacement) => void;
  muted: boolean; onMute: () => void; onEdit: (clip: AudioPlacement, mode: EditMode, delta: number) => void;
}) {
  const rowEnds: number[] = [];
  const placements = clips.filter((clip) => clip.start < total).sort((a, b) => a.start - b.start).map((clip) => {
    const openRow = rowEnds.findIndex((end) => end <= clip.start);
    const row = openRow < 0 ? rowEnds.length : openRow;
    rowEnds[row] = clip.start + clip.duration;
    return { clip, row };
  });
  return <>
    <div className="sticky left-0 z-10 flex items-center justify-between gap-1 border-b border-subtle bg-surface px-2 font-medium">
      {name}
      <IconButton size="icon-sm" label={`Mute ${name.toLowerCase()}`} aria-pressed={muted} onClick={onMute}>
        {muted ? <VolumeX /> : <Volume2 />}
      </IconButton>
    </div>
    <div data-track-width className="relative overflow-hidden border-b border-subtle bg-card" style={{ height: Math.max(1, rowEnds.length) * 36 }}>
      {placements.map(({ clip, row }) => <div key={clip.id}
        className={cn('absolute h-7 overflow-hidden rounded border bg-surface', selected === clip.id ? 'z-[1] border-focus' : 'border-subtle', muted && 'opacity-60')}
        style={{ top: row * 36 + 4, left: `${clip.start / total * 100}%`, width: `${Math.min(total - clip.start, clip.duration) / total * 100}%` }}>
        <button type="button" title={clip.description} aria-label={clip.title === clip.description ? clip.title : `${clip.title}: ${clip.description}`}
          aria-pressed={selected === clip.id} onClick={() => onSelect(clip)}
          {...dragClip(total, (delta) => onEdit(clip, 'move', delta))}
          className="size-full cursor-grab touch-none truncate px-2 text-left text-[11px] focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-focus">{clip.title}</button>
        {(['start', 'end'] as const).map((edge) => <button key={edge} type="button" aria-label={`Trim ${clip.description} ${edge}`}
          {...dragClip(total, (delta) => onEdit(clip, edge, delta), edge)}
          onKeyDown={(event) => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
            event.preventDefault();
            onEdit(clip, edge, event.key === 'ArrowLeft' ? -0.1 : 0.1);
          }}
          className={cn('absolute inset-y-0 w-2 cursor-ew-resize touch-none hover:bg-focus focus-visible:bg-focus', edge === 'start' ? 'left-0 border-r' : 'right-0 border-l', 'border-subtle')} />)}
      </div>)}
      <Playhead time={time} total={total} />
    </div>
  </>;
}

function Playhead({ time, total }: { time: number; total: number }) {
  return <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 z-[2] w-px bg-focus"
    style={{ left: `min(${time / total * 100}%, calc(100% - 1px))` }} />;
}
