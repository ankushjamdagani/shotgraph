import { MathUtils } from 'three';
import { previsStanceAtMark, samplePrevisObject } from '../../../../../../server/src/domain/previs/motion';
import type { PrevisObject, PrevisStance } from '../../../../../../server/src/services/previsLayout';

/** What somebody does from one moment to the next: a mark of their motion. The first one is where they start. */
export type Step = NonNullable<PrevisObject['motion']>[number];
type Place = Step['position'];

/** A shot holds no more marks for one person. */
export const MAX_STEPS = 12;
const APART = 0.05;
const flat = (a: Place, b: Place) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const moved = (a: Place, b: Place) => flat(a, b) > APART || Math.abs(a[1] - b[1]) > APART;

/** The steps of somebody, also of one who only stands there or walks from one place to another. */
export function stepsOf(person: PrevisObject): Step[] {
  if (person.motion) return person.motion;
  const start: Step = { at: 0, position: person.position, stance: person.stance ?? 'stand' };
  if (!person.endPosition) return [start];
  // Whoever walks without steps of their own faces the way they go. With steps, that has to be written down.
  const facingDeg = MathUtils.radToDeg(samplePrevisObject(person, 0).yaw);
  return [{ ...start, ...(person.lookAt ? {} : { facingDeg }) }, { at: 1, position: person.endPosition, easing: 'ease_in_out' }];
}

/** Somebody with these steps. Just one is somebody who does not move. */
export function withSteps(person: PrevisObject, steps: Step[]): PrevisObject {
  const [first] = steps;
  const { motion: _motion, endPosition: _end, ...rest } = person;
  return {
    ...rest, position: first.position, ...(first.stance ? { stance: first.stance } : {}),
    ...(steps.length > 1 ? { motion: steps } : first.facingDeg !== undefined ? { facingDeg: first.facingDeg } : {}),
  };
}

/** The step nearest to a moment of the shot. */
export const stepNear = (steps: readonly Step[], progress: number) =>
  steps.reduce((best, step, i) => Math.abs(step.at - progress) < Math.abs(steps[best].at - progress) ? i : best, 0);

const stanceAt = (person: PrevisObject, steps: Step[], index: number) => previsStanceAtMark({ ...person, motion: steps }, index);

/** A step more at the end of the shot. The ones before it keep their order and make room. */
export function addStep(steps: readonly Step[]): Step[] {
  if (steps.length >= MAX_STEPS) return [...steps];
  const last = steps.at(-1)!;
  const room = last.at <= 0.9 ? 1 : (steps.length - 1) / steps.length;
  const { facingDeg, lookAt } = last;
  return [...steps.map((step) => ({ ...step, at: step.at * room })),
    { at: 1, position: last.position, ...(facingDeg === undefined ? {} : { facingDeg }), ...(lookAt ? { lookAt } : {}), easing: 'ease_in_out' }];
}

/** The step at `index` somewhere else. Steps after it that were on the same spot come along, or they would walk back. */
export function moveStep(steps: readonly Step[], index: number, dx: number, dz: number): Step[] {
  const from = steps[index].position;
  let along = true;
  return steps.map((step, i) => {
    if (i < index) return step;
    along &&= !moved(step.position, from);
    return along ? { ...step, position: [step.position[0] + dx, step.position[1], step.position[2] + dz] } : step;
  });
}

/** The same for a person. Who walks faces the way they go, unless they look at somebody. */
export function movePerson(person: PrevisObject, index: number, dx: number, dz: number): PrevisObject {
  const steps = moveStep(stepsOf(person), index, dx, dz);
  return withSteps(person, steps.map((step, i) => i < index || !walksTo(steps, i) || looksAt(person, i) ? step : { ...step, facingDeg: way(steps, i) }));
}
const way = (steps: readonly Step[], index: number) => MathUtils.radToDeg(Math.atan2(steps[index].position[0] - steps[index - 1].position[0], steps[index].position[2] - steps[index - 1].position[2]));

export const walksTo = (steps: readonly Step[], index: number) => index > 0 && moved(steps[index - 1].position, steps[index].position);

