import { rehearsalCameraFrames } from '../../../../../server/src/services/rehearsalContext';
import { plannedDirections } from '../../../../../server/src/domain/previs/camera';
import { measuredDirections } from '../../../../../server/src/domain/cutContinuity';
import { isStillTravel, parseAperture, parseLensMm, parseLook, parseTravel } from '../../../../../server/src/domain/shotSpec';
import { parseRehearsalMove } from '../../../../../server/src/domain/rehearsalIntent';
import type { ShotPlan } from '../../../../../server/src/domain/storyboard';
import type { RehearsalSnapshot } from '../../../../../server/src/services/projectService';

type Field = 'duration' | 'lens' | 'movement' | 'look' | 'travel';

export function boardDifferences(panel: ShotPlan, plan: RehearsalSnapshot) {
  const changes: Partial<Pick<ShotPlan, Field>> = {};
  const { durationSec, camera } = plan;
  if (!(durationSec > 0 && durationSec <= 300)) return changes;
  if (panel.duration !== durationSec) changes.duration = durationSec;
  const lens = camera.lensFocalLength;
  if (lens && lens !== panel.lens && (!parseLensMm(lens) || parseLensMm(lens) !== parseLensMm(panel.lens))) {
    // An f-stop can be embedded in the free-text lens field. Keep the scene's stop.
    const stop = parseAperture(panel.lens);
    const focal = lens.replace(/\bf\s*\/?\s*\d+(?:\.\d+)?/gi, '').trim();
    if (focal) changes.lens = stop ? `${focal} ${stop}` : focal;
  }
  if (camera.cameraMovement && (!panel.movement || parseRehearsalMove(panel.movement) !== camera.cameraMovement)) {
    changes.movement = camera.cameraMovement;
  }
  const sample = plan.blocking && plannedDirections(plan.blocking, rehearsalCameraFrames(plan));
  if (sample) {
    const { look, travel, travelState } = measuredDirections(sample);
    if (look !== 'unknown' && look !== 'away' && look !== parseLook(panel.look)) changes.look = look;
    if (travel && travel !== parseTravel(panel.travel)) changes.travel = travel;
    if (travelState === 'still' && !isStillTravel(panel.travel)) changes.travel = 'still';
  }
  return changes;
}

export function ShotListProposal({ plans, saving, onAccept, onCancel }: {
  plans: ShotPlan[]; saving: boolean; onAccept: () => void; onCancel: () => void;
}) {
  return <section className="space-y-2 rounded-lg border border-subtle bg-card p-3 text-xs">
    <strong>Proposed shot list</strong>
    <ol className="list-decimal space-y-2 pl-4">
      {plans.map(plan => <li key={plan.id}>
        <strong>{[plan.label, plan.coverage, plan.shotType, (plan.duration ?? 4) + ' s'].filter(Boolean).join(' · ')}</strong>
        <p>{plan.action}</p><p className="text-text-muted">{plan.notes}</p>
      </li>)}
    </ol>
    <button disabled={saving} onClick={onAccept} className="mr-4 rounded bg-text-primary px-3 py-1 text-surface">Accept shot list</button>
    <button disabled={saving} onClick={onCancel}>Discard</button>
  </section>;
}
