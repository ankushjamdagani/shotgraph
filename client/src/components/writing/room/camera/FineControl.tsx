import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { CAMERA_LABELS, type CameraBody } from '../../../../../../server/src/domain/cameraPackage';
import { cameraReportText } from '../../../../../../server/src/domain/cameraReport';
import { verticalFov, verticalFovToFocalLengthMm, type CameraPathKey } from '../../../../../../server/src/domain/previs/camera';
import type { FilmProject } from '../../../../types';
import { ActionMarksEditor } from '../../../canvas/hud/ActionMarksEditor';
import { SetAndPeople } from '../../../canvas/hud/previs/SetAndPeople';
import type { useCameraDraft } from '../../../canvas/hud/previs/useCameraDraft';
import { simplifyCameraPath } from '../../../canvas/hud/simplifyCameraPath';
import type { PathTool } from '../../../canvas/hud/VirtualCamera';
import { Button, IconButton } from '../../../ui/button';
import { Switch } from '../../../ui/switch';
import type { CameraPose } from './CameraMap';
import { aimed, angles, shiftsTo, type Point } from './exact';

const field = 'mt-1 h-8 w-full min-w-0 rounded-md bg-card px-2 text-xs text-text-primary disabled:opacity-50';
const BLUR: ReadonlyArray<readonly [string, string]> = [['f/1.4', 'Very much'], ['f/1.8', 'Much'], ['f/2', 'Much'], ['f/2.8', 'Some'], ['f/4.0', 'A little'], ['f/5.6', 'A little'], ['f/8.0', 'Hardly any'], ['f/11', 'None']];
const round = (value: number, digits = 2) => Number(value.toFixed(digits));

function Exact({ name, value, min, max, step = 0.1, disabled, onChange }: { name: string; value: number; min: number; max: number; step?: number; disabled?: boolean; onChange: (value: number) => void }) {
  return <label className="text-xs text-text-secondary">{name}
    <input type="number" min={min} max={max} step={step} value={value} disabled={disabled} className={`${field} tabular-nums`}
      onChange={(event) => { const number = event.target.valueAsNumber; if (Number.isFinite(number) && number >= min && number <= max && number !== value) onChange(number); }} /></label>;
}

