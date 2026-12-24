/** The outline as a lens ring seen from the front: steps lie on its rim, and the ones turned away look smaller. */

export const RING_HEIGHT = 38;
/** Degrees every step keeps, and what the steps on screen share on top. */
const KEEP = 7.6;
const SHARED = 38;
/** From this angle on the rim runs straight, so the scale reaches the window's edge however wide it is. */
const FLAT = 60;
/** Below this the names at the ends would run into each other. */
const MIN_RADIUS = 500;
const FONT = { near: 14, far: 11 };
const RAD = Math.PI / 180;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** The value at a fractional place in a list. */
const between = (list: readonly number[], at: number) => {
  const k = clamp(Math.floor(at), 0, Math.max(0, list.length - 2));
  return list.length < 2 ? list[0] : list[k] + (list[k + 1] - list[k]) * (at - k);
};

export interface RingStep {
  x: number;
  width: number;
  font: number;
  /** Strength of the line above it: 0 while it is off screen. */
  line: number;
}

/** Where everything lies, measured from the middle. `turnTo` brings a step, or a place between two, to the middle whatever is on screen. */
export function ringLayout(shares: readonly number[], half: number, turnTo?: number): { steps: RingStep[]; ticks: string } {
  const radius = Math.max(MIN_RADIUS, half * 0.98);
  const at = (angle: number) => {
    const size = Math.abs(angle);
    const out = size < FLAT ? Math.sin(size * RAD) : Math.sin(FLAT * RAD) + (size - FLAT) * RAD * Math.cos(FLAT * RAD);
    return Math.sign(angle) * radius * out;
  };
  // A narrow window leaves room for the names beside the current one.
  const shared = SHARED * Math.min(1, half / MIN_RADIUS);
  const arcs = shares.map((share) => KEEP + share * shared);
  const edges = arcs.reduce((all, arc) => [...all, all[all.length - 1] + arc], [0]);
  const middles = arcs.map((arc, i) => edges[i] + arc / 2);
  const centre = turnTo === undefined ? shares.reduce((sum, share, i) => sum + share * middles[i], 0) : between(middles, turnTo);

  const steps = shares.map((share, i) => {
    const x = at(edges[i] - centre);
    return {
      x,
      width: at(edges[i + 1] - centre) - x,
      font: Math.max(FONT.far, FONT.near * Math.cos(Math.min(FLAT, Math.abs(middles[i] - centre)) * RAD)),
      line: share > 0.02 ? 0.3 + share * 0.7 : 0,
    };
  });

  let ticks = '';
  const tick = (x: number, long: boolean) => { ticks += `M${x.toFixed(1)} 0v${long ? 9 : 5}`; };
  arcs.forEach((arc, i) => {
    for (let k = 0; k < 8; k++) tick(at(edges[i] + (arc * k) / 8 - centre), k === 0);
  });
  // The scale goes on past the first and last step to both edges of the window.
  for (const side of [-1, 1]) {
    const end = (side < 0 ? 0 : edges[edges.length - 1]) - centre;
    for (let k = side < 0 ? 1 : 0; ; k++) {
      const x = at(end + side * k * 0.95);
      if (side * x > half) break;
      tick(x, k % 8 === 0);
    }
  }
  return { steps, ticks };
}

/** What one step has on the page, from the top of what is seen: its box, or how far the pinned stage turns to it. */
export type StepPlace = { top: number; bottom: number } | undefined;

/** How much of the screen each step fills; together 1. `turned` splits the stage's part between its own steps. */
export function screenShares(places: readonly StepPlace[], height: number, stage?: { at: number; turned: readonly number[] }): number[] {
  const seen = places.map((place) => (place ? Math.max(0, Math.min(height, place.bottom) - Math.max(0, place.top)) : 0));
  if (stage) {
    const whole = seen[stage.at];
    let left = 1;
    // The last one turned to has the screen; each before it keeps what that one has not taken.
    for (let k = stage.turned.length - 1; k >= 0; k--) {
      const part = left * clamp(stage.turned[k], 0, 1);
      seen[stage.at + 1 + k] += whole * part;
      left -= part;
    }
    seen[stage.at] = whole * left;
  }
  const total = seen.reduce((sum, value) => sum + value, 0);
  return total > 0 ? seen.map((value) => value / total) : places.map((_, i) => (i === 0 ? 1 : 0));
}

/**
 * Where a drag of `steps` leads to from scroll position `from`. `stops` are the positions where the steps on the page
 * start, and the page's end. `past` is how many steps the drag goes on after that end.
 */
export function draggedTo(stops: readonly number[], from: number, steps: number): { top: number; past: number } {
  const last = stops.length - 1;
  const here = Math.max(0, stops.filter((stop) => stop <= from).length - 1);
  const into = here < last ? (from - stops[here]) / (stops[here + 1] - stops[here]) : 0;
  const wanted = Math.max(0, here + into + steps);
  return { top: between(stops, Math.min(last, wanted)), past: Math.max(0, wanted - last) };
}
