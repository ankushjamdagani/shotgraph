import { isValidElement, type ReactElement } from 'react';
import { approvedCameraOf, camerasHere, shotLocation } from '../../../../../server/src/domain/shotCameras';
import { MakeTakes } from './MakeTakes';
import { usableShotTakes } from '../../../../../server/src/domain/shotTakes';
import { Button } from '../../ui/button';
import type { SceneFlowEntry, SceneShotEntry } from '../pipelineFlowModel';
import { cameraToApprove, shotNow } from '../sceneSteps';
import type { StageActions } from '../useStageActions';
import { cn } from '../../ui/cn';
import { ON_PICTURE } from './onPicture';
import { PickMenu } from './PickMenu';

export interface ShotTool {
  /** What went wrong, with the ways on. */
  problem?: ReactElement;
  button?: ReactElement;
  /** There are several to choose from. */
  picks?: boolean;
}

const WAITS = 'border-[#f5a524]';
const MAKES = 'border-white/30';

/** What can be done to a shot from its card, and what went wrong there. Null when it is only opened. */
export function shotTools({ scene, shot, order, actions, onOpen, choose }: {
  scene: SceneFlowEntry;
  shot: SceneShotEntry;
  order: number;
  actions: StageActions;
  onOpen: () => void;
  /** Shows one of its cameras, to go through them on the card. */
  choose: (cameraId: string) => void;
}): ShotTool | null {
  const name = `shot ${order + 1} of scene ${scene.index + 1}`;
  if (!shot.plan) return null;
  const { plan } = shot;
  const error = actions.approvalError(scene, shot);
  const failed = shot.cameraJob?.state === 'failed' ? shot.cameraJob.error || 'The camera could not be set up.' : undefined;
  if (error || (failed && shot.bestLayer !== 'take')) {
    return { problem: (
      <ShotProblem
        reason={(error?.reason ?? failed)!}
        again={{
          name: `Try ${name} again`,
          onClick: () => void (error ? actions.approveCameras(scene, [plan.id], error.cameraId) : actions.setUpCameras(scene, [plan.id])),
        }}
        open={error ? { label: 'Adjust', name: `Adjust the camera of ${name}`, onClick: onOpen } : { label: 'Open', name: `Open ${name}`, onClick: onOpen }}
      />
    ) };
  }
  const refused = actions.frameError(shot);
  if (refused) {
    return { problem: <ShotProblem reason={refused.reason} open={{ label: 'Open', name: `Open ${name}`, onClick: onOpen }}
      again={{ name: `Approve the frame of ${name} ${refused.style ? 'anyway' : 'again'}`, label: refused.style ? 'Approve anyway' : undefined,
        onClick: () => void actions.approveFrames(scene, [plan.id], { anyway: refused.style }) }} /> };
  }
  const step = shotNow(shot);
  // The frame has a field for this.
  if (step === 'shots') return null;
  if (step === 'takes') return takeTools({ scene, shot, name, actions, onOpen });
  if (!cameraToApprove(shot)) return null;
  const { project } = actions;
  const previs = scene.previsNode;
  const cameras = previs ? camerasHere(previs.previsShots?.[plan.id], shotLocation(project, previs, plan.id)) : [];
  if (previs && cameras.length > 1 && !approvedCameraOf(project, previs, plan.id)) {
    return { picks: true, button: (
      <button type="button" aria-label={`Pick a camera for ${name}`} onClick={() => choose(cameras[0].id)} className={cn(ON_PICTURE, WAITS)}>Pick</button>
    ) };
  }
  const working = actions.approving?.planId === plan.id && actions.approving.scene === scene.index;
  return { button: (
    <button type="button" disabled={Boolean(actions.approving)} aria-label={`Approve the camera of ${name}`} onClick={() => void actions.approveCameras(scene, [plan.id])} className={cn(ON_PICTURE, WAITS)}>
      {working ? 'Approving…' : 'Approve'}
    </button>
  ) };
}

function takeTools({ scene, shot, name, actions, onOpen }: {
  scene: SceneFlowEntry; shot: SceneShotEntry; name: string; actions: StageActions; onOpen: () => void;
}): ShotTool | null {
  const planId = shot.plan!.id;
  const { project } = actions;
  if (shot.frameJob?.state === 'working' || shot.takeJob?.state === 'working' || shot.bestLayer === 'take') return null;
  if (shot.dots.take) {
    const takes = usableShotTakes(project, shot.shotNode?.id ?? '');
    return { picks: takes.length > 1, button: (
      <PickMenu projectId={project.id} name={`Pick a take for ${name}`}
        options={takes.map((take, i) => ({ id: take.id, label: `Take ${i + 1}`, mediaUrl: take.artifacts.mediaUrl!, video: true }))}
        onPick={(id) => void actions.pickTake(shot, id)} />
    ) };
  }
  const adjust = { label: 'Open', name: `Open ${name}`, onClick: onOpen };
  if (shot.takeJob) {
    return { problem: <ShotProblem reason={shot.takeJob.error || 'The take could not be made.'} open={adjust}
      again={<MakeTakes scene={scene} planId={planId} actions={actions}>
        <Button size="sm" variant="secondary" aria-label={`Make the take of ${name} again`}>Try again</Button>
      </MakeTakes>} /> };
  }
  if (shot.dots.keyframe) return null;
  if (shot.frameJob) {
    return { problem: <ShotProblem reason={shot.frameJob.error || 'The frame could not be made.'} open={adjust}
      again={{ name: `Make the frame of ${name} again`, onClick: () => void actions.makeFrames(scene, [planId]) }} /> };
  }
  if (shot.hasFrames) {
    const frames = shot.shotNode?.keyframes?.takes.filter((frame) => frame.kind === 'keyframe' && (frame.which ?? 'start') === 'start') ?? [];
    if (frames.length > 1) {
      return { picks: true, button: (
        <PickMenu projectId={project.id} name={`Pick a frame for ${name}`}
          options={frames.map((frame, i) => ({ id: frame.id, label: `Frame ${i + 1}`, mediaUrl: frame.mediaUrl, video: false }))}
          onPick={(id) => void actions.approveFrames(scene, [planId], { frameId: id })} />
      ) };
    }
    const working = actions.approvingFrames.has(planId);
    return { button: (
      <button type="button" disabled={actions.approvingFrames.size > 0} aria-label={`Approve the frame of ${name}`} onClick={() => void actions.approveFrames(scene, [planId])} className={cn(ON_PICTURE, WAITS)}>
        {working ? 'Approving…' : 'Approve'}
      </button>
    ) };
  }
  return { button: (
    <button type="button" aria-label={`Make a frame for ${name}`} onClick={() => void actions.makeFrames(scene, [planId])} className={cn(ON_PICTURE, MAKES)}>
      Make a frame
    </button>
  ) };
}

type Way = { label?: string; name: string; onClick: () => void };

function ShotProblem({ reason, again, open }: { reason: string; again: Way | ReactElement; open?: Way }) {
  return (
    <div role="alert" className="mb-1 flex w-full flex-col gap-1.5 rounded-md bg-surface/95 p-2 text-xs">
      <p className="line-clamp-5 text-warning" title={reason}>{reason}</p>
      <div className="flex flex-wrap gap-1.5">
        {isValidElement(again) ? again : (
          <Button size="sm" variant="secondary" aria-label={(again as Way).name} onClick={(again as Way).onClick}>
            {(again as Way).label ?? 'Try again'}
          </Button>
        )}
        {open && <Button size="sm" variant="ghost" aria-label={open.name} onClick={open.onClick}>{open.label}</Button>}
      </div>
    </div>
  );
}
