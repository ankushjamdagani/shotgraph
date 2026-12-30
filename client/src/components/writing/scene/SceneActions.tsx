import { openSetCameras } from '../../../services/setCameras';
import { outdatedCamera } from '../sceneSteps';
import { MoreHorizontal, Square } from 'lucide-react';
import { useRef } from 'react';
import { Button } from '../../ui/button';
import { cn } from '../../ui/cn';
import type { SceneFlowEntry } from '../pipelineFlowModel';
import { cardJobs, jobLabel, runningWork, type SceneJob } from '../sceneJobs';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '../../ui/dropdown-menu';
import type { StageActions } from '../useStageActions';
import { MakeTakes } from './MakeTakes';

const MENU_BUTTON =
  'grid size-control shrink-0 place-items-center rounded-md text-text-primary transition-colors duration-fast hover:bg-hover focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus data-[state=open]:bg-hover';

type SceneProps = { scene: SceneFlowEntry; actions: StageActions };

function currentWork({ scene, actions }: SceneProps) {
  const n = scene.index + 1;
  const { approving } = actions;
  if (approving?.scene === scene.index) {
    return {
      label: `Approving ${approving.done + 1} of ${approving.total}…`,
      stop: { name: `Stop approving scene ${n}`, run: actions.stopApproving },
    };
  }
  if (scene.shots.some((shot) => shot.plan && actions.approvingFrames.has(shot.plan.id))) {
    return { label: 'Approving frames…' };
  }
  const work = scene.planning?.state === 'working' ? { kind: 'plan' as const, jobId: scene.planning.jobId } : runningWork(scene);
  const kind = work?.kind ?? actions.busy.get(scene.index);
  if (!kind) return;
  const jobId = work?.jobId;
  const [label, stop] = {
    plan: ['Planning the shots…', 'Stop planning the shots'],
    sets: [`Making the 3D set${work && 'set' in work && work.set ? ` of ${work.set}` : ''}…`, 'Stop making the 3D set'],
    cameras: ['Setting up…', 'Stop setting up the cameras'],
    frames: ['Making the frames…', 'Stop making the frames'],
    takes: ['Making the takes…', 'Stop making the takes'],
  }[kind];
  return { label, stop: jobId ? { name: `${stop} of scene ${n}`, run: () => void actions.stopJob(jobId) } : undefined };
}

/** These only lead to a shot, so they can be used while other work runs. */
const LEADS = new Set<SceneJob['kind']>(['describe', 'cover', 'check-cameras', 'pick-takes']);

function jobAction({ scene, actions }: SceneProps, job: SceneJob) {
  switch (job.kind) {
    case 'plan': return () => void actions.planShots([scene]);
    case 'describe': return () => actions.showGap(scene, 'shots');
    case 'cover': return () => actions.showGap(scene, 'shots', 'cover');
    case 'set-up-cameras': return () => void actions.setUpCameras(scene);
    case 'approve-cameras': return () => void actions.approveCameras(scene);
    case 'check-cameras': return () => {
      const placeId = scene.shots.find((shot) => outdatedCamera(shot) && shot.setChanged)?.setChanged;
      // The list knows which of them still fit and which do not.
      if (!placeId || !openSetCameras(placeId)) actions.showGap(scene, 'previs', 'check-cameras');
    };
    case 'make-frames': return () => void actions.makeFrames(scene);
    case 'approve-frames': return () => void actions.approveFrames(scene);
    case 'make-takes': return undefined;
    case 'pick-takes': return () => actions.showGap(scene, 'takes', 'pick-takes');
  }
}

const isDisabled = ({ scene, actions }: SceneProps, job: SceneJob) => {
  if (LEADS.has(job.kind)) return false;
  if (job.kind === 'approve-cameras' && actions.approving) return true;
  if (job.kind === 'approve-frames' && actions.approvingFrames.size) return true;
  return Boolean(currentWork({ scene, actions }));
};

/** The one job a scene asks for now, or the work that is running in it. */
export function SceneButton({ scene, actions, primary, onlyWork, className }: SceneProps & { primary: boolean; /** Its next job is in the menu, so this stands here only while something runs. */ onlyWork?: boolean; className?: string }) {
  const work = currentWork({ scene, actions });
  if (onlyWork && !work) return null;
  const first = work ? undefined : cardJobs(scene)[0];
  const title = first && jobLabel(first, scene);
  const button = (
    <Button size="sm" className={cn('min-w-0 shrink', className)} variant={primary ? 'primary' : 'secondary'}
      loading={Boolean(work)} disabled={first && isDisabled({ scene, actions }, first)} aria-label={title?.name} title={title?.name}
      onClick={first ? jobAction({ scene, actions }, first) : actions.reviewCut}>
      <span className="truncate">{work?.label ?? title?.label ?? 'Review the cut'}</span>
    </Button>
  );
  return (
    <>
      {first?.kind === 'make-takes' ? <MakeTakes scene={scene} actions={actions}>{button}</MakeTakes> : button}
      {work?.stop && (
        <button type="button" aria-label={work.stop.name} title={work.stop.name} onClick={work.stop.run} className={MENU_BUTTON}>
          <Square className="size-4" aria-hidden="true" />
        </button>
      )}
    </>
  );
}

export interface SceneTool { label: string; run: () => void }

/** Everything else that can be done to a scene, by name: its later jobs, then its tools. */
export function SceneMenu({ scene, actions, tools, all }: SceneProps & { tools: SceneTool[]; /** Its next job has no button of its own. */ all?: boolean }) {
  const name = `Tools for scene ${scene.index + 1}`;
  const working = Boolean(currentWork({ scene, actions }));
  const jobs = cardJobs(scene).slice(working || all ? 0 : 1).filter((job) => job.kind !== 'plan' || (all && !working && scene.shots.length > 0));
  const afterClose = useRef<(() => void) | undefined>(undefined);
  const menu = (review?: () => void) => (
    <DropdownMenu>
      <DropdownMenuTrigger data-scene-tools className={MENU_BUTTON} aria-label={name} title={name}>
        <MoreHorizontal className="size-[18px]" aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" onCloseAutoFocus={(event) => {
        // Hand focus from the menu to what was opened with it.
        if (!afterClose.current) return;
        event.preventDefault();
        afterClose.current();
        afterClose.current = undefined;
      }}>
        {jobs.map((job) => {
          const label = jobLabel(job, scene);
          const run = jobAction({ scene, actions }, job) ?? review;
          return (
            <DropdownMenuItem key={job.kind} aria-label={label.name} disabled={isDisabled({ scene, actions }, job)} onSelect={() => {
              if (job.kind === 'make-takes' || LEADS.has(job.kind)) afterClose.current = run;
              else run?.();
            }}>
              {label.label}
            </DropdownMenuItem>
          );
        })}
        {jobs.length > 0 && <DropdownMenuSeparator />}
        {tools.map((tool) => (
          <DropdownMenuItem key={tool.label} onSelect={() => { afterClose.current = tool.run; }}>{tool.label}</DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
  return jobs.some((job) => job.kind === 'make-takes')
    ? <MakeTakes scene={scene} actions={actions}>{menu}</MakeTakes>
    : menu();
}
