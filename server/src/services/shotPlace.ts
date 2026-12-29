import { planShots } from '../domain/activeChoices.js';
import { sceneLocationId } from '../domain/assets.js';
import type { ShotPlan } from '../domain/storyboard.js';
import type { FilmProject, VersionNode } from './projectService.js';

/** The scene's own place is stored as no place; anything else must be an environment Asset. */
export function normalizeShotPlaces(project: FilmProject, scene: VersionNode, plans: ShotPlan[]): ShotPlan[] {
  const own = sceneLocationId(project, scene);
  return plans.map(plan => {
    if (!plan.locationId) return plan;
    if (plan.locationId === own) return { ...plan, locationId: undefined };
    if (project.assets?.[plan.locationId]?.category !== 'environment') {
      throw Object.assign(new Error('Choose a place in this project.'), { statusCode: 400 });
    }
    return plan;
  });
}

/** Takes of shots whose Where changed are flagged. Their cameras stay as they are, and count again if the shot returns. */
export function moveShotPlaces(project: FilmProject, scene: VersionNode, next: ShotPlan[]): void {
  const before = new Map((scene.shotList ?? []).map(plan => [plan.id, plan]));
  for (const plan of next) {
    const old = before.get(plan.id);
    if (!old || old.locationId === plan.locationId) continue;
    const shots = new Set(planShots(project, scene.id, plan.id).map(shot => shot.id));
    for (const node of Object.values(project.nodes)) {
      if (node.stage === 'footage' && shots.has(node.shotId ?? '') && node.generatedAgainst) {
        node.movedPlace = true;
        node.isStale = true;
        node.staleReason = 'The shot moved to another place.';
      }
    }
  }
}
