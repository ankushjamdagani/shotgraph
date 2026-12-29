/** Where the page is among the steps of the film, for the outline in the header. */

/** The ruler under the header, which the page starts below. */
export const RULER_HEIGHT = 10;
/** How far the ruler moves, and is dragged, from one step to the next. A whole number of its long marks. */
export const STEP_LENGTH = 144;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** The value at a fractional place in a list. */
const between = (list: readonly number[], at: number) => {
  const k = clamp(Math.floor(at), 0, Math.max(0, list.length - 2));
  return list.length < 2 ? list[0] : list[k] + (list[k + 1] - list[k]) * (at - k);
};

/** What one step has on the page, from the top of what is seen: its box, or how far the pinned stage turns to it. */
export type StepPlace = { top: number; bottom: number } | undefined;

/** How much of the screen each step fills; together 1. `turned` splits the stage's part between Shots and Edit. */
export function screenShares(places: readonly StepPlace[], height: number, stage?: { at: number; turned: number }): number[] {
  const seen = places.map((place) => (place ? Math.max(0, Math.min(height, place.bottom) - Math.max(0, place.top)) : 0));
  if (stage) {
    const edit = seen[stage.at] * clamp(stage.turned, 0, 1);
    seen[stage.at] -= edit;
    seen[stage.at + 1] += edit;
  }
  const total = seen.reduce((sum, value) => sum + value, 0);
  return total > 0 ? seen.map((value) => value / total) : places.map((_, i) => (i === 0 ? 1 : 0));
}

/** The place between the steps that the screen shows: 2.5 is halfway from the third to the fourth. */
export const placeOf = (shares: readonly number[]) => shares.reduce((sum, share, i) => sum + share * i, 0);

/**
 * Where a drag of `steps` leads to from scroll position `from`. `stops` are the positions where the steps on the page
 * start, and the page's end.
 */
export function draggedTo(stops: readonly number[], from: number, steps: number): number {
  const last = stops.length - 1;
  const here = Math.max(0, stops.filter((stop) => stop <= from).length - 1);
  const into = here < last ? (from - stops[here]) / (stops[here + 1] - stops[here]) : 0;
  return between(stops, clamp(here + into + steps, 0, last));
}
