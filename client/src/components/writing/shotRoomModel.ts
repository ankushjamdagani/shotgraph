import type { ScriptBeat } from '../../../../server/src/domain/screenplay';
import { coverageStacks, inCut, validateCoverage, type ShotPlan } from '../../../../server/src/domain/storyboard';
import { needsLook } from './shotStatus';
import type { SceneFlowEntry, SceneRailStation, SceneShotEntry } from './pipelineFlowModel';

export type StepDot = 'empty' | 'done' | 'review';

export function stepDot(step: SceneRailStation, shot: SceneShotEntry | undefined, plan: ShotPlan | undefined): StepDot {
  if (step === 'plan') return plan?.shotType && plan.action.trim() ? 'done' : 'empty';
  if (step === 'previs') {
    if (shot?.rehearsalState === 'stale') return 'review';
    return shot?.rehearsalState === 'approved' || plan?.noCamera ? 'done' : 'empty';
  }
  if (shot && (shot.status.state === 'failed' || needsLook(shot))) return 'review';
  return shot?.dots.take ? 'done' : 'empty';
}

export function filmStops(scenes: SceneFlowEntry[]) {
  return scenes.flatMap(({ index, cutPlans }) => cutPlans.map(({ id }) => ({ sceneIndex: index, planId: id })));
}

export function shotAngles(plans: ShotPlan[], planId: string) {
  return coverageStacks(plans).find((stack) => stack.some((plan) => plan.id === planId)) ?? [];
}

function insertAfter(plans: ShotPlan[], planId: string, shot: ShotPlan): ShotPlan[] {
  return coverageStacks(plans).flatMap((stack) =>
    stack.some((plan) => plan.id === planId) ? [...stack, shot] : stack,
  );
}

export function addShotAfter(plans: ShotPlan[], planId: string, id: string): ShotPlan[] {
  return insertAfter(plans, planId, { id, label: 'Shot', action: '', notes: '', duration: 3.5, shotType: 'MS' });
}

export function duplicateShot(plans: ShotPlan[], planId: string, id: string): ShotPlan[] {
  const source = plans.find((plan) => plan.id === planId);
  if (!source) return plans;
  const copy: ShotPlan = {
    ...source,
    id,
    label: (source.label || 'Shot') + ' (Copy)',
    coverage: undefined,
    coverageGroupId: undefined,
    coverageDefault: undefined,
    linkedShotId: undefined,
    frame: undefined,
    frameTakes: undefined,
    frameError: undefined,
  };
  return insertAfter(plans, planId, copy);
}

export function deleteShot(plans: ShotPlan[], planId: string): { plans: ShotPlan[]; next: string } | undefined {
  const index = plans.findIndex((plan) => plan.id === planId);
  if (index < 0 || plans.length <= 1 || plans[index].linkedShotId) return;
  const next = shotAngles(plans, planId).find((plan) => plan.id !== planId) ?? plans[index + 1] ?? plans[index - 1];
  return {
    plans: validateCoverage(
      plans.filter((plan) => plan.id !== planId),
      plans,
    ),
    next: next.id,
  };
}

export function coveredLines(
  elements: ScriptBeat[],
  beatIds: string[] | undefined,
): Array<{ id: string; speaker?: string; text: string }> {
  return elements
    .filter((beat) => beatIds?.includes(beat.id))
    .map((beat) =>
      beat.kind === 'dialogue'
        ? { id: beat.id, speaker: beat.speaker, text: beat.line }
        : { id: beat.id, text: beat.kind === 'silence' ? beat.beatNote : beat.description },
    );
}

/** The one other place where more than half of a scene's shots happen, and how a split would reorder the film. */
export function mostlyElsewhere(plans: ShotPlan[]) {
  const cut = plans.filter(inCut);
  const counts = new Map<string, number>();
  for (const { locationId } of cut) if (locationId) counts.set(locationId, (counts.get(locationId) ?? 0) + 1);
  const [locationId, count] = [...counts].find(([, value]) => value * 2 > cut.length) ?? [];
  if (!locationId || !count) return;
  const there = cut.map((plan) => plan.locationId === locationId);
  const position: 'before' | 'after' = there[0] ? 'before' : 'after';
  // Shots already side by side at the start or the end of the scene stay in order.
  const together = there.lastIndexOf(true) - there.indexOf(true) + 1 === count;
  const kept = together && (there[0] || there[there.length - 1]);
  return { locationId, count, total: cut.length, reorders: kept ? undefined : position };
}
