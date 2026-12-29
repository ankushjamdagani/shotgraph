import { ChevronDown, ChevronRight, Loader2, X } from 'lucide-react';
import { useState, type CSSProperties, type ReactNode } from 'react';
import { usableShotTakes } from '../../../../../server/src/domain/shotTakes';
import { angleOptions, type ShotType } from '../../../../../server/src/domain/storyboard';
import { videoSourceDuration } from '../../../../../server/src/domain/videoSources';
import type { FilmProject, VersionNode } from '../../../types';
import { AiModelMenu } from '../../ai/AiActionButton';
import { SHOT_TYPE_LABELS } from '../../canvas/hud/shotList/ShotPlanEditor';
import { Button, IconButton } from '../../ui/button';
import { cn } from '../../ui/cn';
import { Input } from '../../ui/input';
import { SegmentedControl } from '../../ui/segmented-control';
import type { SceneFlowEntry, SceneShotEntry } from '../../writing/pipelineFlowModel';
import { useTakeCost } from '../../writing/scene/MakeTakes';
import type { StageActions } from '../../writing/useStageActions';
import type { AssemblyShot } from '../assemblyModel';
import { mediaUrl } from '../productionAssembly';
import { cameraFacts, levelNotes, levelPicture, LEVEL_NAME, LEVELS, takeBehind, type ShotLevel } from './levels';

const isStill = (take: VersionNode) => Boolean(take.artifacts.metadata?.image);

/** A take, or the picture standing in for one, at one moment of it. */
export function Still({ src, video, at = 0, className, style }: { src?: string; video?: boolean; at?: number; className?: string; style?: CSSProperties }) {
  if (!src) return <span style={style} className={cn('block bg-card', className)} />;
  return video
    ? <video src={`${src}#t=${at.toFixed(3)}`} muted playsInline preload="metadata" aria-hidden="true" style={style} className={cn('bg-black object-cover', className)} />
    : <img src={src} alt="" style={style} className={cn('bg-black object-cover', className)} />;
}

export interface ShotLevelsProps {
  project: FilmProject;
  found: { scene: SceneFlowEntry; shot: SceneShotEntry };
  clip: AssemblyShot;
  /** Width over height of the film. */
  aspect: number;
  level: ShotLevel;
  onLevel: (level: ShotLevel) => void;
  /** A take looked at in the preview that is not in the cut. */
  trying?: string;
  onTry: (takeId: string | undefined) => void;
  /** Puts a take in the cut, here and wherever else the shot plays its chosen take. */
  onUse: (takeId: string) => Promise<void>;
  note: string;
  onNote: (note: string) => void;
  actions: StageActions;
  disabled: boolean;
  onAngle: (planId: string) => void;
  onOpenRoom: (level: 'camera' | 'frame' | 'take') => void;
  onOpenScript: () => void;
}

/** The shot under the playhead, level by level: each is made from the one before it. */
export function ShotLevels(props: ShotLevelsProps) {
  const { project, found, clip, level, onLevel } = props;
  const notes = levelNotes(project, found, clip);
  return (
    <div className="flex min-h-0 flex-col">
      <div role="tablist" aria-label="What this shot is made from" className="flex shrink-0 items-center"
        onKeyDown={(event) => {
          const by = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
          const next = by && LEVELS[LEVELS.indexOf(level) + by];
          if (!next) return;
          event.preventDefault();
          event.stopPropagation();
          onLevel(next);
          event.currentTarget.querySelector<HTMLElement>(`[data-level="${next}"]`)?.focus();
        }}>
        {LEVELS.map((id, index) => (
          <div key={id} className="contents">
            {index > 0 && <ChevronRight aria-hidden="true" className="size-3.5 shrink-0 text-text-muted" />}
            <button type="button" role="tab" data-level={id} aria-selected={level === id} tabIndex={level === id ? 0 : -1} onClick={() => onLevel(id)}
              className={cn('min-w-0 flex-1 rounded-lg px-3 py-2 text-left outline-none transition-colors focus-visible:ring-1 focus-visible:ring-focus', level === id ? 'bg-hover' : 'hover:bg-row-hover')}>
              <span className={cn('block text-sm font-semibold leading-5', level === id ? 'text-text-primary' : 'text-text-secondary')}>{LEVEL_NAME[id]}</span>
              <span className={cn('block truncate text-xs leading-4', notes[id].warn ? 'text-warning' : 'text-text-muted')}>{notes[id].note}</span>
            </button>
          </div>
        ))}
      </div>
      <div role="tabpanel" aria-label={LEVEL_NAME[level]} className="mt-4 min-h-0 flex-1 overflow-y-auto pb-1 [scrollbar-width:thin]">
        {level === 'script' ? <Script {...props} /> : level === 'take' ? <Takes {...props} /> : <Source {...props} level={level} />}
      </div>
    </div>
  );
}

