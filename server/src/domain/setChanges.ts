import type { PlacePlan, PlacePlanObject } from './placePlan.js';

export type ThingChange = 'added' | 'removed' | 'moved' | 'resized' | 'turned' | 'made_solid' | 'redescribed';
export interface SetChange { id: string; how: ThingChange }

/** Below this a thing counts as standing where it stood. */
const MILLIMETRE = 0.001;
const DEGREES = 0.1;

const apart = (a: readonly number[], b: readonly number[]) => a.some((value, axis) => Math.abs(value - b[axis]) > MILLIMETRE + 1e-9);
const turned = (a: number, b: number) => {
  const by = Math.abs(a - b) % 360;
  return Math.min(by, 360 - by) > DEGREES + 1e-9;
};

function thingChange(before: PlacePlanObject, after: PlacePlanObject): ThingChange | undefined {
  if (apart(before.center, after.center)) return 'moved';
  if (apart(before.size, after.size)) return 'resized';
  if (turned(before.turn, after.turn)) return 'turned';
  if (before.solid !== after.solid) return 'made_solid';
  return before.what === after.what && before.part === after.part ? undefined : 'redescribed';
}

/** What differs between two plans of a set, thing by thing. */
export function setChanges(before: PlacePlan, after: PlacePlan): SetChange[] {
  const now = new Map(after.objects.map((object) => [object.id, object]));
  const known = new Set(before.objects.map(({ id }) => id));
  return [
    ...before.objects.flatMap((object): SetChange[] => {
      const next = now.get(object.id);
      const how = next ? thingChange(object, next) : 'removed';
      return how ? [{ id: object.id, how }] : [];
    }),
    ...after.objects.filter(({ id }) => !known.has(id)).map(({ id }): SetChange => ({ id, how: 'added' })),
  ];
}

/** The set ends earlier than it did, on any side. */
export const areaShrank = (before: PlacePlan, after: PlacePlan) => [0, 1].some((axis) =>
  after.area.min[axis] > before.area.min[axis] + MILLIMETRE || after.area.max[axis] < before.area.max[axis] - MILLIMETRE);

const GROUPS: Array<[ThingChange[], string, string]> = [
  [['moved', 'turned'], 'moved', 'moved'],
  [['resized'], 'has another size', 'have another size'],
  [['made_solid', 'redescribed'], 'looks different', 'look different'],
  [['removed'], 'is gone', 'are gone'],
  [['added'], 'was added', 'were added'],
];

/** A sentence for the user: "The cabin door moved and a bench was added." */
export function setChangeSentence(changes: readonly SetChange[]): string {
  const name = (id: string) => id.replace(/[._-]+/g, ' ').trim();
  const parts = GROUPS.flatMap(([hows, one, many]) => {
    const ids = [...new Set(changes.filter(({ how }) => hows.includes(how)).map(({ id }) => id))];
    if (!ids.length) return [];
    if (ids.length > 2) return [`${ids.length} things ${many}`];
    const added = hows[0] === 'added';
    return [`${ids.map((id) => added ? `${/^[aeiou]/i.test(id) ? 'an' : 'a'} ${name(id)}` : `the ${name(id)}`).join(' and ')} ${ids.length > 1 ? many : one}`];
  });
  if (!parts.length) return '';
  const text = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0];
  return `${text[0].toUpperCase()}${text.slice(1)}.`;
}
