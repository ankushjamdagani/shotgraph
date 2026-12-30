import { useState, type ReactNode } from 'react';
import { Loader2, MessageSquareQuote, Plus, Volume2 } from 'lucide-react';
import type { ScriptBeat } from '../../../../../server/src/domain/screenplay';
import type { FilmProject } from '../../../types';
import { cn } from '../../ui/cn';
import { TakePill } from '../../variants/BranchPill';
import { DescribeShot } from '../DescribeShot';
import { workingFrame, type SceneFlowEntry, type SceneShotEntry } from '../pipelineFlowModel';
import { sceneJobs } from '../sceneJobs';
import { shotMarks } from '../sceneSteps';
import { ShotPicture } from '../ShotFrame';
import { StageBars } from '../StageBars';
import { shotStages } from '../shotStages';
import { shotBadge, shotStatus } from '../shotStatus';
import type { StageActions } from '../useStageActions';
import { shotTools } from './ShotActions';
import { STAYS } from './SceneLine';

const FOCUS = 'focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-focus';
const EMPTY = 'group flex flex-col items-center justify-center gap-1 overflow-hidden border border-dashed border-control px-4 text-center text-sm text-text-muted hover:border-text-muted hover:text-text-primary';

const isHeard = (beat: ScriptBeat) => beat.kind === 'dialogue' || beat.kind === 'cue';
const beatText = (beat: ScriptBeat): string =>
  beat.kind === 'dialogue' ? `${beat.speaker}: ${beat.line}` : beat.kind === 'cue' || beat.kind === 'action' ? beat.description : '';

/** The place of a frame on the board. The frame itself leaves it on the way to Edit. */
function Slot({ aspect, slot, children }: { aspect: number; slot: string; children: ReactNode }) {
  return <div data-slot={slot} className="relative w-full" style={{ aspectRatio: aspect }}>{children}</div>;
}

export function ShotCard({ project, scene, shot, order, slot, aspect, draftStill, dimmed, actions, onOpen, onUpdateProject }: {
  project: FilmProject;
  scene: SceneFlowEntry;
  shot: SceneShotEntry;
  /** Its position within the scene. */
  order: number;
  slot: string;
  aspect: number;
  /** Its camera as it is set up now, while nobody has approved it. */
  draftStill?: string;
  dimmed: boolean;
  actions: StageActions;
  onOpen: (from: HTMLElement | null) => void;
  onUpdateProject: (project: FilmProject) => void;
}) {
  const [editing, setEditing] = useState(false);
  const { plan } = shot;
  const progress = shotStatus(shot);
  const heard = shot.beats.filter(isHeard);
  const badge = shotBadge(shot, Boolean(draftStill));
  const marks = shotMarks(shot);
  const summary = [
    marks.described ? 'Described' : 'Description missing',
    marks.camera ? 'camera ready' : 'camera missing',
    marks.take ? 'take ready' : 'take missing',
  ];
  // A frame awaiting approval precedes the camera, but the cut still uses the approved picture.
  const waitingFrame = shot.hasFrames && shot.bestLayer !== 'take' && shot.bestLayer !== 'keyframe'
    ? workingFrame(shot.shotNode)?.mediaUrl : undefined;
  const picture = waitingFrame ? { previewPath: waitingFrame }
    : draftStill && (shot.bestLayer === 'sketch' || shot.bestLayer === 'slate') ? { diagramUrl: draftStill } : shot;
  // A diagram has its own words in that corner, and the line under the card says what is next.
  const showsDiagram = picture === shot && !shot.previewPath && Boolean(shot.diagramUrl);
  const tools = shotTools({ scene, shot, order, actions, onOpen: () => onOpen(null) });
  const describing = plan && (editing || !plan.action.trim());
  const Heard = heard[0]?.kind === 'dialogue' ? MessageSquareQuote : Volume2;
  return (
    <div className="min-w-0 [container-type:inline-size]">
      <Slot aspect={aspect} slot={slot}>
        <button
          type="button"
          data-board-frame
          aria-label={`Open shot ${order + 1}, ${shot.label}. ${progress.label}. ${summary.join(', ')}`}
          title={[`${shot.label} (${shot.durationSec.toFixed(1)}s). ${progress.label}`, ...heard.map(beatText)].join('\n')}
          onClick={(e) => onOpen(e.currentTarget.querySelector<HTMLElement>('[data-shot-frame]'))}
          className={cn('group absolute left-0 top-0 size-full rounded-md text-left', FOCUS)}
        >
          <span
            data-shot-frame={plan?.id ?? shot.id}
            className={cn('absolute inset-0 block overflow-hidden rounded-md bg-black transition-opacity duration-normal', dimmed && 'opacity-25')}
          >
            <ShotPicture project={project} shot={picture} className="absolute inset-0 size-full bg-black object-cover" />
            {badge && (!showsDiagram || progress.tone === 'warning') && (
              <span className={cn('absolute left-2 top-2 max-w-[calc(100%-16px)] truncate rounded bg-black/70 px-1.5 text-xs leading-5 text-white', STAYS, progress.tone === 'warning' && 'text-amber-300')}>
                {badge}
              </span>
            )}
            <span className="absolute inset-0 rounded-md ring-1 ring-inset ring-white/15 transition-shadow duration-normal group-hover:ring-white/50" />
          </span>
        </button>
        {(tools || describing) && (
          <div className={cn('pointer-events-none absolute inset-x-2 bottom-2 flex flex-col items-start gap-1.5 max-sm:[&_button]:min-h-11 [&>*]:pointer-events-auto', STAYS)}>
            {tools}
            {describing && (
              <div data-describe={plan.id} className="h-[72px] w-full">
                <DescribeShot
                  label={`Describe shot ${order + 1} of scene ${scene.index + 1}`}
                  action={plan.action}
                  onSave={(text) => actions.describe(scene, plan.id, text)}
                  onEditing={setEditing}
                />
              </div>
            )}
          </div>
        )}
      </Slot>
      <div className={cn('pt-1.5', STAYS)}>
        <div className={cn('flex h-5 items-center gap-1.5 text-xs transition-opacity duration-normal', dimmed && 'opacity-25')}>
          <span className="tabular-nums text-text-muted">{order + 1}</span>
          <span className="min-w-0 truncate text-text-primary" title={shot.label}>{shot.label}</span>
          {shot.shotNode && (
            <TakePill project={project} shot={shot.shotNode} of={`shot ${order + 1} of scene ${scene.index + 1}`}
              onUpdateProject={onUpdateProject} onMakeTake={() => onOpen(null)}
              className="h-5 max-w-[50%] shrink-0 max-sm:hidden [&_[data-pill-name]]:hidden [@container_(min-width:200px)]:[&_[data-pill-name]]:inline" />
          )}
          {heard[0] && <Heard className="size-3 shrink-0 text-text-muted" aria-hidden="true" />}
          {shot.status.state === 'running' && <Loader2 className="ml-auto size-3 shrink-0 animate-spin" aria-hidden="true" />}
        </div>
        <StageBars named stages={shotStages(shot)} className={cn('mt-1 transition-opacity duration-normal', dimmed && 'opacity-25')} />
      </div>
    </div>
  );
}

