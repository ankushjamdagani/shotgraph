import type { AssetProjectLike } from './assets.js';
import type { ShotPlan } from './storyboard.js';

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
