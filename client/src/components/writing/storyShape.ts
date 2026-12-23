import type { StoryStructure } from '../../../../server/src/domain/story';

export interface StoryShape {
  /** Finishes "told in …". */
  told: string;
  /** Opening, middle and ending: what each is called, and the share of the runtime at which it starts. */
  parts: readonly [StoryPart, StoryPart, StoryPart];
  /** What to ask in an empty part, where the usual questions do not fit. */
  prompts?: readonly [string, string, string];
  /** Tension from 0 to 1 at a share of the runtime. */
  tension: (t: number) => number;
}
export type StoryPart = readonly [name: string, at: number];

/** What to ask in each part while it is empty. */
export const PART_PROMPTS = ['How does it start?', 'What gets harder?', 'How does it end?'] as const;

const mix = (a: number, b: number, t: number) => a + (b - a) * Math.max(0, Math.min(1, t));

/** Page only: a model gets these shapes in words, from `describeStructure` in domain/story.ts. Keep the two in step. */
export const STORY_SHAPES: Record<StoryStructure, StoryShape> = {
  three_act: {
    told: 'three acts',
    parts: [['Setup', 0], ['Confrontation', 0.25], ['Resolution', 0.77]],
    tension: (t) =>
      t < 0.25 ? mix(0.12, 0.34, t / 0.25) : t < 0.77 ? mix(0.34, 0.97, ((t - 0.25) / 0.52) ** 1.5) : mix(0.97, 0.24, (t - 0.77) / 0.23),
  },
  slow_burn: {
    told: 'a slow burn',
    parts: [['Quiet', 0], ['Pressure', 0.42], ['Release', 0.84]],
    tension: (t) => 0.08 + 0.9 * t ** 2.6,
  },
  fast_escalation: {
    told: 'a fast escalation',
    parts: [['Trigger', 0], ['Worse', 0.2], ['Worst', 0.6]],
    tension: (t) => 0.2 + 0.16 * Math.floor(Math.min(0.99, t) / 0.2) + (Math.min(0.99, t) % 0.2) * 0.5,
  },
  twist_reveal: {
    told: 'a twist reveal',
    parts: [['Assume', 0], ['Doubt', 0.4], ['Reveal', 0.74]],
    tension: (t) => (t < 0.4 ? 0.3 : t < 0.74 ? mix(0.3, 0.5, (t - 0.4) / 0.34) : mix(0.98, 0.68, (t - 0.74) / 0.26)),
  },
  loop: {
    told: 'a loop',
    parts: [['Start', 0], ['Away', 0.2], ['Back', 0.8]],
    tension: (t) => 0.22 + 0.68 * Math.max(0, Math.sin(Math.PI * t)) ** 1.4,
  },
  heros_journey: {
    told: 'a hero’s journey',
    parts: [['Call', 0], ['Trials', 0.22], ['Return', 0.8]],
    tension: (t) =>
      t < 0.22 ? mix(0.2, 0.5, t / 0.22)
        : t < 0.55 ? mix(0.5, 0.16, (t - 0.22) / 0.33)
          : t < 0.8 ? mix(0.16, 0.97, (t - 0.55) / 0.25)
            : mix(0.97, 0.5, (t - 0.8) / 0.2),
  },
  problem_solution: {
    told: 'problem and solution',
    parts: [['Problem', 0], ['Attempt', 0.34], ['Solution', 0.72]],
    tension: (t) =>
      t < 0.34 ? mix(0.72, 0.92, t / 0.34) : t < 0.72 ? mix(0.92, 0.6, (t - 0.34) / 0.38) : mix(0.6, 0.12, (t - 0.72) / 0.28),
  },
  viral_hook: {
    told: 'a viral hook',
    parts: [['Hook', 0], ['Why', 0.16], ['Payoff', 0.8]],
    prompts: ['What stops someone scrolling?', 'Why do they keep watching?', 'What do they get for staying?'],
    tension: (t) => (t < 0.16 ? mix(0.98, 0.4, t / 0.16) : t < 0.8 ? mix(0.4, 0.55, (t - 0.16) / 0.64) : mix(0.55, 0.95, (t - 0.8) / 0.2)),
  },
  rhythmic_pulse: {
    told: 'a rhythmic pulse',
    parts: [['Beat', 0], ['Break', 0.5], ['Beat', 0.67]],
    prompts: ['What pattern do we fall into?', 'What breaks it?', 'How does it come back changed?'],
    tension: (t) => (t > 0.5 && t < 0.67 ? 0.16 : 0.3 + 0.62 * Math.abs(Math.sin(t * Math.PI * 6))),
  },
};

const BREAK = /\n[ \t]*\n/;

/** Which parts have text: opening, middle and ending. */
export type WrittenParts = readonly [boolean, boolean, boolean];

export interface StoryText {
  opening: string;
  middle: string;
  /** Where the middle starts in the stored synopsis. */
  middleStart: number;
}

