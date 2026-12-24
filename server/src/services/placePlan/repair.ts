import type { PlacePlan } from '../../domain/placePlan.js';

type Item = { id?: unknown };
const isObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

function mergeById(current: unknown, changed: unknown, removed: unknown): unknown {
  if (changed !== undefined && !Array.isArray(changed)) return changed;
  const next = Array.isArray(current) ? [...(current as Item[])] : [];
  for (const item of (changed ?? []) as Item[]) {
    const at = next.findIndex((entry) => isObject(entry) && isObject(item) && entry.id === item.id);
    if (at >= 0) next[at] = item;
    else next.push(item);
  }
  const gone = new Set(Array.isArray(removed) ? removed : []);
  return next.filter((entry) => !isObject(entry) || !gone.has(entry.id));
}

/** Puts a model's partial answer into the plan. Anything malformed is kept for the checker to report. */
export function applyRepair(plan: unknown, repair: unknown): unknown {
  if (!isObject(plan) || !isObject(repair)) return repair;
  const { objects, shots, removeObjects, ...fields } = repair;
  return {
    ...plan,
    ...fields,
    objects: mergeById(plan.objects, objects, removeObjects),
    shots: mergeById(plan.shots, shots, undefined),
  };
}

/** A saved plan can hold shots that were deleted from the film since. */
export function withoutOldShots(plan: PlacePlan, shotIds: ReadonlySet<string>): PlacePlan {
  return { ...plan, shots: plan.shots.filter((shot) => shotIds.has(shot.id)) };
}
