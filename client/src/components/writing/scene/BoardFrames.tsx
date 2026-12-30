import { useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Loader2, MessageSquareQuote, Play, Plus, Volume2 } from 'lucide-react';
import type { ScriptBeat } from '../../../../../server/src/domain/screenplay';
import type { FilmProject } from '../../../types';
import { resolveMediaPreviewSrc } from '../../../utils/storyboardPreview';
import { cn } from '../../ui/cn';
import { TakePill } from '../../variants/BranchPill';
import { DescribeShot } from '../DescribeShot';
import { workingFrame, type SceneFlowEntry, type SceneShotEntry } from '../pipelineFlowModel';
import { sceneJobs } from '../sceneJobs';
import { shotMarks } from '../sceneSteps';
import { ShotPicture } from '../ShotFrame';
import { StageBars } from '../StageBars';
import { STAGE_NAME, STAGES, type ShotStage } from '../shotStages';
import { shotStatus } from '../shotStatus';
import { shotVersions, stageSeen } from '../shotVersions';
import { useCameraStill } from '../useDraftStills';
import type { StageActions } from '../useStageActions';
import { CardPlayer } from './CardPlayer';
import { ON_PICTURE } from './onPicture';
import { shotTools } from './ShotActions';

const FOCUS = 'focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-focus';
const EMPTY = 'group flex flex-col items-center justify-center gap-1 overflow-hidden border border-dashed border-control px-4 text-center text-sm text-text-muted hover:border-text-muted hover:text-text-primary';

const isHeard = (beat: ScriptBeat) => beat.kind === 'dialogue' || beat.kind === 'cue';
const beatText = (beat: ScriptBeat): string =>
  beat.kind === 'dialogue' ? `${beat.speaker}: ${beat.line}` : beat.kind === 'cue' || beat.kind === 'action' ? beat.description : '';

const CHIP = 'bg-[rgb(9_8_7/.82)] text-white';
/**
 * Controls wait until the card is pointed at (`data-on`) or used from the keyboard. A finger cannot point, so there they
 * stay. Pointing straight at the card's button leaves the card as it is, or the button would move away from the click.
 */
const ON_POINT = 'opacity-0 transition-opacity duration-fast group-data-[on]/shot:opacity-100 group-has-[:focus-visible]/shot:opacity-100 group-has-[[aria-expanded=true]]/shot:opacity-100 [@media(hover:none)]:opacity-100 motion-reduce:transition-none';
/** Out of the way of what lies under it, too. */
const HIDDEN = 'invisible group-data-[on]/shot:visible group-has-[:focus-visible]/shot:visible group-has-[[aria-expanded=true]]/shot:visible [@media(hover:none)]:visible';
const AT_REST = 'transition-opacity duration-fast group-data-[on]/shot:opacity-0 group-has-[:focus-visible]/shot:opacity-0 group-has-[[aria-expanded=true]]/shot:opacity-0 [@media(hover:none)]:opacity-0 motion-reduce:transition-none';
const STEP = 'grid h-7 w-[26px] shrink-0 place-items-center rounded-md hover:bg-white/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white max-sm:size-11';