/**
 * The stored synopsis is one text: its first paragraph is the opening and the rest is the middle. One without a
 * break (written in Nodes, or by an older prompt) is divided for the page at the sentence nearest the structure's
 * break. The stored text changes only when someone edits it.
 */
export function splitSynopsis(text: string, structure: StoryStructure): StoryText {
  const found = BREAK.exec(text);
  let end = found?.index ?? text.length;
  let from = found ? found.index + found[0].length : text.length;
  if (!found) {
    const { parts } = STORY_SHAPES[structure];
    const share = parts[1][1] / parts[2][1];
    const starts = [...new Intl.Segmenter(undefined, { granularity: 'sentence' }).segment(text)].map(({ index }) => index).slice(1);
    if (starts.length) {
      const off = (at: number) => Math.abs(at / text.length - share);
      end = from = starts.reduce((best, at) => (off(at) < off(best) ? at : best));
    }
  }
  from += text.slice(from).length - text.slice(from).trimStart().length;
  return { opening: text.slice(0, end).trimEnd(), middle: text.slice(from), middleStart: from };
}

/** Keeps the break when there is no middle yet, so a long opening is not divided the next time it is read. */
export const joinSynopsis = (opening: string, middle: string) => (opening || middle ? `${opening}\n\n${middle}` : '');

/** Adds a passage after the middle, also when the story so far is one paragraph. */
export function addToMiddle(text: string, passage: string, structure: StoryStructure) {
  const { opening, middle } = splitSynopsis(text, structure);
  return joinSynopsis(opening, [middle.trimEnd(), passage].filter(Boolean).join('\n\n'));
}

/** Opening, middle and ending get fixed shares of the width, so a short part still has room for its text. */
export const COLUMN_SHARES = [0.3, 0.4, 0.3] as const;
export const CURVE_ROWS = { above: 13, under: 17 } as const;
export const CURVE_ROW_PX = 12;

const stops = ({ parts }: StoryShape) => [0, parts[1][1], parts[2][1], 1];

/** The share of the runtime shown at a share of the width: each part's stretch fills its own column. */
export function timeAt(shape: StoryShape, x: number) {
  const at = stops(shape);
  const [first, second] = COLUMN_SHARES;
  const column = x < first ? 0 : x < first + second ? 1 : 2;
  const left = [0, first, first + second][column];
  return at[column] + ((x - left) / COLUMN_SHARES[column]) * (at[column + 1] - at[column]);
}

/** How far above the bottom each part's text has to end to stand on the curve below it. */
export function standHeights(shape: StoryShape): number[] {
  const at = stops(shape);
  return [0, 1, 2].map((part) => {
    let top = 0;
    for (let i = 0; i < 40; i++) top = Math.max(top, shape.tension(at[part] + (at[part + 1] - at[part]) * (i / 40)));
    return (Math.max(1, Math.round(top * (CURVE_ROWS.under - 1))) + 1) * CURVE_ROW_PX + 22;
  });
}

const noise = (x: number, y: number) => Math.abs(Math.sin(x * 12.98 + y * 78.23) * 43758.5) % 1;

/** The curve as text in three layers, one per colour. What is not written yet is only an outline. */
export function drawTension(shape: StoryShape, columns: number, rows: number, written: WrittenParts) {
  const lines = { fill: [] as string[], edge: [] as string[], ghost: [] as string[] };
  const [, [, middleAt], [, endingAt]] = shape.parts;
  for (let row = rows - 1; row >= 0; row--) {
    let fill = '';
    let edge = '';
    let ghost = '';
    for (let column = 0; column < columns; column++) {
      const t = timeAt(shape, column / columns);
      const top = Math.max(1, Math.round(shape.tension(t) * (rows - 1)));
      const grain = noise(column, row);
      const outline = !written[t >= endingAt ? 2 : t >= middleAt ? 1 : 0];
      const on = row === top;
      const under = row < top;
      edge += on && !outline ? '*' : ' ';
      ghost += outline && on ? '*' : outline && under && grain > 0.94 ? '.' : ' ';
      fill += outline || !under || grain < 0.5 - 0.42 * (row / top) ? ' ' : grain > 0.95 ? ':' : '/';
    }
    lines.fill.push(fill);
    lines.edge.push(edge);
    lines.ghost.push(ghost);
  }
  return { fill: lines.fill.join('\n'), edge: lines.edge.join('\n'), ghost: lines.ghost.join('\n') };
}

/** A small line of the same curve, for the structure menu. */
export function sparkline({ tension }: StoryShape, width = 60, height = 20) {
  const points = Array.from({ length: 29 }, (_, i) => `${(1 + (i * (width - 2)) / 28).toFixed(1)} ${(height - 2 - (height - 4) * tension(i / 28)).toFixed(1)}`);
  return `M${points.join('L')}`;
}

