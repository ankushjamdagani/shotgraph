import { ListPlus, MoreHorizontal, Square, WandSparkles } from 'lucide-react';
import { useRef, type ReactNode } from 'react';
import { Button } from '../../ui/button';
import { cn } from '../../ui/cn';
import { CARD_ACTION } from '../sceneCard';
import type { SceneFlowEntry } from '../pipelineFlowModel';
import { cardJobs, jobLabel, runningWork, type SceneJob } from '../sceneJobs';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../../ui/dropdown-menu';
import type { StageActions } from '../useStageActions';
import { MakeTakes } from './MakeTakes';

/** One of a card's smaller actions. */
export function CardTool({ icon, name, onClick, always }: {
  icon: ReactNode;
  /** What it is called to a screen reader, and as a tooltip. */
  name: string;
  onClick: () => void;
  /** It cannot wait for the card to be pointed at: it stops work that is running. */
  always?: boolean;
}) {
  return (
    <button type="button" aria-label={name} title={name} onClick={onClick} className={cn(CARD_ACTION, !always && 'card-tool')}>
      {icon}
    </button>
  );
}

/**
 * The tools that wait until the card is pointed at. In a closed card they lie over the end of the faces' row, so the
 * buttons keep their place and none is cut off by the card's height.
 */
export function CardTools({ over, children }: { over: boolean; children: ReactNode }) {
  return (
    <div data-card-tools className={cn('flex items-center', over && 'absolute bottom-full right-2 rounded-md bg-[var(--project-body-background)] group-hover/card:bg-surface')}>
      {children}
    </div>
  );
}

export interface CardParts { main: ReactNode; tools?: ReactNode }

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
    case 'check-cameras': return () => actions.showGap(scene, 'previs', 'check-cameras');
    case 'make-frames': return () => void actions.makeFrames(scene);
    case 'approve-frames': return () => void actions.approveFrames(scene);
    case 'make-takes': return undefined;
    case 'pick-takes': return () => actions.showGap(scene, 'takes', 'pick-takes');
  }
}

function MoreJobs({ scene, actions, jobs, disabled }: SceneProps & {
  jobs: SceneJob[];
  disabled: (job: SceneJob) => boolean;
}) {
  const name = `More to do in scene ${scene.index + 1}`;
  const afterClose = useRef<(() => void) | undefined>(undefined);
  const menu = (review?: () => void) => (
    <DropdownMenu>
      <DropdownMenuTrigger className={CARD_ACTION} aria-label={name} title={name}>
        <MoreHorizontal className="size-4" aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" onCloseAutoFocus={(event) => {
        // Hand focus from the menu to the cost review or the selected gap.
        if (!afterClose.current) return;
        event.preventDefault();
        afterClose.current();
        afterClose.current = undefined;
      }}>
        {jobs.map((job) => {
          const label = jobLabel(job, scene);
          const run = jobAction({ scene, actions }, job) ?? review;
          return (
            <DropdownMenuItem key={job.kind} aria-label={label.name} disabled={disabled(job)} onSelect={() => {
              if (job.kind === 'make-takes' || LEADS.has(job.kind)) {
                afterClose.current = run;
              } else run?.();
            }}>
              {label.label}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
  return jobs.some((job) => job.kind === 'make-takes')
    ? <MakeTakes scene={scene} actions={actions}>{menu}</MakeTakes>
    : menu();
}

export function sceneActions({ scene, actions, primary }: SceneProps & { primary: boolean }): CardParts {
  const n = scene.index + 1;
  const jobs = cardJobs(scene);
  const work = currentWork({ scene, actions });
  const first = work ? undefined : jobs[0];
  const more = first ? jobs.slice(1) : jobs.filter((job) => job.kind !== 'plan');
  const disabled = (job: SceneJob) => {
    if (LEADS.has(job.kind)) return false;
    if (job.kind === 'approve-cameras' && actions.approving) return true;
    if (job.kind === 'approve-frames' && actions.approvingFrames.size) return true;
    return Boolean(work);
  };
  const title = first && jobLabel(first, scene);
  const button = (
    <Button size="sm" className="min-w-0 shrink" variant={primary ? 'primary' : 'secondary'}
      loading={Boolean(work)} disabled={first && disabled(first)} aria-label={title?.name} title={title?.name}
      onClick={first ? jobAction({ scene, actions }, first) : actions.reviewCut}>
      <span className="truncate">{work?.label ?? title?.label ?? 'Review the cut'}</span>
    </Button>
  );
  return {
    main: (
      <div className="flex min-w-0 max-w-full items-center gap-0.5">
        {first?.kind === 'make-takes' ? <MakeTakes scene={scene} actions={actions}>{button}</MakeTakes> : button}
        {work?.stop && <CardTool always icon={<Square className="size-4" aria-hidden="true" />}
          name={work.stop.name} onClick={work.stop.run} />}
        {more.length > 0 && <MoreJobs scene={scene} actions={actions} jobs={more} disabled={disabled} />}
      </div>
    ),
    tools: (
      <>
        <CardTool icon={<WandSparkles className="size-4" aria-hidden="true" />}
          name={`${scene.shots.length ? 'Refine the shot list' : 'Direct the shots'} of scene ${n}`} onClick={() => actions.openShots(scene)} />
        <CardTool icon={<ListPlus className="size-4" aria-hidden="true" />}
          name={`Add a shot to scene ${n}`} onClick={() => void actions.addShot(scene)} />
      </>
    ),
  };
}
