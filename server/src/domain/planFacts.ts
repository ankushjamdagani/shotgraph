import type { ShotPlan } from './storyboard.js';

/** What a camera was made from in the plan. Sketches and references are not part of it: they never change a camera. */
export type PlanFacts = Pick<ShotPlan,
  'action' | 'shotType' | 'seenFrom' | 'lens' | 'movement' | 'look' | 'lookTarget' | 'travel' | 'duration' | 'notes' | 'subjectAssetIds' | 'locationId'>;

const FACTS = ['action', 'shotType', 'seenFrom', 'lens', 'movement', 'look', 'lookTarget', 'travel', 'duration', 'notes', 'subjectAssetIds', 'locationId'] as const satisfies ReadonlyArray<keyof PlanFacts>;

/** Always from the plan as written, never as one of its cameras films it. */
export function planFacts(plan: ShotPlan): PlanFacts {
  const facts: PlanFacts = { action: plan.action, notes: plan.notes };
  for (const key of FACTS) if (plan[key] !== undefined) Object.assign(facts, { [key]: plan[key] });
  return structuredClone(facts);
}

/** An emptied field and one that was never filled are the same to a camera. Nobody in the shot is not: that is not everybody. */
const value = (facts: PlanFacts, key: keyof PlanFacts) => {
  const fact = facts[key];
  return JSON.stringify(fact || null);
};

/** Names of what differs, for "The action and the length changed." */
export function planChanges(camera: { madeFor: PlanFacts }, plan: ShotPlan): Array<keyof PlanFacts> {
  const now = planFacts(plan);
  return FACTS.filter((key) => value(camera.madeFor, key) !== value(now, key));
}

/** The same for every plan a camera cannot tell apart. */
export function planFactsSignature(plan: ShotPlan): string {
  const facts = planFacts(plan);
  return JSON.stringify(FACTS.map((key) => value(facts, key)));
}
