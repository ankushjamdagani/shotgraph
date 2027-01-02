import { needsNoCamera } from '../../../../server/src/domain/shotSpec';
import type { ScriptBeat } from '../../../../server/src/domain/screenplay';
import { coverageStacks, validateCoverage, type ShotPlan } from '../../../../server/src/domain/storyboard';
import type { FilmProject } from '../../types';
import { shotStages, STAGE_NAME, type ShotStage } from './shotStages';
import type { SceneFlowEntry, SceneRailStation, SceneShotEntry } from './pipelineFlowModel';

/** The tabs of the room: the plan, then what the shot is made through. */
export type RoomTab = 'plan' | ShotStage;
export const TAB_NAME: Record<RoomTab, string> = { plan: 'Plan', ...STAGE_NAME };

export function tabState(tab: RoomTab, shot: SceneShotEntry | undefined, plan: ShotPlan | undefined): 'empty' | 'done' | 'review' {
  if (tab === 'plan') return plan?.shotType && plan.action.trim() ? 'done' : 'empty';
  if (!shot) return 'empty';
  if (shot.status.state === 'failed' && tab === (shot.dots.keyframe ? 'take' : 'frame')) return 'review';
  const state = shotStages(shot)[tab];
  return state === 'done' || state === 'review' ? state : 'empty';
}

/** Frame and take are two views of one step. Without a choice it opens on the take, once there is a frame to make it from. */
export const roomTab = (step: SceneRailStation, view: 'frame' | 'take' | undefined, shot: SceneShotEntry | undefined): RoomTab =>
  step === 'plan' ? 'plan' : step === 'previs' ? 'camera' : view ?? (shot?.dots.take || shot?.dots.keyframe ? 'take' : 'frame');

/** Why a tab cannot be opened yet. The step before it ends with the action that opens it. */
export function closedTab(tab: RoomTab, shot: SceneShotEntry | undefined, plan = shot?.plan): string | undefined {
  if (tab === 'plan') return undefined;
  if (tab === 'camera') {
    return plan?.action.trim() || (shot && shot.rehearsalState !== 'none') ? undefined : 'Describe what this shot shows first';
  }
  return shot?.shotNode || (plan && needsNoCamera(plan)) || shot?.dots.take ? undefined : 'Approve the camera first';
}

export function filmStops(scenes: SceneFlowEntry[]) {
  return scenes.flatMap(({ index, cutPlans }) => cutPlans.map(({ id }) => ({ sceneIndex: index, planId: id })));
}

export function shotAngles(plans: ShotPlan[], planId: string) {
  return coverageStacks(plans).find((stack) => stack.some((plan) => plan.id === planId)) ?? [];
}

export function changeShotLines(plans: ShotPlan[], planId: string, beatIds: string[]) {
  const angles = new Set(shotAngles(plans, planId));
  return plans.map(plan => angles.has(plan) ? { ...plan, beatIds } : plan);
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
