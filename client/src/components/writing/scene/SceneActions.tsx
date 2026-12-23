import { Box, ListPlus, Square, WandSparkles } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '../../ui/button';
import { CARD_ACTION } from '../sceneCard';
import type { SceneFlowEntry } from '../pipelineFlowModel';
import { sceneGap, sceneReach, type SceneStep } from '../sceneSteps';
import type { StageActions } from '../useStageActions';

/** One of a card's smaller actions: named in full where the card is wide, otherwise an icon. */
export function CardTool({ icon, label, name, wide, onClick }: {
  icon: ReactNode;
  label: string;
  /** What it is called to a screen reader, and as a tooltip. */
  name: string;
  wide: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" aria-label={name} title={name} onClick={onClick} className={CARD_ACTION}>
      {wide ? label : icon}
    </button>
  );
}

/** What can be done with a whole scene in the step on screen. The first button ends the step. */
export function SceneActions({ scene, step, wide, actions }: {
  scene: SceneFlowEntry;
  step: SceneStep;
  wide: boolean;
  actions: StageActions;
}) {
  const n = scene.index + 1;
  if (step === 'previs') return <PrevisActions scene={scene} wide={wide} actions={actions} />;
  if (step !== 'shots') return null;
  const add = (
    <CardTool wide={wide} icon={<ListPlus className="size-4" aria-hidden="true" />} label="Add a shot"
      name={`Add a shot to scene ${n}`} onClick={() => void actions.addShot(scene)} />
  );
  if (scene.shots.length === 0) {
    const planning = scene.planning?.state === 'working' || actions.busy.has(scene.index);
    return (
      <>
        <Button size="sm" className="mr-1" loading={planning} onClick={() => void actions.planShots([scene])}>
          {planning ? 'Planning the shots…' : scene.planning ? 'Try again' : 'Plan the shots'}
        </Button>
        {!planning && add}
      </>
    );
  }
  const gap = sceneGap(scene, 'shots');
  const working = scene.shots.some((shot) => shot.cameraJob?.state === 'working') || actions.busy.has(scene.index);
  const bare = scene.shots.some((shot) => shot.rehearsalState === 'none' && !shot.plan?.noCamera);
  const arrived = sceneReach(scene) !== 'shots';
  return (
    <>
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
      <CardTool wide={wide} icon={<WandSparkles className="size-4" aria-hidden="true" />} label="Refine"
        name={`Refine the shot list of scene ${n}`} onClick={() => actions.openShots(scene)} />
      {add}
    </>
  );
}

function PrevisActions({ scene, wide, actions }: { scene: SceneFlowEntry; wide: boolean; actions: StageActions }) {
  const n = scene.index + 1;
  const drafts = scene.shots.filter((shot) => shot.rehearsalState === 'draft' && shot.plan?.action.trim() && !shot.plan.noCamera);
  const bare = scene.shots.filter((shot) => shot.rehearsalState === 'none' && !shot.plan?.noCamera && shot.cameraJob?.state !== 'working');
  const { approving } = actions;
  if (approving?.scene === scene.index) {
    return (
      <>
        <Button size="sm" className="mr-1" loading>
          Approving {approving.done + 1} of {approving.total}…
        </Button>
        <CardTool wide={wide} icon={<Square className="size-4" aria-hidden="true" />} label="Stop"
          name={`Stop approving scene ${n}`} onClick={actions.stopApproving} />
      </>
    );
  }
  return (
    <>
      {drafts.length > 0 && (
        <Button size="sm" className="mr-1" disabled={Boolean(approving)} aria-label={`Approve all cameras of scene ${n}`}
          onClick={() => void actions.approveCameras(scene)}>
          Approve all
        </Button>
      )}
      {bare.length > 0 && (
        <CardTool wide={wide} icon={<Box className="size-4" aria-hidden="true" />}
          label={`Set up ${bare.length} ${bare.length === 1 ? 'camera' : 'cameras'}`}
          name={`Set up the missing cameras of scene ${n}`} onClick={() => void actions.setUpCameras(scene)} />
      )}
    </>
  );
}
