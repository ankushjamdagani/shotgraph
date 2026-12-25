import { Box, Image, ListPlus, Square, WandSparkles } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '../../ui/button';
import { cn } from '../../ui/cn';
import { CARD_ACTION } from '../sceneCard';
import type { SceneFlowEntry } from '../pipelineFlowModel';
import { sceneGap, sceneReach, type SceneStep } from '../sceneSteps';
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

/** What can be done with a whole scene in the step on screen. The first button ends the step. */
export function sceneActions({ scene, step, actions }: {
  scene: SceneFlowEntry;
  step: SceneStep;
  actions: StageActions;
}): CardParts {
  const n = scene.index + 1;
  if (step === 'previs') return previsActions(scene, actions);
  if (step === 'takes') return takesActions(scene, actions);
  const add = (
    <CardTool icon={<ListPlus className="size-4" aria-hidden="true" />}
      name={`Add a shot to scene ${n}`} onClick={() => void actions.addShot(scene)} />
  );
  if (scene.shots.length === 0) {
    const planning = scene.planning?.state === 'working' || actions.busy.has(scene.index);
    return {
      main: (
        <Button size="sm" className="mr-1" loading={planning} onClick={() => void actions.planShots([scene])}>
          {planning ? 'Planning the shots…' : scene.planning ? 'Try again' : 'Plan the shots'}
        </Button>
      ),
      tools: !planning && (
        <>
          <CardTool icon={<WandSparkles className="size-4" aria-hidden="true" />}
            name={`Direct the shots of scene ${n}`} onClick={() => actions.openShots(scene)} />
          {add}
        </>
      ),
    };
  }
  const gap = sceneGap(scene, 'shots');
  const working = scene.shots.some((shot) => shot.cameraJob?.state === 'working') || actions.busy.has(scene.index);
  const bare = scene.shots.some((shot) => shot.rehearsalState === 'none' && !shot.plan?.noCamera);
  const arrived = sceneReach(scene) !== 'shots';
  return {
    main: (
      <Button
        size="sm"
        className="mr-1"
        variant={gap || !bare ? 'secondary' : 'primary'}
        loading={working}
        onClick={() => {
          if (gap) return actions.showGap(scene, 'shots');
          if (bare) return void actions.setUpCameras(scene);
          actions.showScene(scene, 'previs');
        }}
      >
        {working ? 'Setting up…' : bare || !arrived ? 'Set up the cameras' : 'Go to Previs'}
      </Button>
    ),
    tools: (
      <>
        <CardTool icon={<WandSparkles className="size-4" aria-hidden="true" />}
          name={`Refine the shot list of scene ${n}`} onClick={() => actions.openShots(scene)} />
        {add}
      </>
    ),
  };
}

function previsActions(scene: SceneFlowEntry, actions: StageActions): CardParts {
  const n = scene.index + 1;
  const drafts = scene.shots.filter((shot) => shot.rehearsalState === 'draft' && shot.plan?.action.trim() && !shot.plan.noCamera);
  const bare = scene.shots.filter((shot) => shot.rehearsalState === 'none' && !shot.plan?.noCamera && shot.cameraJob?.state !== 'working');
  const { approving } = actions;
  const gap = sceneGap(scene, 'previs');
  const frameless = actions.frameless(scene);
  const making = actions.busy.has(scene.index) && !gap;
  if (approving?.scene === scene.index) {
    return {
      main: (
        <>
          <Button size="sm" className="mr-1" loading>
            Approving {approving.done + 1} of {approving.total}…
          </Button>
          <CardTool always icon={<Square className="size-4" aria-hidden="true" />}
            name={`Stop approving scene ${n}`} onClick={actions.stopApproving} />
        </>
      ),
    };
  }
  // A scene that is only planned starts here by getting its cameras.
  if (sceneReach(scene) === 'shots' && bare.length > 0) {
    return {
      main: (
        <Button size="sm" className="mr-1" loading={actions.busy.has(scene.index)} aria-label={`Set up the cameras of scene ${n}`}
          onClick={() => void actions.setUpCameras(scene)}>
          Set up the cameras
        </Button>
      ),
    };
  }
  return {
    main: (
      <>
        {drafts.length > 0 && (
          <Button size="sm" className="mr-1" disabled={Boolean(approving)} aria-label={`Approve all cameras of scene ${n}`}
            onClick={() => void actions.approveCameras(scene)}>
            Approve all
          </Button>
        )}
        <Button
          size="sm"
          className="mr-1"
          variant={gap || !frameless.length ? 'secondary' : 'primary'}
          loading={making}
          onClick={() => {
            if (gap) return actions.showGap(scene, 'previs');
            if (frameless.length) return void actions.makeFrames(scene);
            actions.showScene(scene, 'takes');
          }}
        >
          {frameless.length || sceneReach(scene) !== 'takes' ? 'Make the frames' : 'Go to Takes'}
        </Button>
      </>
    ),
    tools: bare.length > 0 && (
      <CardTool icon={<Box className="size-4" aria-hidden="true" />}
        name={`Set up the missing cameras of scene ${n}`} onClick={() => void actions.setUpCameras(scene)} />
    ),
  };
}