export function ShotCard({ project, scene, shot, order, aspect, draftStill, dimmed, playing, actions, onOpen, onPlay, onPlayed, onUpdateProject }: {
  project: FilmProject;
  scene: SceneFlowEntry;
  shot: SceneShotEntry;
  /** Its position within the scene. */
  order: number;
  aspect: number;
  /** Its camera as it is set up now, while nobody has approved it. */
  draftStill?: string;
  dimmed: boolean;
  /** It plays now, by itself or as part of its scene. */
  playing: boolean;
  actions: StageActions;
  /** Without a stage it opens on what is next. */
  onOpen: (from: HTMLElement | null, stage?: ShotStage) => void;
  onPlay: () => void;
  /** It came to its end, or was stopped. */
  onPlayed: (ended: boolean) => void;
  onUpdateProject: (project: FilmProject) => void;
}) {
  const [editing, setEditing] = useState(false);
  /** The version somebody went to on the card. Without one it shows how far the shot is. */
  const [view, setView] = useState<{ stage: ShotStage; id: string }>();
  const [peek, setPeek] = useState<ShotStage>();
  const [on, setOn] = useState(false);
  const picture = useRef<HTMLSpanElement>(null);
  const { plan } = shot;
  const name = `shot ${order + 1} of scene ${scene.index + 1}`;
  const progress = shotStatus(shot);
  const heard = shot.beats.filter(isHeard);
  const marks = shotMarks(shot);
  const summary = [
    marks.described ? 'Described' : 'Description missing',
    marks.camera ? 'camera ready' : 'camera missing',
    marks.take ? 'take ready' : 'take missing',
  ];
  const versions = useMemo(() => shotVersions(project, scene, shot), [project, scene, shot]);
  const rest = stageSeen(versions);
  const viewed = view && versions[view.stage].all.some((version) => version.id === view.id) ? view : undefined;
  const stage = viewed?.stage ?? rest;
  const list = stage && versions[stage];
  const at = list ? (viewed ? list.all.findIndex((version) => version.id === viewed.id) : list.at) : 0;
  const version = list?.all[at];

  // What is pointed at in the row of stages shows for as long as it is pointed at.
  const seen = peek && peek !== stage ? { stage: peek, version: versions[peek].all[versions[peek].at] } : viewed && version ? { stage: viewed.stage, version } : undefined;
  const still = useCameraStill(project, scene.sceneNode, scene.previsNode, plan, seen?.stage === 'camera' && !seen.version?.picture ? seen.version?.id : undefined);
  // A frame awaiting approval precedes the camera, but the cut still uses the approved picture.
  const waitingFrame = shot.hasFrames && shot.bestLayer !== 'take' && shot.bestLayer !== 'keyframe'
    ? workingFrame(shot.shotNode)?.mediaUrl : undefined;
  const resting = waitingFrame ? { previewPath: waitingFrame }
    : draftStill && (shot.bestLayer === 'sketch' || shot.bestLayer === 'slate') ? { diagramUrl: draftStill } : shot;
  const shown = seen ? { previewPath: seen.version?.picture, diagramUrl: still ?? undefined } : resting;

  const tool = shotTools({ scene, shot, order, actions, onOpen: () => onOpen(null), choose: (id) => setView({ stage: 'camera', id }) });
  const describing = plan && (editing || !plan.action.trim());
  const picking = !viewed && Boolean(tool?.picks);
  const halves = picking && !peek && stage !== 'camera' && list && list.all.length > 1 ? list.all.slice(0, 2) : undefined;
  const Heard = heard[0]?.kind === 'dialogue' ? MessageSquareQuote : Volume2;
  const stageName = stage && STAGE_NAME[stage];
  const working = shot.status.state === 'running' || progress.kind === 'working';

  // What the card shows is what plays.
  const move = versions.camera.all.find(({ id }) => id === versions.camera.chosen);
  const play = viewed?.stage === 'take' || (!viewed && rest === 'take') ? { version, label: `Take ${version?.number}` }
    : { version: viewed?.stage === 'camera' ? version : move, label: 'Camera move' };
  const clip = resolveMediaPreviewSrc(project.id, play.version?.clip);

  const step = (by: -1 | 1) => {
    const to = list?.all[picking ? 0 : at + by];
    if (stage && to) setView({ stage, id: to.id });
  };
  const use = async () => {
    if (!viewed || !version || !plan) return;
    if (viewed.stage === 'camera') await actions.approveCameras(scene, [plan.id], version.id);
    else if (viewed.stage === 'frame') await actions.approveFrames(scene, [plan.id], { frameId: version.id });
    else await actions.pickTake(shot, version.id);
    setView(undefined);
  };
  const using = viewed?.stage === 'camera' ? actions.approving?.planId === plan?.id && actions.approving?.scene === scene.index
    : viewed?.stage === 'frame' && actions.approvingFrames.has(plan?.id ?? '');
  const useLabel = viewed && version && version.id !== list?.chosen
    ? `${viewed.stage === 'take' ? 'Use' : 'Approve'} ${viewed.stage} ${version.number}` : undefined;
  const last = list !== undefined && !picking && at >= list.all.length - 1;

  return (
    <div
      className={cn('group/shot relative w-full [container-type:inline-size] overflow-hidden rounded-md bg-black text-white transition-opacity duration-normal', // Room for the words that describe it, and for buttons the size of a finger, on a picture as low as a wide film's.
        describing ? 'min-h-[176px]' : '[@media(hover:none)]:min-h-[168px]', dimmed && 'opacity-25')}
      style={{ aspectRatio: aspect }}
      data-shot-card
      data-on={on || undefined}
      onPointerMove={(event) => { if (!on && event.pointerType === 'mouse' && !(event.target as Element).closest('[data-card-tool]')) setOn(true); }}
      onPointerLeave={() => { setOn(false); setPeek(undefined); }}
    >
      <div inert={playing} className="contents">
      <button
        type="button"
        aria-label={`Open shot ${order + 1}, ${shot.label}. ${progress.label}. ${summary.join(', ')}`}
        title={[`${shot.label} (${shot.durationSec.toFixed(1)}s). ${progress.label}`, ...heard.map(beatText)].join('\n')}
        onClick={() => onOpen(picture.current, viewed?.stage)}
        className="absolute inset-0 size-full rounded-md text-left focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white"
      >
        <span ref={picture} data-shot-frame={plan?.id ?? shot.id} className="absolute inset-0 block overflow-hidden rounded-md bg-black">
          {halves ? halves.map(({ id, picture: half }, i) => (
            <span key={id} className={cn('absolute inset-y-0 w-1/2 overflow-hidden', i ? 'right-0 border-l-2 border-black' : 'left-0')}>
              <ShotPicture project={project} shot={{ previewPath: half }} className="absolute inset-0 size-full object-cover" />
            </span>
          )) : <ShotPicture project={project} shot={shown} className="absolute inset-0 size-full bg-black object-cover" />}
          {seen?.stage === 'camera' && !seen.version?.picture && still === undefined && <Loader2 aria-hidden="true" className="absolute left-1/2 top-1/3 size-5 -translate-x-1/2 animate-spin motion-reduce:animate-none" />}
          {seen?.stage === 'camera' && !seen.version?.picture && still === null && <span className="absolute inset-x-3 top-1/3 text-center text-xs">Its picture could not be drawn.</span>}
        </span>
      </button>
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 z-[4] rounded-[inherit] ring-1 ring-inset ring-white/15" />

      {progress.tone === 'warning' && !playing && !viewed && (
        <span className={cn('pointer-events-none absolute left-2 top-2 max-w-[55%] truncate rounded px-1.5 text-xs font-semibold leading-5 text-[#f5a524]', CHIP, (clip || (list && list.all.length > 1)) && AT_REST)}>{progress.label}</span>
      )}
      {clip && (
        <button type="button" data-card-play aria-label={`Play ${name}`} onClick={onPlay} className={cn('absolute left-2 top-2 z-[3] grid size-7 place-items-center rounded-full hover:bg-black focus-visible:outline focus-visible:outline-2 focus-visible:outline-white max-sm:size-11', CHIP, ON_POINT)}>
          <Play aria-hidden="true" className="ml-px size-3 fill-current" />
        </button>
      )}
      {list && stage && list.all.length > 1 && !viewed && (
        <span aria-hidden="true" className={cn('pointer-events-none absolute right-2 top-2 rounded-[5px] px-[7px] text-xs font-semibold leading-5', CHIP, AT_REST)}>
          {list.all.length} {stage}s
        </span>
      )}
      {list && stage && (list.all.length > 1 || stage === 'take') && (
        <div role="group" aria-label={`${stageName}s of ${name}`} className={cn('absolute right-2 top-2 z-[3] flex items-center rounded-md text-xs font-semibold', clip ? 'max-w-[calc(100%-52px)]' : 'max-w-[calc(100%-16px)]', CHIP, viewed ? undefined : ON_POINT)}>
          {!picking && list.all.length > 1 && (
            <button type="button" aria-label={`Previous ${stage} of ${name}`} aria-disabled={at === 0} onClick={() => step(-1)} className={cn(STEP, at === 0 && 'opacity-30')}><ChevronLeft aria-hidden="true" className="size-3.5" /></button>
          )}
          {stage === 'take' && (!viewed || viewed.id === list.chosen) && shot.shotNode ? (
            <TakePill project={project} shot={shot.shotNode} of={name} onUpdateProject={onUpdateProject} onMakeTake={() => onOpen(null, 'take')}
              className="h-7 min-w-0 border-0 bg-transparent text-white hover:bg-white/20 [&_*]:text-white" />
          ) : (
            <span aria-live="polite" className={cn('truncate px-1 leading-7', picking && 'pl-2.5')}>
              {picking ? `${list.all.length} ${stage}s` : <>{stageName} {version?.number}<span className="font-medium text-white/70"> of {list.all.length}</span></>}
            </span>
          )}
          {last && stage !== 'camera' ? (
            <button type="button" aria-label={`New ${stage} for ${name}`} title={`New ${stage}`} onClick={() => onOpen(null, stage)} className={STEP}><Plus aria-hidden="true" className="size-3.5" /></button>
          ) : list.all.length > 1 && (
            <button type="button" aria-label={`Next ${stage} of ${name}`} aria-disabled={last} onClick={() => step(1)} className={cn(STEP, last && 'opacity-30')}><ChevronRight aria-hidden="true" className="size-3.5" /></button>
          )}
        </div>
      )}

      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[2] bg-[linear-gradient(0deg,rgb(9_8_7/.95)_45%,rgb(9_8_7/0))] pb-[9px] pl-3 pr-2.5 pt-8 [&_:is(button,a,textarea,[role=alert])]:pointer-events-auto">
        {tool?.problem}
        {describing && (
          <div data-describe={plan.id} className="mb-1.5 h-[60px] w-full">
            <DescribeShot
              label={`Describe ${name}`}
              action={plan.action}
              onSave={(text) => actions.describe(scene, plan.id, text)}
              onEditing={setEditing}
            />
          </div>
        )}
        <div className={cn('flex min-h-[26px] items-center gap-2 text-xs font-semibold', (useLabel || tool?.button) && '[@container_(max-width:210px)]:flex-wrap')}>
          <span className="tabular-nums text-[#cfcac4]">{order + 1}</span>
          <span className="min-w-0 truncate" title={shot.label}>{shot.label}</span>
          {heard[0] && <Heard className="size-3.5 shrink-0 text-white/60" aria-hidden="true" />}
          <span data-card-tool={useLabel || tool?.button ? '' : undefined} className={cn('ml-auto flex shrink-0 items-center', (useLabel || tool?.button) && '[@container_(max-width:210px)]:ml-0 [@container_(max-width:210px)]:basis-full')}>
            {useLabel ? (
              <button type="button" aria-label={`${useLabel} of ${name}`} disabled={using || Boolean(actions.approving) || actions.approvingFrames.size > 0} onClick={() => void use()} className={cn(ON_PICTURE, 'border-white/30')}>
                {using ? 'Approving…' : useLabel}
              </button>
            ) : tool?.button ? tool.button : working ? (
              <span className="flex items-center gap-1.5 font-medium text-white/80"><Loader2 className="size-3 animate-spin motion-reduce:animate-none" aria-hidden="true" />{progress.label}</span>
            ) : <span className="font-mono font-medium text-[#b9b5b0]">{Number(shot.durationSec.toFixed(1))}s</span>}
          </span>
        </div>
        <div className="relative mt-[7px] h-[3px] transition-[height] duration-fast group-data-[on]/shot:h-7 group-has-[:focus-visible]/shot:h-7 group-has-[[aria-expanded=true]]/shot:h-7 [@media(hover:none)]:h-7 max-sm:[@media(hover:none)]:h-11 motion-reduce:transition-none">
          <StageBars shot={shot} className={cn('absolute inset-x-0 bottom-0', AT_REST)} />
          <div role="group" aria-label={`Stages of ${name}`} className={cn('absolute -bottom-[3px] -left-1 -right-0.5 flex gap-0.5 overflow-hidden rounded-[7px] p-0.5', CHIP, ON_POINT, HIDDEN)}>
            {STAGES.map((item) => {
              const some = versions[item].all.length > 0;
              return (
                <button
                  key={item}
                  type="button"
                  aria-label={`See the ${item} of ${name}`}
                  aria-pressed={some && stage === item}
                  aria-disabled={!some || undefined}
                  title={some ? undefined : `No ${item} yet`}
                  onPointerEnter={(event) => { if (some && event.pointerType === 'mouse') setPeek(item); }}
                  onPointerLeave={() => setPeek(undefined)}
                  onClick={() => {
                    const { all, at: first } = versions[item];
                    // Pressed again, the card goes back to how far the shot is.
                    if (some) setView(viewed?.stage === item ? undefined : { stage: item, id: all[first].id });
                  }}
                  className={cn('h-7 min-w-0 flex-1 truncate rounded-[5px] text-xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white max-sm:h-11',
                    some ? 'hover:bg-white/20' : 'cursor-default font-medium text-white/50', some && (peek ?? stage) === item && 'bg-white/20')}
                >
                  {STAGE_NAME[item]}
                </button>
              );
            })}
          </div>
        </div>
      </div>
      </div>
      {playing && <CardPlayer key={clip} src={clip} seconds={shot.durationSec} label={clip ? play.label : rest ? STAGE_NAME[rest] : 'Plan'} name={name} onEnd={() => onPlayed(true)} onStop={() => onPlayed(false)} />}
    </div>
  );
}

/** A scene nobody has planned keeps one empty frame to plan from. */
export function PlanCard({ scene, aspect, onPlan }: { scene: SceneFlowEntry; aspect: number; onPlan: () => void }) {
  const { planning } = scene;
  const working = planning?.state === 'working';
  return (
    <div className="relative w-full" style={{ aspectRatio: aspect }}>
      <button
        type="button"
        disabled={working}
        onClick={onPlan}
        aria-label={working ? `Planning the shots for scene ${scene.index + 1}` : `Plan the shots for scene ${scene.index + 1}`}
        title={planning?.error}
        className={cn('absolute inset-0 size-full rounded-md', FOCUS, EMPTY)}
      >
        {planning?.error && <span className="line-clamp-2 text-warning">{planning.error}</span>}
        <span className="flex max-w-full items-center gap-1.5">
          {working ? <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden="true" /> : <Plus className="size-4 shrink-0" aria-hidden="true" />}
          <span className="line-clamp-2">{working ? 'Planning the shots…' : planning ? 'Try again' : 'Plan the shots'}</span>
        </span>
      </button>
    </div>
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
      <div key={beats[0].id} className="min-w-0" style={{ width }}>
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
