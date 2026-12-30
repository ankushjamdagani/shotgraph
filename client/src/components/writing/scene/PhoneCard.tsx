import { useMemo, useRef } from 'react';
import { Loader2 } from 'lucide-react';
import type { FilmProject } from '../../../types';
import { cn } from '../../ui/cn';
import { workingFrame, type SceneFlowEntry, type SceneShotEntry } from '../pipelineFlowModel';
import { waitsForYou } from '../shotFilter';
import { ShotPicture } from '../ShotFrame';
import { shotStatus } from '../shotStatus';
import { resolveMediaPreviewSrc } from '../../../utils/storyboardPreview';
import { shotVersions, stageSeen } from '../shotVersions';
import { STAGE_NAME } from '../shotStages';
import { StageBars } from '../StageBars';
import { CardPlayer } from './CardPlayer';

/** A shot on the board of a phone. All of it opens the shot: playing, comparing and approving are done in there. */
export function PhoneCard({ project, scene, shot, order, aspect, draftStill, dimmed, playing, onOpen, onPlayed }: {
  project: FilmProject; scene: SceneFlowEntry; shot: SceneShotEntry; order: number; aspect: number;
  /** Its camera as it is set up now, while nobody has approved it. */
  draftStill?: string;
  dimmed: boolean;
  /** As part of its scene. */
  playing: boolean;
  onOpen: (from: HTMLElement | null) => void;
  onPlayed: (ended: boolean) => void;
}) {
  const picture = useRef<HTMLSpanElement>(null);
  const progress = shotStatus(shot);
  const undecided = shot.hasFrames && shot.bestLayer !== 'take' && shot.bestLayer !== 'keyframe' ? workingFrame(shot.shotNode)?.mediaUrl : undefined;
  const shown = undecided ? { previewPath: undecided } : draftStill && (shot.bestLayer === 'sketch' || shot.bestLayer === 'slate') ? { diagramUrl: draftStill } : shot;
  const versions = useMemo(() => shotVersions(project, scene, shot), [project, scene, shot]);
  const rest = stageSeen(versions);
  const version = rest === 'take' ? versions.take.all[versions.take.at] : versions.camera.all.find(({ id }) => id === versions.camera.chosen);
  const clip = resolveMediaPreviewSrc(project.id, version?.clip);
  return (
    <div data-shot-card className={cn('relative transition-opacity duration-normal', dimmed && 'opacity-25')}>
      <button type="button" onClick={() => onOpen(picture.current)} aria-label={`Open shot ${order + 1}, ${shot.label}. ${progress.label}. Scene ${scene.index + 1}`}
        className="block w-full rounded-md pb-1 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
        <span ref={picture} data-shot-frame={shot.plan?.id ?? shot.id} className="relative block overflow-hidden rounded-md bg-black" style={{ aspectRatio: aspect }}>
          <ShotPicture project={project} shot={shown} className="absolute inset-0 size-full object-cover" />
        </span>
        <StageBars shot={shot} onPage className="mt-1.5" />
        <span className="mt-1.5 flex gap-1.5 text-sm font-semibold"><span className="tabular-nums text-text-muted">{order + 1}</span><span className="truncate">{shot.label}</span></span>
        <span className={cn('flex items-center gap-1.5 text-xs', waitsForYou(shot) ? 'text-warning' : 'text-text-secondary')}>
          {progress.kind === 'working' && <Loader2 aria-hidden="true" className="size-3 animate-spin motion-reduce:animate-none" />}{progress.label}
        </span>
      </button>
      {playing && <div className="absolute inset-x-0 top-0 overflow-hidden rounded-md bg-black text-white" style={{ aspectRatio: aspect }}>
        <CardPlayer key={clip} src={clip} seconds={shot.durationSec} label={clip ? (rest === 'take' ? `Take ${version?.number}` : 'Camera move') : rest ? STAGE_NAME[rest] : 'Plan'}
          name={`shot ${order + 1} of scene ${scene.index + 1}`} onEnd={() => onPlayed(true)} onStop={() => onPlayed(false)} />
      </div>}
    </div>
  );
}
