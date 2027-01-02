import { createPortal } from 'react-dom';
import { useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react';
import { CatmullRomCurve3, Euler, PerspectiveCamera, Spherical, Vector3 } from 'three';
import { Circle, Diamond, Square, Trash2, Undo2 } from 'lucide-react';
import { createRehearsalTrajectory } from '../../../utils/three/cameraSpline';
import { verticalFov, verticalFovToFocalLengthMm, type CameraPath, type CameraPathKey } from '../../../../../server/src/domain/previs/camera';
import { samplePrevisObject } from '../../../../../server/src/domain/previs/motion';
import { PrevisViewport3D, type PrevisViewport3DProps } from '../graph/PrevisViewport3D';

import { follow, type Gaze } from '../../writing/room/camera/phoneCamera';
import { simplifyCameraPath } from './simplifyCameraPath';
type Key = CameraPathKey;
const interruptedTakes = new Map<string, CameraPath>();
export const interruptedTake = (takeId: string) => interruptedTakes.get(takeId);
export const forgetTake = (takeId: string) => { interruptedTakes.delete(takeId); };
/** What a screen with buttons of its own can ask of the recorder. */
export interface CameraRecorder {
  record: () => void; stop: () => void; discard: () => void;
  /** Goes on walking like this until told otherwise: across and forward, at most 1. */
  walk: (across: number, forward: number) => void;
  /** Looks this far away from where the recording started, however it was turned before. */
  gaze: (turned: Gaze) => void;
  /** Makes the camera's place at this moment a point of its path. */
  addPoint: () => void;
  /** Gives it the keys. */
  focus: () => void;
  /** Makes a way drawn on the floor the camera's path, at the height it has now. */
  draw: (points: Vector3[]) => void;
}
/** What a drag from above does: draws a path, or moves the point at this moment or where it looks from there. */
export interface PathTool { mode: 'draw' | 'position' | 'target'; /** Whom a drawn path looks at. */ track: string }
type Props = {
  recorder?: Ref<CameraRecorder>;
  /** The screen around it has buttons, points and a timeline of its own, so only the picture is drawn. */
  bare?: {
    tool: PathTool;
    onTool: (tool: PathTool) => void;
    /** When set, draws no PrevisViewport3D and tells `onPreview` the live preview path instead. */
    surface?: {
      onPreview: (path: CameraPath | undefined) => void;
      /** Flown there with the keys. Without a recording this moves the camera, it does not make a path. */
      onFlown: (key: Key) => void;
    };
  };
  unavailable: boolean;
  clean: boolean;
  reveal: () => void;
  fps: number;
  takeId: string;
  onStage: () => void;
  selected: boolean;

  inspector: HTMLElement | null;
  tracks: React.ReactNode;
  map?: React.ReactNode;

  lighting?: boolean;
  view: PrevisViewport3DProps;
  sec: number;
  onSeek: (sec: number) => void;
  onPath: (path?: CameraPath) => void;
  onRecording: (active: boolean) => void;
  recording: boolean;
  onUndo?: () => void;
};

const button = 'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-subtle px-2 py-1.5 text-xs hover:bg-card disabled:opacity-40';
const clamp = (v: number) => Math.min(1, Math.max(0, v));

function trajectoryFor(view: PrevisViewport3DProps) {
  const [w,h] = (view.aspectRatio ?? '16:9').split(':').map(Number);
  const duration = view.durationSec ?? 4;
  return createRehearsalTrajectory(view.moveType ?? 'static', duration, view.lensLabel,
    view.cameraOffset, view.targetOffset, view.shotType, view.blocking, w / h, view.optics, view.path);
}

function sample(view: PrevisViewport3DProps, at: number): Key {
  const trajectory = trajectoryFor(view);
  const duration = view.durationSec ?? 4;
  const camera = new PerspectiveCamera();
  const distance = trajectory.evaluate(at * duration, camera);
  const target = camera.getWorldDirection(new Vector3()).multiplyScalar(distance).add(camera.position);
  return { at, position: camera.position.toArray(), target: target.toArray(), fov: camera.fov,
    roll: -new Euler().setFromQuaternion(camera.quaternion, "YXZ").z * 180 / Math.PI, near: trajectory.near };
}

const FLY_KEYS = ['w','s','a','d','e','q','Shift','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'];
/** Letters count in either case, named keys as they are. */
const keyName = (key: string) => key.length === 1 ? key.toLowerCase() : key;

function move(key: Key, keys: Set<string>, dx = 0, dy = 0): Key {
  const position = new Vector3(...key.position);
  const aim = new Vector3(...key.target).sub(position);
  const spherical = new Spherical().setFromVector3(aim);
  spherical.theta -= dx * 0.004;
  spherical.phi += dy * 0.004;
  spherical.makeSafe();
  aim.setFromSpherical(spherical);
  const step = keys.has('Shift') ? 0.15 : 0.045;
  const axis = (a: string, b: string) => Number(keys.has(a)) - Number(keys.has(b));
  const forward = aim.clone().normalize();
  position.addScaledVector(forward, step * (axis('w','s') + axis('ArrowUp','ArrowDown')));
  position.addScaledVector(forward.cross(new Vector3(0,1,0)).normalize(), step * (axis('d','a') + axis('ArrowRight','ArrowLeft')));
  position.y += step * axis('e','q');
  return { ...key, position: position.toArray(), target: aim.add(position).toArray() };
}

const aimOf = (key: Key) => new Spherical().setFromVector3(new Vector3(...key.target).sub(new Vector3(...key.position)));

/** One step of a camera carried in the hand: it walks over the floor whichever way it looks. */
function carry(key: Key, [across, forward]: readonly [number, number], aim?: { from: Spherical; turned: Gaze }): Key {
  const position = new Vector3(...key.position);
  const look = new Vector3(...key.target).sub(position);
  if (aim) {
    const to = new Spherical(look.length(), aim.from.phi - aim.turned.pitch, aim.from.theta + aim.turned.yaw);
    // Straight up or down there is no side to be on.
    to.phi = Math.min(Math.PI - 0.05, Math.max(0.05, to.phi));
    look.setFromSpherical(to);
  }
  const ahead = new Vector3(look.x, 0, look.z).normalize();
  position.addScaledVector(ahead, forward * 0.045);
  position.addScaledVector(ahead.cross(new Vector3(0, 1, 0)), across * 0.045);
  return { ...key, position: position.toArray(), target: look.add(position).toArray() };
}

export function VirtualCamera({ recorder, bare, clean, reveal, fps, takeId, onStage, selected, unavailable, inspector, tracks, map, lighting, view, sec, onSeek, onPath, recording, onRecording, onUndo }: Props) {
  const duration = view.durationSec ?? 4;
  const at = clamp(sec / duration);
  const path = view.path;
  const stage = view.viewMode === 'god_view';
  const [zoom,setZoom] = useState(1);
  const [collision,setCollision] = useState('');
  const [ghost,setGhost] = useState<number>();
  const [tolerance,setTolerance] = useState(2);
  const [hints,setHints] = useState(()=>sessionStorage.getItem('previs-hide-tips')!=='yes');
  const [recovered,setRecovered] = useState(()=>interruptedTakes.get(takeId));
  const simpler = useMemo(()=>path && simplifyCameraPath(path,tolerance),[path,tolerance]);
  const snap = (fraction:number) => fraction>=1 ? 1 : clamp(Math.round(clamp(fraction)*duration*fps)/(duration*fps));
  const ruler = useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const el = ruler.current;
    if (!el || zoom===1) return;
    const x = at * el.scrollWidth;
    if (x<el.scrollLeft || x>el.scrollLeft+el.clientWidth) el.scrollLeft=x-el.clientWidth/2;
  },[at,zoom]);

  const [ownMode, setOwnMode] = useState<'translate' | 'rotate' | 'scale' | PathTool['mode']>('translate');
  const [ownTrack, setTrack] = useState('');
  const mode = bare?.tool.mode ?? ownMode, track = bare?.tool.track ?? ownTrack;
  const setMode = (next: typeof ownMode) => {
    if (!bare) setOwnMode(next);
    else if (next === 'draw' || next === 'position' || next === 'target') bare.onTool({ ...bare.tool, mode: next });
  };
  const subject = view.blocking?.objects.find(o => o.name === track);
  const drawing = mode === 'draw' && stage && !view.isPlaying;
  const disabled = Boolean(clean || unavailable || lighting || view.isPlaying || stage);
  const screen = useRef<HTMLDivElement>(null);
  const pressed = useRef(new Set<string>());
  const suppressClick = useRef(false);
  const retimeStart = useRef<number | undefined>(undefined);
  const drag = useRef<[number,number] | undefined>(undefined);
  const live = useRef<Key | undefined>(undefined);
  const hand = useRef<{ walk: [number, number]; from?: Spherical; to?: Gaze; at: Gaze }>({ walk: [0, 0], at: { yaw: 0, pitch: 0 } });
  const take = useRef<Key[]>([]);
  // Put on the page anew in the middle of a recording, there is nothing left to go on with. What there was is kept apart.
  const mounted = useRef({ recording, onRecording });
  useEffect(() => {
    if (mounted.current.recording && !take.current.length) mounted.current.onRecording(false);
  }, []);
  useEffect(()=>{
    if (!recording) return;
    const preserve = () => {
      if (take.current.length) interruptedTakes.set(takeId,{keys:[...take.current],easing:'linear'});
    };
    return preserve;
  },[recording,takeId]);
  const [preview, setPreview] = useState<Key>();

  const current = path?.keys.find(k => Math.abs(k.at - at) * duration < 0.001);
  const handle = stage && (mode === 'position' || mode === 'target') ? mode : undefined;
  const pose = () => live.current ?? current ?? sample(view, at);
  const show = (key?: Key) => { live.current = key; setPreview(key); };
  const write = (key: Key, replace = current) => {
    const keys = path?.keys ?? trajectoryFor(view).keyframes.map(({timeSec, ...frame}) =>
      ({ ...frame, at: clamp(timeSec / duration) })).filter((k,i,all) => !i || k.at > all[i-1].at);
    const next = keys.filter(k => k !== replace && Math.abs(k.at - key.at) * duration >= 0.001);
    onPath({ easing: path?.easing ?? 'linear', keys: [...next, key].sort((a,b) => a.at - b.at) });
    show();
  };
  const release = () => {
    pressed.current.clear();
    drag.current = undefined;
    if (!live.current || recording) return;
    if (!bare?.surface) return write(live.current);
    bare.surface.onFlown(live.current);
    show();
  };
  const finish = () => {
    const last = pose();
    const keys = [...take.current.filter(k => k.at < last.at), last];
    take.current=[];
    interruptedTakes.delete(takeId);
    onPath({ easing: 'linear', keys });
    onRecording(false);
    show();
    pressed.current.clear();
  };
  const record = () => {
    const start = { ...pose(), at: 0 };
    take.current = [start];
    hand.current = { walk: [0, 0], at: { yaw: 0, pitch: 0 }, from: aimOf(start) };
    show(start);
    onSeek(0);
    onRecording(true);
    screen.current?.focus();
  };
  const discard = () => {
    show(); interruptedTakes.delete(takeId); pressed.current.clear(); take.current = []; onRecording(false); onSeek(0);
  };
  useImperativeHandle(recorder, () => ({
    record, stop: finish, discard, addPoint: () => write(pose()), draw: drawPath, focus: () => screen.current?.focus({ preventScroll: true }),
    walk: (across, forward) => { hand.current.walk = [across, forward]; },
    gaze: (turned) => {
      // Until now it may have been turned with a finger, so it goes on from there.
      if (!hand.current.to) hand.current.from = aimOf(pose());
      hand.current.to = turned;
    },
  }));
  // Input is sampled in fixed simulation steps. The stored take is evaluated only by shot time.
  const tick = useRef(() => {});
  tick.current = () => {
    if (disabled || (recording && !take.current.length) || (!recording && pressed.current.size === Number(pressed.current.has('Shift')))) return;
    let next = move(pose(), pressed.current);
    const { walk, from, to } = hand.current;
    if (recording && from && to) hand.current.at = follow(hand.current.at, to, 0.4);
    if (recording && (to || walk[0] || walk[1])) next = carry(next, walk, from && to && { from, turned: hand.current.at });
    if (recording) {
      next.at = clamp(next.at + 1 / (30 * duration));
      if (next.at > 1 - 1e-8) next.at = 1;
      const previous = take.current[take.current.length - 1];
      if ((next.at - previous.at) * duration >= 0.099) take.current.push(next);
      onSeek(next.at * duration);
    }
    show(next);
    if (recording && next.at === 1) finish();
  };
  useEffect(() => {
    const timer = window.setInterval(() => tick.current(), 1000 / 30);
    return () => window.clearInterval(timer);
  }, []);
  const drawPath = (points: Vector3[]) => {
    const base = pose();
    const curve = new CatmullRomCurve3(points);
    const positions = curve.getSpacedPoints(Math.min(32, points.length - 1));
    const keys = positions.map((position, i) => {
      const at = i / (positions.length - 1);
      position.y = base.position[1];
      const target = subject ? samplePrevisObject(subject, at).position.toArray() : base.target;
      return { ...base, at, position: position.toArray(), target };
    });
    onPath({ keys, easing: 'linear' });
    setMode('position');
    onSeek(0);
  };
  const active = preview ?? current;
  const previewPath: CameraPath | undefined = preview ? { easing: 'linear', keys: [preview] } : path;
  const surfacePreview = bare?.surface?.onPreview;
  const livePreviewPath = useMemo<CameraPath | undefined>(
    () => (preview ? { easing: 'linear', keys: [preview] } : undefined),
    [preview],
  );
  useEffect(() => {
    if (!surfacePreview) return;
    surfacePreview(livePreviewPath);
  }, [surfacePreview, livePreviewPath]);
  useEffect(() => {
    if (!surfacePreview) return;
    return () => surfacePreview(undefined);
  }, [surfacePreview]);
  return <>
    {!bare && !clean && !unavailable && !lighting && !view.isPlaying && <div className="flex shrink-0 flex-wrap items-center gap-1.5 px-3 pt-2 text-xs">
      {stage && map ? null : stage ? <>
        {selected && ([['translate','Move'],['rotate','Rotate'],['scale','Scale']] as const).map(([id,label]) =>
          <button key={id} type="button" aria-pressed={mode === id} disabled={view.isPlaying}
            className={button + ' aria-pressed:border-focus aria-pressed:text-warning'}
            onClick={() => setMode(id)}>{label}</button>)}
        <button className={button} aria-pressed={drawing} onClick={()=>setMode(drawing?'translate':'draw')}>{drawing?'Cancel drawing':'Draw path'}</button>
        {path && !drawing && (['position','target'] as const).map(field =>
          <button key={field} className={button + ' aria-pressed:border-focus aria-pressed:text-warning'}
            aria-pressed={mode === field} disabled={view.isPlaying}
            onClick={() => {
              setMode(field);
              if (!current) onSeek(path.keys[0].at * duration);
            }}>{field === 'position' ? 'Camera point' : 'Aim point'}</button>)}
        {mode === 'draw' && <select aria-label="Track subject" className="max-w-36 rounded bg-card p-1"
          value={track} onChange={e => setTrack(e.target.value)}>
          <option value="">Hold aim</option>
          {view.blocking?.objects.map(o => <option key={o.name} value={o.name}>Track {o.name}</option>)}
        </select>}
      </> : <>
      {!recording && <button className={button} onClick={()=>{setMode('draw');onStage();}}>Draw path</button>}
      {!recording && recovered && <>
        <button className={button} onClick={()=>{onPath(recovered);setRecovered(undefined);interruptedTakes.delete(takeId);}}>Recover take</button>
        <button onClick={()=>{setRecovered(undefined);interruptedTakes.delete(takeId);}}>Dismiss</button>
      </>}
      <button title="Starts at zero from the current pose. Undo restores the previous path." className={button + (recording ? ' bg-danger text-surface' : '')} disabled={disabled}
        onClick={() => {
          if (recording) finish();
          else record();
        }}>
        {recording ? <Square className="size-3 fill-current" /> : <Circle className="size-3 fill-danger text-danger" />}
        {recording ? 'Stop recording' : 'Record move'}
      </button>
      {recording && <span className="text-warning">{Math.max(0,duration-sec).toFixed(2)}s left · Stop holds the last pose</span>}
      {recording ? <button className={button} onClick={discard}>Discard recording</button> : <>
      {!current && <button className={button} disabled={disabled} onClick={() => write(pose())}>
        <Diamond className="size-3 text-warning" />Add key
      </button>}
      </>}</>}
      {!recording && onUndo && <button className={button} disabled={!onUndo || recording || view.isPlaying} onClick={onUndo} aria-label="Undo camera edit" title="Undo last camera path change"><Undo2 className="size-3.5" /></button>}
      {!recording && !stage && path && <>
        <select className="rounded border border-subtle bg-surface p-1" aria-label="Camera interpolation" disabled={recording}
          value={path.easing} onChange={e => onPath({ ...path, easing: e.target.value as CameraPath['easing'] })}>
          <option value="linear">Linear</option><option value="smooth">Ease in/out</option>
        </select>
        <button disabled={recording} className={button} onClick={() => { setMode('translate'); onPath(undefined); }}>Restore {view.moveType?.replaceAll("_"," ")}</button>
      </>}
    </div>}
    <div data-camera-surface className="relative min-h-0 flex-1 p-2">
      {map ?? (bare?.surface ? null : <PrevisViewport3D {...view} path={previewPath} fill aspectRatio={stage ? '16:9' : view.aspectRatio}
        pathHandle={handle ? current?.[handle] : undefined}
        onMoveHandle={point => { if (current && handle) write({ ...current, [handle]: point }); }}
        transformMode={mode === 'rotate' || mode === 'scale' ? mode : 'translate'} onDrawPath={drawing ? drawPath : undefined}
        onBlockingChange={drawing || handle ? undefined : view.onBlockingChange} />)}
      {!disabled && <div ref={screen} tabIndex={0} role="group" aria-label="Virtual camera"
        className="absolute inset-2 touch-none cursor-crosshair rounded-lg focus:outline focus:outline-focus"
        onKeyDown={e => {
          const key = keyName(e.key);
          if (e.metaKey || e.ctrlKey || !FLY_KEYS.includes(key)) return;
          e.preventDefault(); e.stopPropagation();
          if (!pressed.current.has(key) && key !== 'Shift') show(move(pose(), new Set([key])));
          pressed.current.add(key);
        }}
        onKeyUp={e => {
          pressed.current.delete(keyName(e.key));
          if (!pressed.current.size && !drag.current) release();
        }}
        onBlur={release}
        onPointerDown={e => {
          e.currentTarget.focus();
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = [e.clientX,e.clientY];
        }}
        onPointerMove={e => {
          if (!drag.current) return;
          const [x,y] = drag.current;
          drag.current = [e.clientX,e.clientY];
          const { from, to } = hand.current;
          // A phone that is turned says where to look, so a finger moves what it counts from.
          if (recording && from && to) {
            from.theta -= (e.clientX - x) * 0.004;
            from.phi = Math.min(Math.PI - 0.05, Math.max(0.05, from.phi + (e.clientY - y) * 0.004));
            return;
          }
          show(move(pose(), new Set(), e.clientX-x, e.clientY-y));
        }}
        onWheel={e => {
          // Only while recording: otherwise the wheel scrolls the page, as everywhere.
          if (recording && e.deltaY) show(move(pose(), new Set([e.deltaY < 0 ? 'w' : 's'])));
        }}
        onPointerUp={release} onPointerCancel={release} />}
      {stage && !unavailable && !bare?.surface && <div className="pointer-events-none absolute bottom-4 right-4 h-[32%] w-[28%] max-w-56">
        <PrevisViewport3D {...view} fill names={undefined} onUnavailable={undefined} viewMode="viewfinder" onBlockingChange={undefined} onProgress={undefined}
          onEnded={undefined} showOverlay={false} />
      </div>}
    </div>
    {!bare && !clean && <div className="shrink-0 space-y-2 px-4 pb-2 text-xs">
      {!unavailable && !lighting && !view.isPlaying && !recording && <div className="flex flex-wrap items-center justify-between gap-1 text-text-secondary">
        <span>{hints && (map ? 'Drag a stand-in on the map' : handle ? 'Select a diamond and drag the 3D handles to adjust the key' : drawing ? 'Draw on the floor · Tracking is sampled once per stroke' : stage ? 'Orbit the set · Select a stand-in and drag its handles' : 'Drag or fly to set a key · WASD or arrows move · Q/E height · Shift fast')}</span>
        <button className="ml-auto" aria-expanded={hints} onClick={()=>{sessionStorage.setItem("previs-hide-tips",hints?"yes":"no");setHints(!hints);}}>{hints?'Hide tips':'Shortcuts'}</button>
      </div>}
      {inspector && active && current && !disabled && !recording && createPortal(<section className="space-y-2 border-b border-subtle pb-3">
        <div className="flex items-center justify-between"><strong>Camera key · absolute (m)</strong>      <button className={button} disabled={!current || disabled || recording} aria-label="Delete key" onClick={() => {
        const keys = path!.keys.filter(k => k !== current);
        onPath(keys.length ? { ...path!, keys } : undefined);
      }}><Trash2 className="size-3.5" /></button>
</div>
        <div className="grid grid-cols-3 gap-2">
        {(['position','target'] as const).flatMap(field => active[field].map((value, i) =>
          <label key={field+i} className="order-last min-w-0 text-text-secondary">{field === 'position' ? 'Camera' : 'Aim'} {'XYZ'[i]}
            <input type="number" step="0.05" className="w-full rounded bg-card p-1" value={Number(value.toFixed(3))}
              onChange={e => {
                if (!Number.isFinite(e.target.valueAsNumber)) return;
                const coords = [...active[field]];
                coords[i] = e.target.valueAsNumber;
                write({ ...active, [field]: coords });
              }} />
          </label>))}
        <label>Time (s)<input className="w-full rounded bg-card p-1" type="number" min={0} max={duration} step="0.01"
          value={Number((active.at * duration).toFixed(3))} onChange={e => {
            if (!Number.isFinite(e.target.valueAsNumber)) return;
            const next = clamp(e.target.valueAsNumber / duration);
            if (path?.keys.some(k => k !== current && Math.abs(k.at-next)*duration < 0.001)) {setCollision('A key already occupies that time. Choose another frame.');return;}
            setCollision('');
            write({ ...active, at: next }); onSeek(next * duration);
          }} /></label>
        <label>Roll (°)<input className="w-full rounded bg-card p-1" type="number" min={-360} max={360}
          value={Number((active.roll ?? 0).toFixed(2))} onChange={e => {
            if (Math.abs(e.target.valueAsNumber) <= 360) write({ ...active, roll: e.target.valueAsNumber });
          }} /></label>
        {view.optics && <label>Lens (mm)<input className="w-full rounded bg-card p-1" type="number" min={1} max={1000}
          value={verticalFovToFocalLengthMm(active.fov, view.optics.gate.heightMm, view.optics.projection)}
          onChange={e => {
            if (e.target.valueAsNumber >= 1 && e.target.valueAsNumber <= 1000)
              write({ ...active, fov: verticalFov(e.target.valueAsNumber, view.optics!) });
          }} /></label>}
      </div></section>, inspector)}
      {!disabled && !recording && path && simpler && path.keys.length>2 && <div className="flex items-center gap-2">
        <label>Zoom <select className="bg-card" aria-label="Timeline zoom" value={zoom} onChange={e=>setZoom(Number(e.target.value))}>
          {[1,2,4,8,16].map(n=><option key={n} value={n}>{n}×</option>)}</select></label>
        <details className="relative ml-auto"><summary className="cursor-pointer">Simplify path</summary>
          <div className="absolute bottom-6 right-0 z-20 grid w-56 gap-3 rounded border border-subtle bg-surface p-3">
            <label>Sample tolerance · {tolerance} cm / {tolerance/10}°
              <input type="range" min={1} max={20} value={tolerance} className="w-full" onChange={e=>setTolerance(e.target.valueAsNumber)}/></label>
            <button className={button} disabled={simpler.keys.length===path.keys.length} onClick={e=>{onPath(simpler);e.currentTarget.closest('details')?.removeAttribute('open');}}>Simplify {path.keys.length} → {simpler.keys.length} keys</button>
          </div>
        </details>
      </div>}
      {collision && <p role="alert" className="text-warning">{collision}</p>}
      <div ref={ruler} className="overflow-x-auto">
      <div className="px-2" style={{width:(path && !lighting ? zoom:1)*100+'%'}}>
      {!recording && tracks}
      <div className="relative h-8">
        {ghost!==undefined && <span className="pointer-events-none absolute top-0 z-20 rounded bg-text-primary px-1 text-surface" style={{left:`clamp(0px, ${ghost*100}%, 100% - 55px)`}}>{(ghost*duration).toFixed(2)}s</span>}
        <input type="range" aria-label="Camera playhead" min={0} max={duration} step="0.001" value={at*duration}
          disabled={recording} onChange={e => onSeek(e.target.valueAsNumber)} className="absolute bottom-0 w-full accent-focus" />
        {!lighting && !recording && path?.keys.map(key => <button key={key.at} type="button" disabled={recording}
          aria-label={`Camera key at ${(key.at * duration).toFixed(3)} seconds`} aria-pressed={key === current}
          className="absolute top-0 -translate-x-1/2 text-text-muted hover:text-text-primary aria-pressed:z-10 aria-pressed:text-warning"
          style={{ left: `${key.at * 100}%` }}
          onPointerDown={e => {
            e.currentTarget.setPointerCapture(e.pointerId);
            setCollision(''); suppressClick.current = false;
            retimeStart.current = e.clientX;
          }}
          onPointerMove={e => {
            if (retimeStart.current === undefined || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
            const box = e.currentTarget.parentElement!.getBoundingClientRect();
            if (Math.abs(e.clientX-retimeStart.current) >= 3) setGhost(snap((e.clientX-box.left)/box.width));
          }}
          onPointerCancel={()=>{setGhost(undefined);retimeStart.current=undefined;}}
          onPointerUp={e => {
            setGhost(undefined);
            const start = retimeStart.current;
            retimeStart.current = undefined;
            if (start === undefined || Math.abs(e.clientX-start) < 3) return;
            const box = e.currentTarget.parentElement!.getBoundingClientRect();
            const next = snap((e.clientX-box.left)/box.width);
            if (path.keys.some(k => k !== key && Math.abs(k.at-next)*duration < 0.001)) {setCollision('A key already occupies that time. Choose another frame.');return;}
            suppressClick.current = true;
            write({ ...key, at: next }, key);
            onSeek(next * duration);
          }}
          onClick={e => { if (!suppressClick.current || e.detail === 0) { reveal(); onSeek(key.at * duration); } }}>
          <Diamond className="size-3 fill-current" />
        </button>)}
      </div></div></div>
    </div>}
  </>;
}
