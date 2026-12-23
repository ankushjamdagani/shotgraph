import { Check, Image, PenLine, TriangleAlert } from 'lucide-react';
import { usableShotTakes } from '../../../../../server/src/domain/shotTakes';
import { Button } from '../../ui/button';
import { cn } from '../../ui/cn';
import type { SceneFlowEntry, SceneShotEntry } from '../pipelineFlowModel';
import { cameraSettled, type SceneStep } from '../sceneSteps';
import type { StageActions } from '../useStageActions';
import { PickMenu } from './PickMenu';

/** In a frame too narrow for words, a button is only its icon. */
const NARROW = 'group-data-[narrow]/tools:w-7 group-data-[narrow]/tools:px-0';

/** What can be done to a shot from its frame in this step, and what went wrong there. Null when it is only opened. */
export function shotTools({ scene, shot, order, step, actions, onOpen }: {
  scene: SceneFlowEntry;
  shot: SceneShotEntry;
  order: number;
  step: SceneStep;
  actions: StageActions;
  onOpen: () => void;
}) {
  const name = `shot ${order + 1} of scene ${scene.index + 1}`;
  if (!shot.plan) return null;
  if (step === 'shots') {
    // A wide frame has a field for this.
    return shot.plan.action.trim() ? null : (
      <Button size="sm" variant="secondary" className={cn(NARROW, 'hidden group-data-[narrow]/tools:inline-flex')}
        aria-label={`Describe ${name}`} title={`Describe ${name}`} onClick={onOpen}>
        <PenLine aria-hidden="true" />
      </Button>
    );
  }
  if (step === 'takes') return takeTools({ scene, shot, name, actions, onOpen });
  const { plan } = shot;
  const error = actions.approvalError(scene, shot);
  const failed = shot.cameraJob?.state === 'failed' ? shot.cameraJob.error || 'The camera could not be set up.' : undefined;
  if (error || failed) {
    return (
      <ShotProblem
        reason={(error ?? failed)!}
        again={{
          name: `Try ${name} again`,
          onClick: () => void (error ? actions.approveCameras(scene, [plan.id]) : actions.setUpCameras(scene, [plan.id])),
        }}
        open={error ? { label: 'Adjust', name: `Adjust the camera of ${name}`, onClick: onOpen } : undefined}
      />
    );
  }
  if (shot.rehearsalState !== 'draft' || plan.noCamera || !plan.action.trim()) return null;
  const working = actions.approving?.planId === plan.id && actions.approving.scene === scene.index;
  return (
    <Button
      size="sm"
      variant="secondary"
      loading={working}
      disabled={Boolean(actions.approving)}
      className={NARROW}
      aria-label={`Approve the camera of ${name}`}
      onClick={() => void actions.approveCameras(scene, [plan.id])}
    >
      {!working && <Check aria-hidden="true" />}
      <span className="group-data-[narrow]/tools:hidden">Approve</span>
    </Button>
  );
}

function takeTools({ scene, shot, name, actions, onOpen }: {
  scene: SceneFlowEntry; shot: SceneShotEntry; name: string; actions: StageActions; onOpen: () => void;
}) {
  const planId = shot.plan!.id;
  const { project } = actions;
  if (shot.frameJob?.state === 'working' || shot.takeJob?.state === 'working' || shot.bestLayer === 'take') return null;
  if (shot.dots.take) {
    const takes = usableShotTakes(project, shot.shotNode?.id ?? '');
    return (
      <PickMenu projectId={project.id} label="Pick a take" name={`Pick a take for ${name}`} className={NARROW}
        options={takes.map((take, i) => ({ id: take.id, label: `Take ${i + 1}`, mediaUrl: take.artifacts.mediaUrl!, video: true }))}
        onPick={(id) => void actions.pickTake(shot, id)} />
    );
  }
  const adjust = { label: 'Open', name: `Open ${name}`, onClick: onOpen };
  if (shot.takeJob) {
    return <ShotProblem reason={shot.takeJob.error || 'The take could not be made.'} open={adjust}
      again={{ name: `Make the take of ${name} again`, onClick: () => void actions.makeTakes(scene, [planId]) }} />;
  }
  if (shot.dots.keyframe) return null;
  const refused = actions.frameError(shot);
  if (refused) {
    return <ShotProblem reason={refused} open={adjust}
      again={{ name: `Approve the frame of ${name} again`, onClick: () => void actions.approveFrames(scene, [planId]) }} />;
  }
  if (shot.frameJob) {
    return <ShotProblem reason={shot.frameJob.error || 'The frame could not be made.'} open={adjust}
      again={{ name: `Make the frame of ${name} again`, onClick: () => void actions.makeFrames(scene, [planId]) }} />;
  }
  if (shot.hasFrames) {
    const frames = shot.shotNode?.keyframes?.takes.filter((frame) => frame.kind === 'keyframe' && (frame.which ?? 'start') === 'start') ?? [];
    if (frames.length > 1) {
      return (
        <PickMenu projectId={project.id} label="Pick a frame" name={`Pick a frame for ${name}`} className={NARROW}
          options={frames.map((frame, i) => ({ id: frame.id, label: `Frame ${i + 1}`, mediaUrl: frame.mediaUrl, video: false }))}
          onPick={(id) => void actions.approveFrames(scene, [planId], id)} />
      );
    }
    const working = actions.approvingFrames.has(planId);
    return (
      <Button size="sm" variant="secondary" loading={working} disabled={actions.approvingFrames.size > 0} className={NARROW}
        aria-label={`Approve the frame of ${name}`} onClick={() => void actions.approveFrames(scene, [planId])}>
        {!working && <Check aria-hidden="true" />}
        <span className="group-data-[narrow]/tools:hidden">Approve</span>
      </Button>
    );
  }
  if (!cameraSettled(shot)) return null;
  return (
    <Button size="sm" variant="secondary" className={NARROW} aria-label={`Make a frame for ${name}`}
      onClick={() => void actions.makeFrames(scene, [planId])}>
      <Image aria-hidden="true" />
      <span className="group-data-[narrow]/tools:hidden">Make a frame</span>
    </Button>
  );
}

function ShotProblem({ reason, again, open }: {
  reason: string;
  again: { name: string; onClick: () => void };
  open?: { label: string; name: string; onClick: () => void };
}) {
  const main = open ?? again;
  return (
    <>
    <Button size="sm" variant="secondary" className={cn(NARROW, 'hidden text-warning group-data-[narrow]/tools:inline-flex')}
      aria-label={`${main.name}. ${reason}`} title={reason} onClick={main.onClick}>
      <TriangleAlert aria-hidden="true" />
    </Button>
    <div role="alert" className="flex w-full flex-col gap-1.5 rounded-md bg-surface/95 p-2 text-xs group-data-[narrow]/tools:hidden">
      <p className="line-clamp-3 text-warning" title={reason}>{reason}</p>
      <div className="flex flex-wrap gap-1.5">
        <Button size="sm" variant="secondary" aria-label={again.name} onClick={again.onClick}>Try again</Button>
        {open && <Button size="sm" variant="ghost" aria-label={open.name} onClick={open.onClick}>{open.label}</Button>}
      </div>
    </div>
    </>
  );
}
