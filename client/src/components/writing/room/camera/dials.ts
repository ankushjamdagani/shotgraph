import type { ShotType } from '../../../../../../server/src/domain/creativePlan';
import type { RehearsalMove } from '../../../../../../server/src/domain/rehearsalIntent';
import type { SeenFrom } from '../../../../../../server/src/domain/storyboard';
import { isPerformer } from '../../../../../../server/src/domain/shotSet';
import { previsSubjectKey, type PrevisLayout } from '../../../../../../server/src/services/previsLayout';

export function sideStops(layout: PrevisLayout | undefined, framing: Framing | undefined): readonly Stop[] {
  const { around, other } = sideSubjects(layout, framing);
  return around && other ? [...SIDES, ['shoulder', `Over ${possessive(other)} shoulder`], ['pov', `${possessive(other)} eyes`]] : SIDES;
}

export type Framing = NonNullable<PrevisLayout['camera']>;
export type Stop = readonly [id: string, name: string];

/** From close to far (people). */
export const SIZES = [
  ['extreme_close_up', 'Very close'], ['close_up', 'Close-up'], ['medium_close_up', 'Chest up'],
  ['medium_shot', 'Medium'], ['wide_establishing', 'Wide'], ['extreme_wide', 'Very wide'],
] as const satisfies ReadonlyArray<readonly [ShotType, string]>;

/** Seven sizes; `macro_detail` ("Detail") is only for a thing. */
export const ALL_SIZES: ReadonlyArray<readonly [ShotType, string]> = [
  ['macro_detail', 'Detail'], ...SIZES,
];

export const sizesFor = (isThing: boolean): ReadonlyArray<readonly [ShotType, string]> =>
  isThing ? ALL_SIZES : SIZES;

export const clampLensMm = (mm: number) => Math.round(Math.min(300, Math.max(8, mm)));
export const formatLensMm = (mm: number) => `${clampLensMm(mm)}mm`;

export const HEIGHTS: ReadonlyArray<readonly [Framing['angle'], string]> = [
  ['low', 'Low'], ['eye', 'Eye level'], ['high', 'High'], ['overhead', 'Overhead'],
];

export const MOVE_GROUPS: ReadonlyArray<{ label: string; moves: ReadonlyArray<readonly [RehearsalMove, string]> }> = [
  {
    label: 'Camera moves',
    moves: [
      ['push_in', 'Push in'], ['pull_out', 'Pull back'], ['crane_up', 'Rise'],
      ['crane_down', 'Sink'], ['orbit', 'Go around'], ['tracking', 'Follow'],
    ],
  },
  {
    label: 'Camera turns',
    moves: [
      ['pan_left', 'Turn left'], ['pan_right', 'Turn right'], ['tilt_up', 'Look up'],
      ['tilt_down', 'Look down'], ['whip_pan', 'Whip turn'],
    ],
  },
  {
    label: 'Lens',
    moves: [['crash_zoom', 'Quick zoom'], ['dolly_zoom', 'Dolly zoom']],
  },
  {
    label: 'Still',
    moves: [['static', 'Still']],
  },
];

export const MOVES: ReadonlyArray<readonly [RehearsalMove, string]> = MOVE_GROUPS.flatMap((group) => group.moves);

/** Moves that go a distance of their own. */
export const HAS_AMOUNT = new Set<string>(['push_in', 'pull_out', 'pan_left', 'pan_right', 'tilt_up', 'tilt_down', 'crane_up', 'crane_down', 'orbit']);

export const BACKGROUNDS: readonly Stop[] = [
  ['f/2', 'Soft'],
  ['f/4', 'A little soft'],
  ['f/8', 'Sharp'],
];

export const SHAKES: ReadonlyArray<readonly [number, string]> = [
  [0, 'None'],
  [0.3, 'A little'],
  [0.7, 'A lot'],
];

const possessive = (name: string) => `${name}${/s$/i.test(name) ? '’' : '’s'}`;

