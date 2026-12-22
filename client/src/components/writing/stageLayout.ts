/**
 * Geometry for the film stage: scene boxes on the left, one frame per shot beside them, and the scroll that
 * walks the frames from shots to previs to takes and into one timeline. Pure: same scroll, same picture.
 */

export type StageStep = 'shots' | 'previs' | 'takes' | 'cut';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const STAGE = {
  top: 24,
  bottom: 12,
  rowGap: 10,
  frameGap: 8,
  boxGap: 16,
  /** Room kept beside the rows of frames when any scene has a note there. */
  endWidth: 100,
  /** Below this, rows stop sharing the height equally and the scene in focus is magnified. */
  minRow: 88,
  stripHeight: 72,
  headerHeight: 26,
  laneHeight: 24,
  /** Scroll for which a finished step holds still. */
  hold: 110,
} as const;

export const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const ease = (t: number) => {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
};

export interface StagePlan {
  sceneCount: number;
  spans: Record<StageStep, { from: number; to: number }>;
  /** Scroll distance the stage stays pinned for. */
  length: number;
}

/** Scroll in which the focus travels back up to the first scene between two steps. */
const rewind = (sceneCount: number) => Math.max(110, sceneCount * 12);

/**
 * Where each step happens along the scroll, in pixels after the stage pins. It pins under the end of the script,
 * which takes `lead` pixels to leave, and the shots load behind it. Longer films get more scroll per step; a step nobody has worked on
 * yet passes quickly.
 */
export function planStage(
  sceneCount: number,
  made: { previs: boolean; takes: boolean },
  lead: number,
): StagePlan {
  const sweep = Math.max(420, sceneCount * 90);
  const between = STAGE.hold + rewind(sceneCount);
  const shots = { from: 0, to: lead + 120 };
  const previs = { from: shots.to + 2 * STAGE.hold, to: 0 };
  previs.to = previs.from + (made.previs ? sweep : 260);
  const takes = { from: previs.to + between, to: 0 };
  takes.to = takes.from + (made.takes ? sweep : 260);
  const cut = { from: takes.to + 2 * STAGE.hold, to: 0 };
  cut.to = cut.from + 640;
  return { sceneCount, spans: { shots, previs, takes, cut }, length: cut.to + 60 };
}

export interface StageMoment {
  progress: Record<StageStep, number>;
  /** Fractional index of the scene the current step is passing through. */
  focus: number;
  step: StageStep;
}

/** Shots load from the last scene up; every later step runs from the first scene down, gliding back between them. */
export function stageAt(plan: StagePlan, scroll: number): StageMoment {
  const { spans } = plan;
  const at = (step: StageStep) => clamp01((scroll - spans[step].from) / (spans[step].to - spans[step].from));
  const progress = { shots: at('shots'), previs: at('previs'), takes: at('takes'), cut: at('cut') };
  const last = Math.max(0, plan.sceneCount - 1);
  const travelled = (q: number) => Math.min(last, Math.max(0, q * (last + 2) - 1));
  const back = (end: number) => last * (1 - clamp01((scroll - end - STAGE.hold) / rewind(plan.sceneCount)));
  const focus =
    progress.takes > 0
      ? travelled(progress.takes)
      : progress.previs === 1
        ? back(spans.previs.to)
        : progress.previs > 0
          ? travelled(progress.previs)
          : last * (1 - progress.shots);
  const step: StageStep =
    progress.cut > 0.5 ? 'cut' : progress.takes > 0.5 ? 'takes' : progress.previs > 0.5 ? 'previs' : 'shots';
  return { progress, focus, step };
}

/** How far one shot is through a step's sweep. Shots within a scene follow each other closely. */
export function sweepAt(progress: number, scene: number, shot: number, sceneCount: number): number {
  return ease(progress * (sceneCount + 0.8) - scene - Math.min(0.8, shot * 0.16));
}

/**
 * Rows that always fill the stage. Short films share it equally; long films magnify the scene in focus.
 * `opened` is how far each scene's card is expanded (0 to 1): an open one takes most of the height, and the
 * others give it up in proportion.
 */
export function stageRows(
  sceneCount: number,
  stageHeight: number,
  focus: number,
  opened: readonly number[] = [],
): Array<{ y: number; h: number }> {
  if (sceneCount === 0) return [];
  const height = Math.max(0, stageHeight - STAGE.top - STAGE.bottom);
  const equal = height / sceneCount;
  let heights: number[];
  if (equal >= STAGE.minRow) {
    heights = Array.from({ length: sceneCount }, () => equal);
  } else {
    const big = Math.max(equal, Math.min(170, height * 0.3));
    const weights = Array.from({ length: sceneCount }, (_, i) => clamp01(1 - Math.abs(i - focus) / 1.8));
    const total = weights.reduce((sum, w) => sum + w, 0);
    const thin = (height - big * total) / (sceneCount - total);
    heights = weights.map((w) => (thin > 0 ? mix(thin, big, w) : equal));
  }
  if (sceneCount > 1) {
    const base = heights;
    const opening = base.map((_, i) => opened[i] ?? 0);
    const rest = 1 - Math.min(1, opening.reduce((sum, t) => sum + t, 0));
    heights = base.map((h, i) =>
      opening.reduce((sum, t, k) => {
        if (t === 0) return sum;
        const big = Math.max(base[k], height * 0.6);
        return sum + t * (i === k ? big : (h * (height - big)) / (height - base[k]));
      }, h * rest),
    );
  }
  let y: number = STAGE.top;
  return heights.map((h) => {
    const row = { y, h };
    y += h;
    return row;
  });
}