function Script({ found: { shot }, onOpenScript }: ShotLevelsProps) {
  return (
    <div className="space-y-4">
      {shot.beats.length ? (
        <div className="max-w-lg space-y-3 font-screenplay text-writing leading-6">
          {shot.beats.map((beat) => (beat.kind === 'dialogue' ? (
            <p key={beat.id} className="px-10">
              <span className="block pl-10 uppercase">{beat.speaker}</span>
              {beat.line}
            </p>
          ) : <p key={beat.id}>{beat.kind === 'silence' ? beat.beatNote : beat.description}</p>))}
        </div>
      ) : <p className="text-sm text-text-muted">This shot covers no lines of the script.</p>}
      <Button variant="secondary" onClick={onOpenScript}>Open in script</Button>
    </div>
  );
}

/** Camera and Frame: the preview shows the approved picture, with the take in the cut here to compare it to. */
function Source({ project, found, clip, aspect, level, onOpenRoom }: ShotLevelsProps & { level: 'camera' | 'frame' }) {
  const { shot } = found;
  const takes = usableShotTakes(project, shot.shotNode?.id ?? '');
  const inCut = takes.findIndex((take) => take.id === clip.takeId);
  const note = levelNotes(project, found, clip)[level];
  const facts = cameraFacts(project, found);
  const rows: [string, string | undefined][] = [
    ['Shot', facts.size && (SHOT_TYPE_LABELS[facts.size as ShotType] ?? facts.size)], ['Lens', facts.lens], ['Move', facts.move],
  ];
  const set = shot.rehearsalState !== 'none';
  return (
    <div className="flex flex-wrap items-start gap-6">
      {inCut >= 0 && (
        <figure className="shrink-0" style={{ width: aspect < 1 ? 110 : 'min(300px, 48%)' }}>
          <Still src={mediaUrl(project.id, takes[inCut].artifacts.mediaUrl!)} video={!isStill(takes[inCut])} at={(clip.trimStart ?? 0) + 0.05} className="w-full rounded-md" style={{ aspectRatio: aspect }} />
          <figcaption className="mt-2 text-sm text-text-muted">Take {inCut + 1}, in the cut</figcaption>
        </figure>
      )}
      <div className="min-w-40 flex-1 space-y-4 text-sm">
        {level === 'camera' ? (
          <>
            {note.warn && set && <p className="text-warning">{note.note === 'Not approved' ? 'This camera is not approved yet.' : 'The camera changed since this shot was made.'}</p>}
            <dl className="grid grid-cols-[64px_1fr] gap-y-1.5">
              {rows.filter(([, value]) => value).map(([name, value]) => (
                <div key={name} className="contents"><dt className="text-text-muted">{name}</dt><dd>{value}</dd></div>
              ))}
            </dl>
            {set && !levelPicture(project, found, 'camera') && <p className="text-text-muted">Its picture is made when you open the camera.</p>}
            <Button variant="secondary" onClick={() => onOpenRoom('camera')}>{set ? 'Open the camera' : 'Set up the camera'}</Button>
          </>
        ) : (
          <>
            <p className="max-w-xs text-text-secondary">
              {!shot.hasFrames ? 'The take starts from this picture. It has not been made yet.'
                : note.note === 'Old camera' ? 'This frame was made with an older camera.'
                : note.warn ? 'Approve this frame to make takes from it.'
                : 'Every take of this shot starts from this picture.'}
            </p>
            <Button variant="secondary" onClick={() => onOpenRoom('frame')}>{shot.hasFrames ? 'Open the frame' : 'Make a frame'}</Button>
          </>
        )}
      </div>
    </div>
  );
}

