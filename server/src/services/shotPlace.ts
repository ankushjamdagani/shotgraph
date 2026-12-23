import { sceneLocationId, type AssetProjectLike } from '../domain/assets.js';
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
 * Shot subjects are people and props of this project, once each; a place is never one. `drop` leaves out what does not
 * fit, for lists a model wrote or an asset that became a place.
 */
export function normalizeShotSubjects(project: AssetProjectLike, plans: ShotPlan[], { drop = false } = {}): ShotPlan[] {
  return plans.map(plan => {
    if (!plan.subjectAssetIds) return plan;
    const ids = [...new Set(plan.subjectAssetIds)];
    const known = ids.filter(id => project.assets?.[id] && project.assets[id].category !== 'environment');
    if (!drop && known.length < ids.length) {
      throw Object.assign(new Error('Choose people and props in this project.'), { statusCode: 400 });
    }
    if (!drop && known.length > 500) {
      throw Object.assign(new Error('A shot can show at most 500 people and props.'), { statusCode: 400 });
    }
    return { ...plan, subjectAssetIds: known.slice(0, 500) };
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
    const from = old.locationId ?? '', to = plan.locationId ?? '';
    for (const node of Object.values(project.nodes)) {
      const shot = node.stage === 'previs' && node.parentId === scene.id ? node.previsShots?.[plan.id] : undefined;
      if (shot) {
        const { [to]: returning, [from]: _replaced, ...rest } = shot.elsewhere ?? {};
        const people = shot.changes?.added?.filter(isPerformer) ?? [];
        const elsewhere = { ...rest, ...(shot.changes ? { [from]: shot.changes } : {}) };
        shot.changes = returning ?? (people.length ? { added: people } : undefined);
        shot.elsewhere = Object.keys(elsewhere).length ? elsewhere : undefined;
        delete shot.approvedRehearsal;
      }
      if (node.stage === 'footage' && plan.linkedShotId && node.shotId === plan.linkedShotId && node.generatedAgainst) {
        node.movedPlace = true;
        node.isStale = true;
        node.staleReason = 'The shot moved to another place.';
      }
    }
  }
}
