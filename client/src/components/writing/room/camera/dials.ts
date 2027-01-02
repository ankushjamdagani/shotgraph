import type { ShotType } from '../../../../../../server/src/domain/creativePlan';
import type { RehearsalMove } from '../../../../../../server/src/domain/rehearsalIntent';
import type { SeenFrom } from '../../../../../../server/src/domain/storyboard';
import { isPerformer } from '../../../../../../server/src/domain/shotSet';
import { previsSubjectKey, type PrevisLayout } from '../../../../../../server/src/services/previsLayout';

export type Framing = NonNullable<PrevisLayout['camera']>;
export type Stop = readonly [id: string, name: string];

/** From close to far. */
export const SIZES = [
  ['extreme_close_up', 'Very close'], ['close_up', 'Close-up'], ['medium_close_up', 'Chest up'],
  ['medium_shot', 'Medium'], ['wide_establishing', 'Wide'], ['extreme_wide', 'Very wide'],
] as const satisfies ReadonlyArray<readonly [ShotType, string]>;

export const LENSES: readonly Stop[] = [['24mm', '24 mm'], ['35mm Prime', '35 mm'], ['50mm', '50 mm'], ['85mm', '85 mm']];

export const HEIGHTS: ReadonlyArray<readonly [Framing['angle'], string]> = [['low', 'Low'], ['eye', 'Eye level'], ['high', 'High'], ['overhead', 'Overhead']];

export const MOVES: ReadonlyArray<readonly [RehearsalMove, string]> = [
  ['static', 'Still'], ['push_in', 'Push in'], ['pull_out', 'Pull back'], ['pan_left', 'Turn left'], ['pan_right', 'Turn right'],
  ['tilt_up', 'Look up'], ['tilt_down', 'Look down'], ['crane_up', 'Rise'], ['crane_down', 'Sink'], ['orbit', 'Go around'],
  ['tracking', 'Follow'], ['handheld', 'Handheld'],
];
/** Moves that go a distance of their own. */
export const HAS_AMOUNT = new Set<string>(['push_in', 'pull_out', 'pan_left', 'pan_right', 'tilt_up', 'tilt_down', 'crane_up', 'crane_down', 'orbit']);

/** A value set elsewhere, by the plan or in Fine control, stands at the end under its own name. */
export const withValue = (stops: readonly Stop[], value: string | undefined): readonly Stop[] =>
  !value || stops.some(([id]) => id === value) ? stops : [...stops, [value, value.replaceAll('_', ' ')]];

const possessive = (name: string) => `${name}${/s$/i.test(name) ? '’' : '’s'}`;

/** Whom the camera goes around, and the other person it can film from. */
export function sideSubjects(layout: PrevisLayout | undefined, framing: Framing | undefined) {
  const own = framing?.subjects ?? [];
  const around = (framing?.mount === 'pov' ? own[1] : own[0]) ?? own[0];
  const same = (a: string, b: string) => previsSubjectKey(a) === previsSubjectKey(b);
  const people = (layout?.objects ?? []).filter(isPerformer).map(({ name }) => name).filter((name) => !around || !same(name, around));
  const other = (framing?.mount === 'pov' ? own[0] : own.slice(1).find((name) => people.some((person) => same(person, name)))) ?? people[0];
  return { around, other };
}

const SIDES: ReadonlyArray<readonly [Framing['side'], string]> = [
  ['right', 'Right side'], ['front', 'In front'], ['front_three_quarter', 'Front corner'],
  ['left', 'Left side'], ['rear_three_quarter', 'Back corner'], ['rear', 'Behind'],
];

export function sideStops(layout: PrevisLayout | undefined, framing: Framing | undefined): readonly Stop[] {
  const { around, other } = sideSubjects(layout, framing);
  return around && other ? [...SIDES, ['shoulder', `Over ${possessive(other)} shoulder`], ['pov', `${possessive(other)} eyes`]] : SIDES;
}

export const sideOf = (framing: Framing | undefined): string | undefined =>
  framing?.mount ? framing.mount : framing?.shoulder ? 'shoulder' : framing?.side;

export const seenFromForSide = (stop: string, planSeenFrom?: SeenFrom): 'straight' | SeenFrom | undefined =>
  stop === 'shoulder' ? 'shoulder' : stop === 'pov' ? 'eyes' : planSeenFrom ? 'straight' : undefined;

/** The framing after a stop of Which side: a side, over a shoulder or someone's eyes, never two of them. */
export function toSide(layout: PrevisLayout | undefined, framing: Framing, stop: string): Partial<Framing> {
  const { around, other } = sideSubjects(layout, framing);
  const rest = framing.subjects.filter((name) => name !== around && name !== other);
  const none = { mount: undefined, shoulder: undefined, reveal: undefined };
  if (stop === 'pov' || stop === 'shoulder') {
    if (!around || !other) return {};
    const subjects = (stop === 'pov' ? [other, around, ...rest] : [around, other, ...rest]).slice(0, 4);
    return { ...none, subjects, ...(stop === 'pov' ? { mount: 'pov' } : { shoulder: true }) };
  }
  const named = framing.subjects.filter((name) => name !== around);
  // The plan's screen direction decides the side by itself, so a side somebody picks lets go of it.
  return { ...none, travel: undefined, side: stop as Framing['side'], subjects: around ? [around, ...named] : framing.subjects };
}

/** Goes around somebody or something else, seen from the same side. */
export function goAround(layout: PrevisLayout | undefined, framing: Framing, name: string): Partial<Framing> {
  const next = { ...framing, subjects: [name, ...framing.subjects.filter((other) => other !== name)].slice(0, 4), mount: undefined, shoulder: undefined };
  const side = sideOf(framing);
  return side === 'pov' || side === 'shoulder' ? toSide(layout, next, side) : next;
}
