import { CAMERA_LABELS, type CameraBody } from '../../../../../../server/src/domain/cameraPackage';
import { cameraReportText } from '../../../../../../server/src/domain/cameraReport';
import type { FilmProject } from '../../../../types';
import { ActionMarksEditor } from '../../../canvas/hud/ActionMarksEditor';
import { SetAndPeople } from '../../../canvas/hud/previs/SetAndPeople';
import type { useCameraDraft } from '../../../canvas/hud/previs/useCameraDraft';
import { Button } from '../../../ui/button';

const field = 'h-8 w-full min-w-0 rounded-md bg-card px-2 text-xs text-text-primary';
const APERTURES = ['f/1.4', 'f/1.8', 'f/2', 'f/2.8', 'f/4.0', 'f/5.6', 'f/8.0', 'f/11'];

/** Exact numbers for whoever wants them. Everything here also shows in the picture. */
export function FineControl({ project, camera, selected, onSelect, names, onNames, thirds, onThirds, onKeyPanel, onDone, busy, above, onAbove }: {
  project: FilmProject; camera: ReturnType<typeof useCameraDraft>; selected: number; onSelect: (index: number) => void;
  names: 'auto' | 'all' | 'hidden'; onNames: (names: 'auto' | 'all' | 'hidden') => void; thirds: boolean; onThirds: (on: boolean) => void;
  onKeyPanel: (element: HTMLDivElement | null) => void; onDone: () => void; busy: boolean;
  /** Seen from above, to draw a path. */
  above: boolean; onAbove: (above: boolean) => void;
}) {
  const { path, lens, setLens, lenses, aperture, setAperture, cameraBody, setCameraBody, cameraOffset, setCameraOffset, targetOffset, setTargetOffset, stage, plannedDuration, seekTo } = camera;
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between"><h3 className="font-semibold">Fine control</h3><Button size="sm" variant="secondary" onClick={onDone}>Done</Button></div>
      <fieldset disabled={busy} className="space-y-3">
        {path ? <>
          <div className="text-xs text-text-secondary">Points on the path. Pick one to set its numbers.</div>
          <div className="flex flex-wrap gap-1.5">{path.keys.map((key) => <Button key={key.at} size="sm" variant="secondary" onClick={() => seekTo(key.at * plannedDuration)}>{(key.at * plannedDuration).toFixed(1)}s</Button>)}</div>
          <div ref={onKeyPanel} />
        </> : ([['Move the camera', cameraOffset, setCameraOffset], ['Move where it looks', targetOffset, setTargetOffset]] as const).map(([title, value, update]) => (
          <fieldset key={title} className="grid grid-cols-3 gap-2">
            <legend className="mb-1.5 text-xs text-text-secondary">{title} (metres)</legend>
            {['Sideways', 'Up', 'Forward'].map((name, axis) => <label key={name} className="text-xs text-text-secondary">{name}
              <input type="number" min={-10} max={10} step={0.1} value={value[axis]} className={field} onChange={(event) => {
                const number = event.target.valueAsNumber;
                if (!Number.isFinite(number) || Math.abs(number) > 10) return;
                const next = [...value] as typeof value;
                next[axis] = number;
                update(next);
              }} /></label>)}
          </fieldset>
        ))}
      </fieldset>
      <fieldset disabled={busy} className="grid grid-cols-2 gap-3 text-xs text-text-secondary">
        <label>Film camera<select className={field} value={cameraBody ?? ''} onChange={(event) => setCameraBody((event.target.value || undefined) as CameraBody | undefined)}>
          <option value="">The film’s · {CAMERA_LABELS[project.camera?.body ?? 'super35']}</option>
          {Object.entries(CAMERA_LABELS).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
        <label>Lens<select className={field} value={lens} onChange={(event) => setLens(event.target.value)}>{[...new Set([lens, ...lenses])].map((value) => <option key={value}>{value}</option>)}</select></label>
        <label>Background blur<select className={field} value={aperture} onChange={(event) => setAperture(event.target.value)}>{[...new Set([aperture, ...APERTURES])].map((value) => <option key={value}>{value}</option>)}</select></label>
        <label>Names<select className={field} value={names} onChange={(event) => onNames(event.target.value as typeof names)}><option value="auto">Auto</option><option value="all">All</option><option value="hidden">Hidden</option></select></label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={thirds} onChange={(event) => onThirds(event.target.checked)} />Thirds</label>
      </fieldset>
      {above && <Button size="sm" variant="secondary" onClick={() => onAbove(false)}>Back to the camera’s view</Button>}
      <ActionMarksEditor marks={camera.actionMarks} durationSec={plannedDuration} playheadSec={camera.playheadSec} onChange={camera.setActionMarks} disabled={busy} />
      <section className="space-y-2">
        <h4 className="text-xs text-text-secondary">People and things</h4>
        <SetAndPeople stage={stage} pending={busy} links={Object.values(project.assets ?? {}).map(({ id, name }) => ({ id, name }))} setHovered={() => {}} selected={selected} setActor={onSelect}
          plannedDuration={plannedDuration} changes={camera.record.changes} count={camera.shotsHere} inSet={Boolean(camera.stagedPlaceRef)}
          isGeneratingLayout={camera.isGeneratingLayout} suggest={camera.handleGenerate3DLayout} />
      </section>
      {camera.report && <details className="text-xs text-text-secondary"><summary className="cursor-pointer">Approved camera{camera.isCurrent ? '' : ' (before the last changes)'}</summary>
        <p className="mt-2">{cameraReportText(camera.report)}</p>
      </details>}
    </div>
  );
}