/** Eight sides in clockwise order from In front; left is the left of the picture's subject as in `PREVIS_SIDE_ANGLES`. */
export const SIDES: ReadonlyArray<readonly [Framing['side'], string]> = [
  ['front', 'In front'],
  ['front_three_quarter_left', 'Front left'],
  ['left', 'Left'],
  ['rear_three_quarter_left', 'Back left'],
  ['rear', 'Behind'],
  ['rear_three_quarter', 'Back right'],
  ['right', 'Right'],
  ['front_three_quarter', 'Front right'],
];

/** Whom the camera goes around, and the other person (or nearest thing) it can film from. */
export function sideSubjects(layout: PrevisLayout | undefined, framing: Framing | undefined) {
  const own = framing?.subjects ?? [];
  const around = (framing?.mount === 'pov' ? own[1] : own[0]) ?? own[0];
  const same = (a: string, b: string) => previsSubjectKey(a) === previsSubjectKey(b);
  const people = (layout?.objects ?? []).filter(isPerformer).map(({ name }) => name).filter((name) => !around || !same(name, around));
  const other = (framing?.mount === 'pov' ? own[0] : own.slice(1).find((name) => people.some((person) => same(person, name)))) ?? people[0];
  return { around, other };
}

export interface ViewpointChoice {
  id: string;
  label: string;
  kind: 'free' | 'shoulder' | 'pov';
  person?: string;
  subjects?: string[];
}

/** Free camera, plus over-shoulder and POV for every person (or the sole person looking at the nearest thing). */
export function viewpoints(layout: PrevisLayout | undefined, framing: Framing | undefined): ViewpointChoice[] {
  const choices: ViewpointChoice[] = [{ id: 'free', label: 'Free camera', kind: 'free' }];
  const objects = layout?.objects ?? [];
  const performers = objects.filter(isPerformer);
  const own = framing?.subjects ?? [];
  const around = (framing?.mount === 'pov' ? own[1] : own[0]) ?? own[0];
  const same = (a: string, b: string) => previsSubjectKey(a) === previsSubjectKey(b);

  const otherPeople = performers.filter((p) => !around || !same(p.name, around));
  if (otherPeople.length > 0 && around) {
    for (const person of otherPeople) {
      const rest = own.filter((name) => !same(name, around) && !same(name, person.name));
      choices.push({
        id: `shoulder:${person.name}`,
        label: `Over ${possessive(person.name)} shoulder`,
        kind: 'shoulder',
        person: person.name,
        subjects: [around, person.name, ...rest].slice(0, 4),
      });
      choices.push({
        id: `pov:${person.name}`,
        label: `Through ${possessive(person.name)} eyes`,
        kind: 'pov',
        person: person.name,
        subjects: [person.name, around, ...rest].slice(0, 4),
      });
    }
  } else if (performers.length === 1) {
    const sole = performers[0];
    const things = objects.filter((o) => !isPerformer(o));
    if (things.length > 0) {
      const nearest = things.reduce((best, item) => {
        const dist = (o: typeof item) => Math.hypot(
          o.position[0] - sole.position[0], o.position[1] - sole.position[1], o.position[2] - sole.position[2],
        );
        return dist(item) < dist(best) ? item : best;
      });
      choices.push({
        id: `shoulder:${sole.name}`,
        label: `Over ${possessive(sole.name)} shoulder`,
        kind: 'shoulder',
        person: sole.name,
        subjects: [nearest.name, sole.name],
      });
      choices.push({
        id: `pov:${sole.name}`,
        label: `Through ${possessive(sole.name)} eyes`,
        kind: 'pov',
        person: sole.name,
        subjects: [sole.name, nearest.name],
      });
    }
  }
  return choices;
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

/** Goes around somebody or something else, seen from the same side; choosing one person removes `everyone`. */
export function goAround(layout: PrevisLayout | undefined, framing: Framing, name: string): Partial<Framing> {
  const next = {
    ...framing,
    everyone: undefined,
    subjects: [name, ...framing.subjects.filter((other) => other !== name)].slice(0, 4),
    mount: undefined,
    shoulder: undefined,
  };
  const side = sideOf(framing);
  return side === 'pov' || side === 'shoulder' ? toSide(layout, next, side) : next;
}
