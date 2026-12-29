import { useState, type ReactNode } from 'react';
import { ChevronRight, Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import { usableShotTakes } from '../../../../../server/src/domain/shotTakes';
import { videoSourceDuration } from '../../../../../server/src/domain/videoSources';
import type { FilmProject, VersionNode } from '../../../types';
import { FilmStrip } from '../../export/FilmMapBar';
import { filmMap, inSeconds } from '../../export/filmMap';
import { Button, IconButton } from '../../ui/button';
import { cn } from '../../ui/cn';
import type { SceneFlowEntry, SceneShotEntry } from '../../writing/pipelineFlowModel';
import type { AssemblyShot } from '../assemblyModel';
import { mediaUrl } from '../productionAssembly';
import { Still } from './ShotLevels';

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

/** The cut on a phone: watch it, try other takes in it, and send it out. Trimming needs the timeline. */
export function PhoneFilm({
  project, cutId, preview, aspect, time, total, playing, canPlay, canEdit, current, index, count, found, empty, trying,
  onToggle, onSeek, onShot, onTry, onUse, onOpenShot, onExport,
}: {
  project: FilmProject;
  cutId?: string;
  preview: ReactNode;
  /** Width over height of the film. */
  aspect: number;
  time: number;
  total: number;
  playing: boolean;
  canPlay: boolean;
  canEdit: boolean;
  current?: AssemblyShot;
  index: number;
  count: number;
  found?: { scene: SceneFlowEntry; shot: SceneShotEntry };
  /** Why there is no shot behind the clip on screen. */
  empty: string;
  trying?: string;
  onToggle: () => void;
  onSeek: (time: number) => void;
  onShot: (by: 1 | -1) => void;
  onTry: (takeId: string | undefined) => void;
  onUse: (takeId: string) => Promise<void>;
  onOpenShot: () => void;
  onExport?: () => void;
}) {
  const [using, setUsing] = useState(false);
  const map = cutId ? filmMap(project, cutId) : undefined;
  const draft = Boolean(map && map.seconds.take < map.total);
  const takes = usableShotTakes(project, found?.shot.shotNode?.id ?? '');
  const note = (take: VersionNode) => {
    if (take.id === current?.takeId) {
      const length = videoSourceDuration(take);
      return `In the film, ${length && length - current.duration > 0.05 ? `${inSeconds(current.duration)} of ${inSeconds(length)}` : inSeconds(current.duration)} s`;
    }
    if (take.id === trying) return 'On screen, not in the film yet';
    return take === takes.at(-1) && takes.some((other) => other.id === current?.takeId) ? 'New, tap to try' : 'Tap to try';
  };
  return (
    <div className="flex flex-col pb-6 text-sm text-text-primary">
      <h2 className="sr-only">Film</h2>
      <div className="bg-black">
        <div className="relative mx-auto overflow-hidden" style={{ aspectRatio: aspect, width: `min(100%, ${(46 * aspect).toFixed(2)}dvh)` }}>
          {preview}
          {trying && <span className="pointer-events-none absolute left-3 top-3 rounded bg-black/75 px-2 py-1 text-white">Trying take {takes.findIndex((take) => take.id === trying) + 1}</span>}
        </div>
      </div>
      <div className="px-4">
        {map && total > 0 && (
          <>
            <div className="relative flex h-11 items-center rounded has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus">
              <div className="w-full"><FilmStrip map={map} className="h-5" /></div>
              <span aria-hidden="true" className="pointer-events-none absolute inset-y-1.5 w-0.5 -translate-x-1/2 rounded-full bg-warning" style={{ left: `${Math.min(1, time / total) * 100}%` }} />
              <input type="range" aria-label="Place in the film" aria-valuetext={`${clock(time)} of ${clock(total)}`} min={0} max={total} step={0.1} value={time}
                onChange={(event) => onSeek(event.currentTarget.valueAsNumber)} className="absolute inset-0 size-full cursor-pointer touch-none opacity-0" />
            </div>
            <div className="flex justify-between tabular-nums text-text-muted">
              <span>{clock(time)}</span>
              <span>{inSeconds(map.seconds.take)} of {inSeconds(map.total)} s are real takes</span>
            </div>
          </>
        )}
        <div role="toolbar" aria-label="Play the film" className="flex items-center justify-center gap-8 py-3">
          <IconButton variant="quiet" label="Previous shot" className="size-11" disabled={index < 0} onClick={() => onShot(-1)}><SkipBack /></IconButton>
          <IconButton variant="primary" label={playing ? 'Pause' : 'Play'} className="size-[60px] rounded-full [&_svg]:size-5" disabled={!canPlay} onClick={onToggle}>{playing ? <Pause /> : <Play />}</IconButton>
          <IconButton variant="quiet" label="Next shot" className="size-11" disabled={index < 0 || index >= count - 1} onClick={() => onShot(1)}><SkipForward /></IconButton>
        </div>
        {current && found ? (
          <section data-in-hand data-clip-plan={found.shot.plan?.id} aria-label={`Shot ${index + 1}, ${current.name}`}>
            <button type="button" onClick={onOpenShot} aria-label={`Open ${current.name}`} className="flex h-11 w-full items-center gap-2 text-left text-writing font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus">
              <span className="tabular-nums">{index + 1}</span><span className="min-w-0 flex-1 truncate">{current.name}</span><ChevronRight aria-hidden="true" className="size-4 text-text-muted" />
            </button>
            {takes.length > 0 ? (
              <div role="group" aria-label="Takes" className="-mx-2">
                {takes.map((take, i) => {
                  const placed = take.id === current.takeId;
                  const shown = trying ? take.id === trying : placed;
                  return (
                    <button key={take.id} type="button" aria-pressed={shown} onClick={() => onTry(placed ? undefined : take.id)}
                      className={cn('flex min-h-[70px] w-full items-center gap-3 rounded-lg p-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus', shown && 'bg-card')}>
                      <Still src={mediaUrl(project.id, take.artifacts.mediaUrl!)} video={!take.artifacts.metadata?.image} at={0.05} className="h-[54px] w-24 shrink-0 rounded" />
                      <span className="min-w-0"><span className="block font-semibold">Take {i + 1}</span><span className="block truncate text-text-muted">{note(take)}</span></span>
                    </button>
                  );
                })}
              </div>
            ) : <p className="text-text-muted">No take yet. The film shows a picture in its place.</p>}
            {trying && (
              <Button className="mt-3 h-12 w-full text-sm" disabled={!canEdit} loading={using} onClick={() => {
                setUsing(true);
                void onUse(trying).finally(() => setUsing(false));
              }}>Use take {takes.findIndex((take) => take.id === trying) + 1} in the film</Button>
            )}
          </section>
        ) : <p className="text-text-muted">{empty}</p>}
        <p className="mt-8 text-text-muted">Trimming and sound need a wider screen.</p>
        {onExport && <Button variant="secondary" className="mt-3 h-12 w-full text-sm" onClick={onExport}>{draft ? 'Export a draft' : 'Export'}</Button>}
      </div>
    </div>
  );
}