function Takes({ project, found: { scene, shot }, clip, aspect, trying, onTry, onUse, note, onNote, actions, disabled, onAngle, onOpenRoom }: ShotLevelsProps) {
  const [asking, setAsking] = useState(false);
  const [using, setUsing] = useState(false);
  const takes = usableShotTakes(project, shot.shotNode?.id ?? '');
  const number = (id: string | undefined) => takes.findIndex((take) => take.id === id) + 1;
  const newest = takes.at(-1);
  const inCut = number(clip.takeId);
  const behind = takeBehind(project, shot, clip);
  const angles = shot.plan ? angleOptions(scene.plans, shot.plan.id) : [];
  const length = videoSourceDuration(project.nodes[clip.takeId ?? ''] ?? { artifacts: {} });
  const left = length === undefined ? 0 : length - (clip.trimStart ?? 0) - clip.duration;
  const working = shot.takeJob?.state === 'working';
  const tile = aspect < 1 ? 78 : 158;
  return (
    <div className="space-y-4">
      {(takes.length > 0 || working) ? (
        <div className="flex flex-wrap gap-3" role="group" aria-label="Takes">
          {takes.map((take, index) => {
            const placed = take.id === clip.takeId;
            const shown = trying ? take.id === trying : placed;
            return (
              <button key={take.id} type="button" aria-pressed={shown} aria-label={`Take ${index + 1}${placed ? ', in the cut' : ''}`} onClick={() => onTry(placed ? undefined : take.id)}
                style={{ width: tile }} className="rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-app">
                <span className={cn('block overflow-hidden rounded-md ring-inset', shown ? 'ring-2 ring-warning p-0.5' : 'ring-1 ring-control')}>
                  <Still src={mediaUrl(project.id, take.artifacts.mediaUrl!)} video={!isStill(take)} at={0.05} className="w-full rounded" style={{ aspectRatio: aspect }} />
                </span>
                <span className="mt-1.5 flex flex-wrap justify-between gap-x-2 text-xs">
                  <span className="font-medium">Take {index + 1}</span>
                  {placed ? <span className="text-warning">In the cut</span> : take === newest && inCut > 0 ? <span className="text-text-muted">New</span> : null}
                </span>
              </button>
            );
          })}
          {working && (
            <div style={{ width: Math.max(110, tile) }} role="status">
              <span style={{ width: tile, aspectRatio: aspect }} className="flex items-center justify-center rounded-md border border-dashed border-control"><Loader2 aria-hidden="true" className="size-4 animate-spin text-text-muted motion-reduce:animate-none" /></span>
              <span className="mt-1 flex items-center justify-between text-xs">
                Making it
                {shot.takeJob?.jobId && <Button size="sm" variant="quiet" className="-mr-2 h-5" onClick={() => void actions.stopJob(shot.takeJob!.jobId!)}>Stop</Button>}
              </span>
            </div>
          )}
        </div>
      ) : <p className="text-sm text-text-muted">{shot.dots.keyframe ? 'No take yet. The cut shows a picture in its place.' : 'A take needs an approved frame first.'}</p>}

      {shot.takeJob?.state === 'failed' && <p role="alert" className="text-sm text-warning">The last take failed. {shot.takeJob.error}</p>}

      {trying ? (
        <div className="flex flex-wrap gap-2.5">
          <Button disabled={disabled} loading={using} onClick={() => {
            setUsing(true);
            void onUse(trying).finally(() => setUsing(false));
          }}>Use take {number(trying)}</Button>
          <Button variant="secondary" onClick={() => onTry(undefined)}>{inCut ? 'Back to the one in the cut' : 'Back to the cut'}</Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          {behind ? (
            <div className="flex flex-wrap items-center gap-2.5 text-sm">
              <span className="text-warning">The {behind} changed after this take.</span>
              {shot.rehearsalState !== 'stale' && <Button size="sm" variant="secondary" disabled={disabled} onClick={() => void actions.keepTake(clip.takeId!)}>Keep it</Button>}
              <Button size="sm" variant="secondary" onClick={() => onOpenRoom(behind === 'frame' ? 'take' : 'frame')}>Look at it</Button>
            </div>
          ) : length !== undefined && inCut > 0 ? (
            <p className="text-sm tabular-nums text-text-muted">Take is {length.toFixed(1)} s long, {left > 0.05 ? `${left.toFixed(1)} s left after the cut` : 'used to its end'}</p>
          ) : <span />}
          {angles.length > 1 && (
            <div className="flex items-center gap-2 text-sm text-text-muted">
              Angle
              <SegmentedControl variant="inset" label="Angle" value={shot.plan!.id} onValueChange={onAngle}
                options={angles.map((plan) => ({ value: plan.id, disabled, label: plan.label || plan.coverage?.replace('_', ' ') || (plan.shotType ? SHOT_TYPE_LABELS[plan.shotType] : plan.id) }))} />
            </div>
          )}
        </div>
      )}

      {shot.dots.keyframe ? (asking
        ? <Confirm scene={scene} note={note} actions={actions} onCancel={() => setAsking(false)} onMake={() => {
          setAsking(false);
          onNote('');
          void actions.makeTakes(scene, [shot.plan!.id], { note: note.trim() || undefined });
        }} />
        : (
          <form className="flex gap-2.5" onSubmit={(event) => { event.preventDefault(); setAsking(true); }}>
            <Input value={note} maxLength={1000} onChange={(event) => onNote(event.target.value)} aria-label="What should be different?" placeholder={takes.length ? 'What should be different?' : 'Anything to add for this take?'} />
            <Button type="submit" variant="secondary" disabled={disabled || working}>{takes.length ? 'Make another take' : 'Make a take'}</Button>
          </form>
        )) : <Button variant="secondary" onClick={() => onOpenRoom('frame')}>{shot.hasFrames ? 'Approve a frame' : 'Make a frame'}</Button>}
    </div>
  );
}

