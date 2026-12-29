import type { ScriptBeat } from '../../../../server/src/domain/screenplay';
import { coverageStacks, validateCoverage, type ShotPlan } from '../../../../server/src/domain/storyboard';
import type { FilmProject } from '../../types';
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
    frame: undefined,
    frameTakes: undefined,
    frameError: undefined,
  };
  return insertAfter(plans, planId, copy);
}

export function deleteShot(plans: ShotPlan[], planId: string): { plans: ShotPlan[]; next: string } | undefined {
  const index = plans.findIndex((plan) => plan.id === planId);
  if (index < 0 || plans.length <= 1) return;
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

/** Takes that hang on a shot plan, in every version of its scene's camera work. */
export function takesOfPlan(project: FilmProject, sceneNodeId: string, planId: string): number {
  const nodes = Object.values(project.nodes);
  const shots = new Set(nodes.filter((node) => node.stage === 'shot' && node.artifacts?.metadata?.planId === planId
    && project.nodes[node.parentId ?? '']?.parentId === sceneNodeId).map((node) => node.id));
  return nodes.filter((node) => node.stage === 'footage' && shots.has(node.parentId ?? '')).length;
}