/** A scene nobody has planned keeps one empty frame to plan from. */
export function PlanCard({ scene, slot, aspect, onPlan }: { scene: SceneFlowEntry; slot: string; aspect: number; onPlan: () => void }) {
  const { planning } = scene;
  const working = planning?.state === 'working';
  return (
    <Slot aspect={aspect} slot={slot}>
      <button
        type="button"
        data-board-frame
        disabled={working}
        onClick={onPlan}
        aria-label={working ? `Planning the shots for scene ${scene.index + 1}` : `Plan the shots for scene ${scene.index + 1}`}
        title={planning?.error}
        className={cn('absolute left-0 top-0 size-full rounded-md', FOCUS, EMPTY)}
      >
        {planning?.error && <span className="line-clamp-2 text-warning">{planning.error}</span>}
        <span className="flex max-w-full items-center gap-1.5">
          {working ? <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden="true" /> : <Plus className="size-4 shrink-0" aria-hidden="true" />}
          <span className="line-clamp-2">{working ? 'Planning the shots…' : planning ? 'Try again' : 'Plan the shots'}</span>
        </span>
      </button>
    </Slot>
  );
}

/** Past this many, the lines nobody sees share a frame. */
const ALONE = 3;

/** What is heard in the scene and in no shot: a frame each, which makes the shot. */
export function MissingLines({ scene, aspect, width, actions }: { scene: SceneFlowEntry; aspect: number; width?: number; actions: StageActions }) {
  const lines = scene.uncoveredBeats;
  if (!sceneJobs(scene).some((job) => job.kind === 'cover')) return null;
  const alone = lines.length > ALONE ? lines.slice(0, ALONE - 1) : lines;
  const groups = [...alone.map((beat) => [beat]), ...(alone.length < lines.length ? [lines.slice(alone.length)] : [])];
  return groups.map((beats) => {
    const text = beats.length > 1 ? `${beats.length} more script lines` : beats[0].kind === 'dialogue' ? beats[0].line : beatText(beats[0]);
    return (
      <div key={beats[0].id} className={cn('min-w-0', STAYS)} style={{ width }}>
        <button
          type="button"
          data-missing-line
          aria-label={`Add a shot for ${beats.length > 1 ? text : `“${text}”`}`}
          title={beats.map(beatText).join('\n')}
          onClick={() => void actions.addShot(scene, beats)}
          className={cn('w-full rounded-md', FOCUS, EMPTY)}
          style={{ aspectRatio: aspect }}
        >
          <span className="line-clamp-3 text-text-primary">{text}</span>
          <span>{beats.length > 1 ? 'have' : 'has'} no shot yet</span>
          <span className="mt-1 flex items-center gap-1 text-xs"><Plus className="size-3.5" aria-hidden="true" />Add a shot</span>
        </button>
      </div>
    );
  });
}