/** What one more take involves. Only the button here starts it. */
function Confirm({ scene, note, actions, onCancel, onMake }: { scene: SceneFlowEntry; note: string; actions: StageActions; onCancel: () => void; onMake: () => void }) {
  const [choosing, setChoosing] = useState(false);
  const { videos } = actions;
  const { cost, time } = useTakeCost({ project: actions.project, sceneId: scene.sceneNode?.id, videos, active: true, count: 1 });
  return (
    <div role="group" aria-label="Make another take" className="space-y-2 rounded-lg border border-control p-3 text-sm">
      {note.trim() && <p className="text-text-secondary">“{note.trim()}”</p>}
      <p className="flex flex-wrap items-center gap-x-1 text-text-muted">
        <AiModelMenu action={videos} open={choosing} onOpenChange={setChoosing} align="start">
          <Button size="sm" variant="ghost" className="-ml-2 min-w-0"><span className="truncate">{videos.model?.label ?? 'Choose a model'}</span><ChevronDown aria-hidden="true" /></Button>
        </AiModelMenu>
        <span>{cost}. {time}.</span>
      </p>
      {videos.unavailableReason && !videos.loading && <p className="text-xs text-warning">{videos.unavailableReason}</p>}
      <div className="flex justify-end gap-2">
        <Button variant="quiet" onClick={onCancel}>Cancel</Button>
        <Button autoFocus onClick={onMake}>Make it</Button>
      </div>
    </div>
  );
}

/** The panel's place while something other than a shot is chosen. */
export function PanelHeading({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  return (
    <div className="mb-3 flex shrink-0 items-center justify-between gap-3">
      <h3 className="min-w-0 truncate text-sm font-semibold">{children}</h3>
      <IconButton size="icon-sm" variant="quiet" label="Back to the shot" onClick={onClose}><X /></IconButton>
    </div>
  );
}