function takesActions(scene: SceneFlowEntry, actions: StageActions): CardParts {
  const n = scene.index + 1;
  const { shots } = scene;
  const frames = shots.find((shot) => shot.frameJob?.state === 'working')?.frameJob;
  const takes = shots.find((shot) => shot.takeJob?.state === 'working')?.takeJob;
  const job = frames ?? takes;
  if (job) {
    return {
      main: (
        <>
          <Button size="sm" className="mr-1" loading>{frames ? 'Making the frames…' : 'Making the takes…'}</Button>
          {job.jobId && (
            <CardTool always icon={<Square className="size-4" aria-hidden="true" />}
              name={`Stop making the ${frames ? 'frames' : 'takes'} of scene ${n}`} onClick={() => void actions.stopJob(job.jobId!)} />
          )}
        </>
      ),
    };
  }
  // Frames are made from settled cameras, so a scene without any goes back for them.
  if (sceneReach(scene) !== 'takes' && sceneGap(scene, 'previs')) {
    return {
      main: (
        <Button size="sm" className="mr-1" variant="secondary" aria-label={`Go to Previs for scene ${n}`} onClick={() => actions.showScene(scene, 'previs')}>
          Go to Previs
        </Button>
      ),
    };
  }
  const unapproved = shots.filter((shot) => shot.hasFrames && !shot.dots.keyframe && !shot.dots.take);
  const ready = shots.filter((shot) => shot.dots.keyframe && !shot.dots.take);
  const missing = actions.frameless(scene).length;
  const idle = !unapproved.length && !ready.length;
  return {
    main: (
      <>
        {unapproved.length > 0 && (
          <Button size="sm" className="mr-1" loading={actions.approvingFrames.size > 0} aria-label={`Approve the frames of scene ${n}`}
            onClick={() => void actions.approveFrames(scene)}>
            Approve {unapproved.length === 1 ? 'frame' : 'frames'}
          </Button>
        )}
        {ready.length > 0 && (
          <MakeTakes scene={scene} actions={actions}>
            <Button size="sm" className="mr-1" variant={unapproved.length ? 'secondary' : 'primary'} loading={actions.busy.has(scene.index)}
              aria-label={`Make takes for scene ${n}`}>
              Make takes
            </Button>
          </MakeTakes>
        )}
        {idle && (
          <Button size="sm" className="mr-1" variant={actions.filmFinished ? 'primary' : 'secondary'} onClick={actions.reviewCut}>
            Review the cut
          </Button>
        )}
      </>
    ),
    tools: missing > 0 && (
      <CardTool icon={<Image className="size-4" aria-hidden="true" />}
        name={`Make the missing frames of scene ${n}`} onClick={() => void actions.makeFrames(scene)} />
    ),
  };
}