/** How somebody stands at this step. The next one keeps what it had. Choosing what they did before stops a walk. */
export function stand(person: PrevisObject, index: number, stance: PrevisStance): Step[] {
  const steps = stepsOf(person);
  const next = steps[index + 1] && stanceAt(person, steps, index + 1);
  const stays = index > 0 && walksTo(steps, index) && stanceAt(person, steps, index - 1) === stance;
  const [dx, , dz] = stays ? steps[index - 1].position.map((value, i) => value - steps[index].position[i]) : [0, 0, 0];
  return moveStep(steps, index, dx, dz).map((step, i) => i === index ? { ...step, stance } : i === index + 1 ? { ...step, stance: next } : step);
}

/** Walks a few steps the way they face. From a first step on its own, the walk is a step more. */
export function walk(person: PrevisObject, index: number): Step[] {
  const before = stepsOf(person);
  const steps = before.length === 1 ? addStep(before) : before;
  const at = Math.max(1, index);
  if (walksTo(steps, at)) return steps;
  const { yaw } = samplePrevisObject({ ...person, motion: steps }, steps[at].at);
  return moveStep(steps, at, Math.sin(yaw) * 1.5, Math.cos(yaw) * 1.5);
}

/** At the first step it is the person who looks at somebody; at a later one, only from then on. */
export function look(person: PrevisObject, index: number, name: string | undefined): PrevisObject {
  if (index === 0) {
    const steps = person.motion?.map((step, i) => { const { facingDeg: _old, lookAt: _who, ...rest } = step; return i === 0 ? rest : step; });
    return { ...person, ...(steps ? { motion: steps } : {}), lookAt: name, facingDeg: undefined };
  }
  const steps = stepsOf(person);
  // Who looks at nobody any more goes on facing where they did, or the way they walk.
  const facingDeg = name ? undefined : walksTo(steps, index) ? way(steps, index) : MathUtils.radToDeg(samplePrevisObject({ ...person, motion: steps }, steps[index].at).yaw);
  return withSteps(person, steps.map((step, i) => {
    if (i !== index) return step;
    const { facingDeg: _old, lookAt: _who, ...rest } = step;
    return { ...rest, ...(name ? { lookAt: name } : { facingDeg }) };
  }));
}

/** Whom they look at from this step on. */
export function looksAt(person: PrevisObject, index: number): string | undefined {
  const steps = stepsOf(person);
  for (let i = index; i > 0; i -= 1) {
    if (steps[i].lookAt) return steps[i].lookAt;
    if (steps[i].facingDeg !== undefined) return undefined;
  }
  return steps[0].lookAt ?? person.lookAt;
}

/** Another moment for a step, in between its neighbours. */
export function timeStep(steps: readonly Step[], index: number, at: number): Step[] {
  const gap = 0.01;
  const min = steps[index - 1].at + gap, max = steps[index + 1] ? steps[index + 1].at - gap : 1;
  return steps.map((step, i) => i === index ? { ...step, at: Math.min(max, Math.max(min, at)) } : step);
}

const STANDS: Record<PrevisStance, string> = { stand: 'Stands', sit: 'Sits', crouch: 'Crouches', kneel: 'Kneels', lie: 'Lies' };
const TURNS: Record<PrevisStance, string> = { stand: 'Stands up', sit: 'Sits down', crouch: 'Crouches', kneel: 'Kneels', lie: 'Lies down' };

/** A name for every step, from what changes in it. */
export function stepWords(person: PrevisObject, everybody: readonly PrevisObject[]): string[] {
  const steps = stepsOf(person);
  const others = everybody.filter((object) => object.kind === 'actor' && object.name !== person.name);
  const nearest = (place: Place, at: number) => Math.min(...others.map((object) => flat(place, samplePrevisObject(object, at).position.toArray() as Place)));
  return steps.map((step, i) => {
    const stance = stanceAt(person, steps, i);
    if (i === 0) return STANDS[stance];
    const before = steps[i - 1];
    if (stance !== stanceAt(person, steps, i - 1)) return TURNS[stance];
    if (walksTo(steps, i)) {
      const closer = others.length ? nearest(before.position, step.at) - nearest(step.position, step.at) : 0;
      return closer > 0.2 ? 'Steps closer' : closer < -0.2 ? 'Steps away' : 'Walks';
    }
    const who = looksAt(person, i);
    if (who && who !== looksAt(person, i - 1)) return `Looks at ${who}`;
    const turned = ((step.facingDeg ?? before.facingDeg ?? 0) - (before.facingDeg ?? step.facingDeg ?? 0)) % 360;
    return Math.abs(turned) > 5 ? 'Turns' : 'Stays';
  });
}
