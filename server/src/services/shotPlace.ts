import { planShots } from '../domain/activeChoices.js';
import { sceneLocationId } from '../domain/assets.js';
import { isPerformer } from '../domain/shotSet.js';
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

/**
 * Shots whose Where changed lose their approved camera, and their takes are flagged. Set edits belong to the place
 * they were made in: they are put aside there and come back if the shot returns.
 */
export function moveShotPlaces(project: FilmProject, scene: VersionNode, next: ShotPlan[]): void {
  const before = new Map((scene.shotList ?? []).map(plan => [plan.id, plan]));
  for (const plan of next) {
    const old = before.get(plan.id);
    if (!old || old.locationId === plan.locationId) continue;
    const shots = new Set(planShots(project, scene.id, plan.id).map(shot => shot.id));
    const from = old.locationId ?? '', to = plan.locationId ?? '';
    for (const node of Object.values(project.nodes)) {
      const shot = node.stage === 'previs' && node.parentId === scene.id ? node.previsShots?.[plan.id] : undefined;
      if (shot) {
        const { [to]: returning, [from]: _replaced, ...rest } = shot.elsewhere ?? {};
        const people = shot.changes?.added?.filter(isPerformer) ?? [];
        const elsewhere = { ...rest, ...(shot.changes ? { [from]: shot.changes } : {}) };
        shot.changes = returning ?? (people.length ? { added: people } : undefined);
        shot.elsewhere = Object.keys(elsewhere).length ? elsewhere : undefined;
        if (shot.stagedIn) {
          delete shot.stagedIn;
          if (shot.camera) delete shot.camera.path;
        }
        delete shot.approvedRehearsal;
      }
      if (node.stage === 'footage' && shots.has(node.shotId ?? '') && node.generatedAgainst) {
        node.movedPlace = true;
        node.isStale = true;
        node.staleReason = 'The shot moved to another place.';
      }
    }
  }
}