/** Height kept under a scene's frames for their name, and what is heard in them; closes up as a row gets thin. */
export const captionHeight = (row: number, lines: number) =>
  (lines > 0 ? 22 * clamp01((row - 70) / 18) : 0) + (lines > 1 ? 18 * clamp01((row - 140) / 20) : 0);

/** The window a scene's frames are seen through; a scene with more of them scrolls sideways inside it. */
export function frameView(width: number, boxWidth: number, endWidth: number): { x: number; w: number } {
  const x = boxWidth + STAGE.boxGap;
  return { x, w: Math.max(40, width - x - endWidth) };
}

/**
 * A shot's frame, with x measured from the start of its row's frames. Frames keep the film's shape and take
 * the full height of the row, short only of being too wide to see whole.
 */
export function frameRect(
  row: { y: number; h: number },
  shot: number,
  options: { viewWidth: number; aspect: number; captionLines: number },
): Rect {
  const gap = Math.min(STAGE.rowGap, row.h * 0.2);
  const room = Math.max(2, row.h - gap - captionHeight(row.h, options.captionLines));
  const h = Math.min(room, options.viewWidth / options.aspect);
  const w = h * options.aspect;
  return { x: shot * (w + Math.min(STAGE.frameGap, w * 0.2)), y: row.y, w, h };
}

/** Every clip side by side, sized by duration, at the foot of the stage where the editor follows. */
export function stripRects(
  clips: ReadonlyArray<{ durationSec: number }>,
  options: { width: number; stageHeight: number; laneCount: number },
): Rect[] {
  const total = clips.reduce((sum, clip) => sum + clip.durationSec, 0) || 1;
  const y = options.stageHeight - STAGE.bottom - options.laneCount * STAGE.laneHeight - STAGE.stripHeight;
  let elapsed = 0;
  return clips.map((clip) => {
    const x = (elapsed / total) * options.width;
    elapsed += clip.durationSec;
    return { x, y, w: Math.max(2, (clip.durationSec / total) * options.width - 2), h: STAGE.stripHeight };
  });
}

/** The scene's header above its clips on the finished strip. */
export function headerRect(clips: readonly Rect[]): Rect {
  const first = clips[0];
  const last = clips[clips.length - 1];
  return { x: first.x, y: first.y - STAGE.headerHeight - 6, w: last.x + last.w - first.x, h: STAGE.headerHeight };
}

/**
 * One frame or scene box on its way to the strip. It first spreads sideways to its place in time, so the rows
 * read as a staircase, and only then drops onto the strip.
 */
export function foldIntoStrip(
  from: Rect,
  to: Rect,
  row: { y: number; h: number },
  t: number,
  part: 'frame' | 'header',
): Rect {
  const spread = ease(t / 0.55);
  const drop = ease((t - 0.45) / 0.55);
  // In the staircase the header sits over its own frames.
  const over = Math.min(STAGE.headerHeight, row.h * 0.4);
  const rowY = part === 'header' ? from.y : from.y + over + 4;
  const rowH = part === 'header' ? over : Math.max(4, Math.min(STAGE.stripHeight, row.h - over - 10));
  return {
    x: mix(from.x, to.x, spread),
    y: mix(mix(from.y, rowY, spread), to.y, drop),
    w: mix(from.w, to.w, spread),
    h: mix(mix(from.h, rowH, spread), to.h, drop),
  };
}

/**
 * Scene cards beside the script. Each starts level with its scene and scrolls with it, then stays once it
 * reaches its row in the list. A card fills the space down to the next one, or to the foot of the stage, and
 * gives it up as the next arrives. `track` is where it starts in the script, `y` where it is on screen.
 */
export function cardsBesideScript(
  rows: ReadonlyArray<{ y: number; h: number }>,
  /** Top of each scene, measured from the top of the script. */
  sceneTops: readonly number[],
  /** How far the script has scrolled past the top of the page. */
  scrolled: number,
  /** Foot of the stage. */
  bottom: number,
): Array<{ track: number; y: number; h: number }> {
  let free = Number.NEGATIVE_INFINITY;
  const cards = rows.map((row, i) => {
    // A scene shorter than its card holds the next one down.
    const track = Math.max(sceneTops[i], free);
    free = track + row.h;
    return { track, y: Math.max(row.y, track - scrolled), h: row.h };
  });
  return cards.map((card, i) => ({ ...card, h: Math.max(card.h, Math.min(cards[i + 1]?.y ?? bottom, bottom) - card.y) }));
}

/**
 * How far a shot has appeared, in place. A row starts once the end of the script has passed above it, so rows
 * fill from the bottom up; its shots follow one another from left to right.
 */
export function shotArrival(rowTop: number, scriptEnd: number, position: number, visible: number): number {
  const wait = Math.min(70, 160 / Math.max(1, visible - 1));
  return clamp01((rowTop - scriptEnd - Math.min(position, visible - 1) * wait) / 90);
}
