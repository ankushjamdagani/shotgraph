import type { ShotPlan } from '../../../../../../server/src/domain/storyboard';

export function normalizePlanPayload(plan: ShotPlan): ShotPlan {
  const next: ShotPlan = {
    id: plan.id,
    action: plan.action ?? '',
    notes: plan.notes ?? '',
  };
  if (plan.coverageGroupId) next.coverageGroupId = plan.coverageGroupId;
  if (plan.coverage) next.coverage = plan.coverage;
  if (plan.coverageDefault) next.coverageDefault = true;
  if (plan.aspectRatio) next.aspectRatio = plan.aspectRatio;
  if (plan.label?.trim()) next.label = plan.label.trim();
  if (plan.shotType) next.shotType = plan.shotType;
  if (plan.seenFrom) next.seenFrom = plan.seenFrom;
  if (plan.lens?.trim()) next.lens = plan.lens.trim();
  if (plan.movement?.trim()) next.movement = plan.movement.trim();
  if (plan.transition?.trim()) next.transition = plan.transition.trim();
  if (plan.noCamera !== undefined) next.noCamera = plan.noCamera;
  if (plan.endFrame) next.endFrame = plan.endFrame;
  if (plan.beatIds) next.beatIds = plan.beatIds;
  if (plan.locationId) next.locationId = plan.locationId;
  if (plan.continuityBreaks?.length) next.continuityBreaks = plan.continuityBreaks;
  if (plan.lookTarget?.trim()) next.lookTarget = plan.lookTarget.trim();
  if (plan.travel?.trim()) next.travel = plan.travel.trim();
  if (plan.look?.trim()) next.look = plan.look.trim();
  if (typeof plan.duration === 'number' && plan.duration > 0) next.duration = plan.duration;
  if (plan.reference?.trim()) next.reference = plan.reference.trim();
  if (plan.referenceAssetId?.trim()) next.referenceAssetId = plan.referenceAssetId.trim();
  if (plan.referenceVariantId?.trim()) next.referenceVariantId = plan.referenceVariantId.trim();
  // An empty list means nobody; only a missing one means everyone.
  if (plan.subjectAssetIds) next.subjectAssetIds = Array.from(new Set(plan.subjectAssetIds));
  return next;
}

export interface PlanConflict { planId: string; field: keyof ShotPlan | 'plan' | 'order' }

const fields = (plan: ShotPlan) => normalizePlanPayload(plan) as unknown as Record<string, unknown>;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const samePlan = (a: ShotPlan, b: ShotPlan) =>
  [...new Set([...Object.keys(fields(a)), ...Object.keys(fields(b))])].every((key) => same(fields(a)[key], fields(b)[key]));

/** `added` in the order of `from`, each after the plan it follows there. */
function insertAfterNeighbours(into: string[], from: string[], added: Set<string>): string[] {
  const result = [...into];
  from.forEach((id, index) => {
    if (!added.has(id) || result.includes(id)) return;
    const before = from.slice(0, index).reverse().find((other) => result.includes(other));
    result.splice(before ? result.indexOf(before) + 1 : 0, 0, id);
  });
  return result;
}

/**
 * Brings server changes into an open draft. `base` is what the draft started from. Each field goes to whoever changed
 * it; where both did, `prefer` wins and the conflict is reported. Pictures and links always come from the server.
 */
export function mergePlans(
  base: ShotPlan[], local: ShotPlan[], incoming: ShotPlan[], prefer: 'local' | 'incoming' = 'local',
): { plans: ShotPlan[]; conflicts: PlanConflict[] } {
  const conflicts: PlanConflict[] = [];
  const byId = (plans: ShotPlan[]) => new Map(plans.map((plan) => [plan.id, plan]));
  const [was, mine, theirs] = [byId(base), byId(local), byId(incoming)];
  const merged = new Map<string, ShotPlan>();

  for (const id of new Set([...mine.keys(), ...theirs.keys()])) {
    const [before, here, there] = [was.get(id), mine.get(id), theirs.get(id)];
    if (!here || !there) {
      const left = (here ?? there)!;
      if (before) {
        // Deleted on one side: it goes, unless the other side worked on it.
        if (samePlan(before, left)) continue;
        conflicts.push({ planId: id, field: 'plan' });
        if ((prefer === 'local') !== Boolean(here)) continue;
      }
      merged.set(id, left);
      continue;
    }
    const [old, own, other] = [before ? fields(before) : {}, fields(here), fields(there)];
    const plan: Record<string, unknown> = { ...there };
    for (const key of new Set([...Object.keys(old), ...Object.keys(own), ...Object.keys(other)])) {
      if (same(own[key], old[key]) || same(own[key], other[key])) continue;
      if (!same(other[key], old[key])) {
        conflicts.push({ planId: id, field: key as keyof ShotPlan });
        if (prefer === 'incoming') continue;
      }
      plan[key] = here[key as keyof ShotPlan];
    }
    merged.set(id, plan as unknown as ShotPlan);
  }

  const shared = (plans: ShotPlan[]) => plans.map((plan) => plan.id).filter((id) => was.has(id) && mine.has(id) && theirs.has(id));
  const [wasOrder, myOrder, theirOrder] = [shared(base), shared(local), shared(incoming)];
  const iMoved = !same(myOrder, wasOrder);
  const theyMoved = !same(theirOrder, wasOrder);
  const orderConflict = iMoved && theyMoved && !same(myOrder, theirOrder);
  if (orderConflict) conflicts.push({ planId: '', field: 'order' });
  const mineLeads = orderConflict ? prefer === 'local' : iMoved;
  const [lead, rest] = (mineLeads ? [local, incoming] : [incoming, local]).map((plans) => plans.map((plan) => plan.id).filter((id) => merged.has(id)));
  const order = insertAfterNeighbours(lead, rest, new Set(rest));
  return { plans: order.map((id) => merged.get(id)!), conflicts };
}