/** Exact numbers for whoever wants them, in one panel. Everything here also shows in the picture. */
export function FineControl({ project, camera, pose, poseWith, selected, onSelect, names, onNames, thirds, onThirds, onDone, busy, tool, onTool, onAddPoint, onBack }: {
  project: FilmProject; camera: ReturnType<typeof useCameraDraft>; selected: number; onSelect: (index: number) => void;
  /** Where the camera is at this moment. */
  pose: CameraPose; /** Where it would be at this moment with these shifts. */ poseWith: (position: [number, number, number], target: [number, number, number]) => { position: Point; target: Point }; names: boolean; onNames: (on: boolean) => void; thirds: boolean; onThirds: (on: boolean) => void; onDone: () => void; busy: boolean;
  /** Set while the shot is seen from above, to draw its path or to move the points. */
  tool?: PathTool; onTool: (tool: PathTool | undefined) => void; onAddPoint: () => void; /** Undoes the last change of the path. */ onBack?: () => void;
}) {
  const { path, changePath, lens, setLens, lenses, aperture, setAperture, cameraBody, setCameraBody, cameraOffset, setCameraOffset, targetOffset, setTargetOffset, framing, editFraming, optics, plannedDuration, playheadSec, seekTo, stage } = camera;
  const at = (key: CameraPathKey) => key.at * plannedDuration;
  const key = path?.keys.find((entry) => Math.abs(at(entry) - playheadSec) < 0.006);
  /** A change that reaches approved cameras asks about them in there, so it opens, and stays open. */
  const [inNumbers, setInNumbers] = useState(false);
  /** Between two points of a path there is nothing to set. */
  const between = Boolean(path && !key);
  const setKey = (change: Partial<CameraPathKey>) => { if (path && key) changePath({ ...path, keys: path.keys.map((entry) => entry === key ? { ...entry, ...change } : entry).sort((a, b) => a.at - b.at) }); };
  const position = pose.position, target = pose.target, { turn, tilt } = angles(position, target);
  const lean = key ? key.roll ?? 0 : framing?.roll ?? 0;
  const shift = (wanted: { position: Point; target: Point }) => {
    const shifts = shiftsTo(wanted, { position: cameraOffset, target: targetOffset }, poseWith);
    setCameraOffset(shifts.position);
    setTargetOffset(shifts.target);
  };
  const place = (axis: number) => (value: number) => {
    const next = position.map((old, i) => i === axis ? value : old) as [number, number, number];
    if (key) setKey({ position: next }); else shift({ position: next, target: target as unknown as Point });
  };
  const aim = (next: { turn?: number; tilt?: number }) => {
    const to = aimed(position, target, { turn, tilt, ...next });
    if (key) setKey({ target: to }); else shift({ position: position as unknown as Point, target: to });
  };
  const everybody = stage.layout?.objects.map(({ name }) => name) ?? [];
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between"><h3 className="text-heading font-semibold">Fine control</h3><Button size="sm" variant="secondary" onClick={onDone}>Done</Button></div>
      <fieldset disabled={busy || between}>
        <legend className="mb-2 font-semibold">Exact numbers</legend>
        <div className="grid grid-cols-3 gap-2">
          <Exact name="Sideways (m)" value={round(position[0])} min={-600} max={600} onChange={place(0)} />
          <Exact name="Height (m)" value={round(position[1])} min={-600} max={600} onChange={place(1)} />
          <Exact name="Forward (m)" value={round(position[2])} min={-600} max={600} onChange={place(2)} />
          <Exact name="Turn (°)" value={round(turn, 1)} min={-360} max={360} step={1} onChange={(value) => aim({ turn: value })} />
          <Exact name="Tilt (°)" value={round(tilt, 1)} min={-89} max={89} step={1} onChange={(value) => aim({ tilt: value })} />
          <Exact name="Lean (°)" value={round(lean, 1)} min={-60} max={60} step={1} disabled={!key && !framing} onChange={(value) => { if (key) setKey({ roll: value }); else editFraming({ roll: value }); }} />
        </div>
        {key && <div className="mt-2 grid grid-cols-3 gap-2">
          <Exact name="At (seconds)" value={round(at(key))} min={0} max={plannedDuration} onChange={(value) => {
            const next = value / plannedDuration;
            if (path!.keys.some((entry) => entry !== key && Math.abs(at(entry) - value) < 0.02)) return;
            setKey({ at: next });
            seekTo(value);
          }} />
          {optics && <Exact name="Lens (mm)" value={verticalFovToFocalLengthMm(key.fov, optics.gate.heightMm, optics.projection)} min={1} max={1000} step={1} onChange={(value) => setKey({ fov: verticalFov(value, optics) })} />}
        </div>}
        <p className="mt-2 text-xs text-text-secondary">{between ? 'Pick a point of the path, or add one here, to set its numbers.' : 'You can also drag the picture. The arrow keys move the camera, Q and E take it down and up.'}</p>
      </fieldset>
      <fieldset disabled={busy} className="text-xs text-text-secondary">
        <legend className="mb-2 text-sm font-semibold text-text-primary">Film camera and blur</legend>
        <div className="grid grid-cols-2 gap-2">
          <label>Film camera<select className={field} value={cameraBody ?? ''} onChange={(event) => setCameraBody((event.target.value || undefined) as CameraBody | undefined)}>
            <option value="">The film’s · {CAMERA_LABELS[project.camera?.body ?? 'super35']}</option>
            {Object.entries(CAMERA_LABELS).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
          <label>Lens<select className={field} value={lens} disabled={Boolean(path)} title={path ? 'Every point of the path has a lens of its own' : undefined} onChange={(event) => setLens(event.target.value)}>{[...new Set([lens, ...lenses])].map((value) => <option key={value}>{value}</option>)}</select></label>
          <label className="col-span-2">Background blur<select className={field} value={aperture} onChange={(event) => setAperture(event.target.value)}>
            {!BLUR.some(([value]) => value === aperture) && <option value={aperture}>{aperture}</option>}
            {BLUR.map(([value, words]) => <option key={value} value={value}>{words}, {value}</option>)}</select></label>
        </div>
      </fieldset>
      <fieldset disabled={busy} className="space-y-2">
        <legend className="mb-2 font-semibold">Points on the path</legend>
        <div className="flex flex-wrap items-center gap-1.5">
          {path?.keys.map((entry) => <button key={entry.at} type="button" aria-pressed={entry === key} onClick={() => seekTo(at(entry))}
            className="h-7 rounded-md bg-card px-2.5 font-mono text-xs tabular-nums text-text-secondary hover:text-text-primary aria-pressed:bg-text-primary aria-pressed:text-app focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus">{at(entry).toFixed(1)}s</button>)}
          <Button size="sm" variant="secondary" disabled={Boolean(key) || Boolean(tool)} title={key ? 'There is a point at this moment' : 'A point where the camera is now'} onClick={onAddPoint}><Plus aria-hidden />Add</Button>
          {key && <IconButton size="icon-sm" variant="quiet" label="Take this point out" onClick={() => { const keys = path!.keys.filter((entry) => entry !== key); changePath(keys.length ? { ...path!, keys } : undefined); }}><Trash2 /></IconButton>}
          <Button size="sm" variant="secondary" className="ml-auto" disabled={!path || path.keys.length < 3} onClick={() => changePath({ ...simplifyCameraPath(path!, 6), easing: 'smooth' })}>Smoother</Button>
        </div>
        <label className="block text-xs text-text-secondary">Speed between points<select className={field} disabled={!path} value={path?.easing ?? 'linear'} onChange={(event) => changePath({ ...path!, easing: event.target.value as 'linear' | 'smooth' })}>
          <option value="linear">Steady</option><option value="smooth">Slows down at each point</option></select></label>
        {tool ? <div className="space-y-2 rounded-lg bg-card p-3 text-xs text-text-secondary [&_button[aria-pressed]]:h-7 [&_button[aria-pressed]]:rounded-md [&_button[aria-pressed]]:px-2.5 [&_button[aria-pressed=true]]:bg-text-primary [&_button[aria-pressed=true]]:text-app">
          <p className="text-text-primary">Seen from above</p>
          <div className="flex flex-wrap gap-1.5">{([['draw', 'Draw the path'], ['position', 'Move a point'], ['target', 'Move where it looks']] as const).map(([mode, name]) => <button key={mode} type="button" aria-pressed={tool.mode === mode} disabled={mode !== 'draw' && !path} className="disabled:opacity-50"
            onClick={() => { onTool({ ...tool, mode }); if (mode !== 'draw' && !key && path) seekTo(at(path.keys[0])); }}>{name}</button>)}</div>
          {tool.mode === 'draw' ? <>
            <p>Draw on the floor where the camera goes.</p>
            <label className="block">It looks at<select className={`${field} !bg-surface`} value={tool.track} onChange={(event) => onTool({ ...tool, track: event.target.value })}><option value="">Where it looks now</option>{everybody.map((name) => <option key={name}>{name}</option>)}</select></label>
          </> : <p>Pick a point, then drag its handle in the picture.</p>}
          <Button size="sm" variant="secondary" onClick={() => onTool(undefined)}>Back to the camera’s view</Button>
        </div> : <div className="flex flex-wrap gap-1.5">
          <Button size="sm" variant="ghost" onClick={() => onTool({ mode: 'draw', track: '' })}>Draw the path from above</Button>
          {onBack && <Button size="sm" variant="ghost" onClick={onBack}>Undo</Button>}
          {path && <Button size="sm" variant="ghost" onClick={() => changePath()}>Use a simple move</Button>}
        </div>}
      </fieldset>
      <div className="flex items-center gap-8 font-semibold">
        <label className="flex flex-1 items-center justify-between">Names<Switch checked={names} onCheckedChange={onNames} /></label>
        <label className="flex flex-1 items-center justify-between">Thirds<Switch checked={thirds} onCheckedChange={onThirds} /></label>
      </div>
      <details className="space-y-3">
        <summary className="cursor-pointer font-semibold">Moments to hit</summary>
        <ActionMarksEditor marks={camera.actionMarks} durationSec={plannedDuration} playheadSec={playheadSec} onChange={camera.setActionMarks} disabled={busy} />
      </details>
      <details className="space-y-3" open={inNumbers || stage.reach > 0} onToggle={(event) => setInNumbers(event.currentTarget.open)}>
        <summary className="cursor-pointer font-semibold">People and things in numbers</summary>
        <SetAndPeople stage={stage} pending={busy} links={Object.values(project.assets ?? {}).map(({ id, name }) => ({ id, name }))} setHovered={() => {}} selected={selected} setActor={onSelect}
          plannedDuration={plannedDuration} changes={camera.record.changes} count={camera.shotsHere} inSet={Boolean(camera.stagedPlaceRef)} />
      </details>
      {camera.report && <details className="text-xs text-text-secondary"><summary className="cursor-pointer">Approved camera{camera.isCurrent ? '' : ' (before the last changes)'}</summary>
        <p className="mt-2">{cameraReportText(camera.report)}</p>
      </details>}
    </div>
  );
}
