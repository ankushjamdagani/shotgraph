/**
 * Geometry for the film stage: scene boxes on the left, one frame per shot beside them, and the scroll that
 * walks the frames from shots to previs to takes and into the timeline of the editor. Pure: same scroll, same picture.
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
  /** Where the rows start once the step's title is above them: as far down as the script starts under its own. */
  titledTop: 80,
  bottom: 12,
  rowGap: 16,
  frameGap: 8,
  boxGap: 16,
  /** Room kept beside the rows of frames when any scene has a note there. */
  endWidth: 100,
  /** Below this, rows stop sharing the height equally and the scene in focus is magnified. */
  minRow: 88,
  /** The tallest a picture gets in its row; short films leave the rest of the stage empty. */
  maxFrame: 142,
  /** A portrait film's frames may be taller, so a shot can still be described and worked on in one. */
  minFrameWidth: 116,
  /** The editor's own timeline: the column with the names of its tracks, and its clips. */
  trackLabels: 112,
  trackHeight: 116,
  /** Scroll for which a finished step holds still. */
  hold: 110,
} as const;

const CAPTION = 22;

export const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const ease = (t: number) => {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
};

export interface StagePlan {
  sceneCount: number;
  /** The scenes shown in each later step. None: the film is not there yet, and the step takes no scroll. */
  scenes: { previs: readonly number[]; takes: readonly number[] };
  spans: Record<StageStep, { from: number; to: number }>;
  /** Scroll distance the stage stays pinned for. */
  length: number;
}

/** Scroll in which the focus travels back up to the first scene between two steps. */
const rewind = (sceneCount: number) => Math.max(110, sceneCount * 12);

/**
 * Where each step happens along the scroll, in pixels after the stage pins. It pins under the end of the script,
 * which takes `lead` pixels to leave, and the shots load behind it. Longer films get more scroll per step.
 */
export function planStage(
  sceneCount: number,
  steps: { previs: readonly number[]; takes: readonly number[]; cut: boolean },
  lead: number,
): StagePlan {
  const sweep = Math.max(420, sceneCount * 90);
  const shots = { from: 0, to: lead + 120 };
  let end = shots.to;
  const next = (present: boolean, wait: number, distance: number) => {
    if (!present) return { from: end, to: end };
    const span = { from: end + wait, to: end + wait + distance };
    end = span.to;
    return span;
  };
  const previs = next(steps.previs.length > 0, 2 * STAGE.hold, sweep);
  const takes = next(steps.takes.length > 0, STAGE.hold + rewind(sceneCount), sweep);
  const cut = next(steps.cut, 2 * STAGE.hold, 640);
  return {
    sceneCount,
    scenes: { previs: steps.previs, takes: steps.takes },
    spans: { shots, previs, takes, cut },
    length: end + (steps.cut ? 60 : STAGE.hold),
  };
}

export interface StageMoment {
  progress: Record<StageStep, number>;
  /** Fractional index of the scene the current step is passing through. */
  focus: number;
  /** How much of its row each scene keeps, 0 to 1. Scenes that have not come this far leave theirs to the others. */
  presence: number[];
  step: StageStep;
}

/** Shots load from the last scene up; every later step runs from the first scene down, gliding back between them. */
export function stageAt(plan: StagePlan, scroll: number): StageMoment {
  const { spans, scenes, sceneCount } = plan;
  const at = (step: StageStep) =>
    spans[step].to > spans[step].from ? clamp01((scroll - spans[step].from) / (spans[step].to - spans[step].from)) : 0;
  const progress = { shots: at('shots'), previs: at('previs'), takes: at('takes'), cut: at('cut') };
  const last = Math.max(0, sceneCount - 1);
  /** The scene at a fractional position among those in a step. */
  const among = (list: readonly number[], position: number) => {
    const p = Math.min(list.length - 1, Math.max(0, position));
    const i = Math.floor(p);
    return mix(list[i], list[Math.min(list.length - 1, i + 1)], p - i);
  };
  const travelled = (list: readonly number[], q: number) => among(list, q * (list.length + 1) - 1);
  const back = (list: readonly number[], end: number) =>
    among(list, (list.length - 1) * (1 - clamp01((scroll - end - STAGE.hold) / rewind(sceneCount))));
  const focus =
    progress.takes > 0
      ? travelled(scenes.takes, progress.takes)
      : progress.previs === 1
        ? back(scenes.previs, spans.previs.to)
        : progress.previs > 0
          ? travelled(scenes.previs, progress.previs)
          : last * (1 - progress.shots);
  // Rows close up while the step before holds still, and all come back on the way to the timeline.
  const arriving = (step: 'previs' | 'takes') =>
    scenes[step].length > 0 ? ease((scroll - (spans[step].from - STAGE.hold)) / STAGE.hold) : 0;
  const gone = { previs: arriving('previs'), takes: arriving('takes'), cut: ease(progress.cut / 0.3) };
  const presence = Array.from({ length: sceneCount }, (_, i) => {
    const inPrevis = mix(1, scenes.previs.includes(i) ? 1 : 0, gone.previs);
    const inTakes = mix(inPrevis, scenes.takes.includes(i) ? 1 : 0, gone.takes);
    return mix(inTakes, 1, gone.cut);
  });
  const step: StageStep =
    progress.cut > 0.5 ? 'cut' : progress.takes > 0.5 ? 'takes' : progress.previs > 0.5 ? 'previs' : 'shots';
  return { progress, focus, presence, step };
}

/**
 * How far one shot is through a step's sweep. `scene` counts only the scenes in the step. Shots within a scene
 * follow each other closely.
 */
export function sweepAt(progress: number, scene: number, shot: number, sceneCount: number): number {
  return ease(progress * (sceneCount + 0.8) - scene - Math.min(0.8, shot * 0.16));
}

/** The tallest a frame gets. When one more would only just miss the edge of the view, all give up a little so it fits whole. */
function frameLimit(aspect: number, viewWidth: number): number {
  const most = Math.round(Math.max(STAGE.maxFrame, STAGE.minFrameWidth / aspect));
  const shown = Math.ceil((viewWidth + STAGE.frameGap) / (most * aspect + STAGE.frameGap));
  const fitting = Math.floor(((viewWidth - (shown - 1) * STAGE.frameGap) / shown / aspect) * 10) / 10;
  return fitting >= Math.max(most * 0.9, STAGE.minFrameWidth / aspect) ? Math.min(most, fitting) : most;
}

/** The tallest a scene's row gets, for the shape of the film. */
export const rowLimit = (aspect: number, captioned: boolean, viewWidth: number) =>
  frameLimit(aspect, viewWidth) + STAGE.rowGap + (captioned ? CAPTION : 0);

/**
 * Rows that share the stage, none taller than `limit`. Short films share it equally; long films magnify the scene in focus.
 * `opened` is how far each scene's card is expanded (0 to 1): an open one takes most of the height, and the
 * others give it up in proportion. `presence` is how much of its row each scene keeps; the others share the rest.
 * `top` is where the first row starts.
 */
export function stageRows(
  sceneCount: number,
  stageHeight: number,
  focus: number,
  opened: readonly number[] = [],
  presence?: readonly number[],
  limit = Number.POSITIVE_INFINITY,
  top: number = STAGE.top,
): Array<{ y: number; h: number }> {
  if (sceneCount === 0) return [];
  const height = Math.max(0, stageHeight - top - STAGE.bottom);
  const kept = Array.from({ length: sceneCount }, (_, i) => presence?.[i] ?? 1);
  const count = Math.max(1, kept.reduce((sum, p) => sum + p, 0));
  const equal = Math.min(limit, height / count);
  let heights: number[];
  if (equal >= STAGE.minRow) {
    heights = kept.map((p) => p * equal);
  } else {
    const big = Math.max(equal, Math.min(170, height * 0.3));
    const weights = Array.from({ length: sceneCount }, (_, i) => clamp01(1 - Math.abs(i - focus) / 1.8));
    const total = weights.reduce((sum, w, i) => sum + w * kept[i], 0);
    const thin = (height - big * total) / (count - total);
    heights = weights.map((w, i) => kept[i] * (thin > 0 ? mix(thin, big, w) : equal));
  }
  if (opened.some((t) => t > 0)) {
    const base = heights;
    const total = base.reduce((sum, h) => sum + h, 0);
    const opening = base.map((_, i) => opened[i] ?? 0);
    const rest = 1 - Math.min(1, opening.reduce((sum, t) => sum + t, 0));
    heights = base.map((h, i) =>
      opening.reduce((sum, t, k) => {
        if (t === 0) return sum;
        const big = Math.max(base[k], height * 0.6);
        // Capped rows leave room below, which an open card takes before the others give any up.
        const others = total - base[k];
        return sum + t * (i === k ? big : h * Math.min(1, others > 0 ? (height - big) / others : 1));
      }, h * rest),
    );
  }
  let y = top;
  return heights.map((h) => {
    const row = { y, h };
    y += h;
    return row;
  });
}

/** Height kept under a scene's frames for their name; closes up as a row gets thin. */
export const captionHeight = (row: number, captioned: boolean) => (captioned ? CAPTION * clamp01((row - 70) / 18) : 0);

/** The window a scene's frames are seen through; a scene with more of them scrolls sideways inside it. */
export function frameView(width: number, boxWidth: number, endWidth: number): { x: number; w: number } {
  const x = boxWidth + STAGE.boxGap;
  return { x, w: Math.max(40, width - x - endWidth) };
}

/**
 * A shot's frame, with x measured from the start of its row's frames. Frames keep the film's shape and take
 * the full height of the row, up to the limit: an opened card's row is taller, its frames are not.
 */
export function frameRect(
  row: { y: number; h: number },
  shot: number,
  options: { viewWidth: number; aspect: number; captioned: boolean },
): Rect {
  const gap = Math.min(STAGE.rowGap, row.h * 0.2);
  const room = Math.max(2, row.h - gap - captionHeight(row.h, options.captioned));
  const h = Math.min(room, options.viewWidth / options.aspect, frameLimit(options.aspect, options.viewWidth));
  const w = h * options.aspect;
  return { x: shot * (w + Math.min(STAGE.frameGap, w * 0.2)), y: row.y, w, h };
}

/** Every clip side by side, sized by duration: where the timeline will be, until the editor has opened and says so itself. */
export function stripRects(clips: ReadonlyArray<{ durationSec: number }>, options: { width: number; stageHeight: number }): Rect[] {
  const total = clips.reduce((sum, clip) => sum + clip.durationSec, 0) || 1;
  const width = Math.max(40, options.width - STAGE.trackLabels);
  let elapsed = 0;
  return clips.map((clip) => {
    const x = STAGE.trackLabels + (elapsed / total) * width;
    elapsed += clip.durationSec;
    return { x, y: options.stageHeight * 0.6, w: Math.max(2, (clip.durationSec / total) * width - 2), h: STAGE.trackHeight };
  });
}

/** A rect part of the way to another. */
export const blend = (from: Rect, to: Rect, t: number): Rect => ({
  x: mix(from.x, to.x, t),
  y: mix(from.y, to.y, t),
  w: mix(from.w, to.w, t),
  h: mix(from.h, to.h, t),
});

/**
 * How far a shot is on its way from its row into the timeline. The last scene leaves first and, within a scene, the
 * last shot, so that no row crosses another. All have landed at `LANDED`.
 */
export function landAt(progress: number, scene: number, sceneCount: number, shotsAfter: number): number {
  const wait = ((sceneCount - 1 - scene) / Math.max(1, sceneCount - 1)) * 0.26 + Math.min(0.04, shotsAfter * 0.02);
  return ease((progress - wait) / 0.42);
}
export const LANDED = 0.72;

/** How much of each part of the editor is there. The timeline fades in over the frames that have landed on it. */
export function arrivalAt(progress: number): { tracks: number; preview: number; rest: number; ground: number } {
  const between = (from: number, to: number) => ease((progress - from) / (to - from));
  return {
    tracks: between(LANDED, 0.8),
    /** How far the preview has grown out of the shot in hand. */
    preview: between(LANDED - 0.12, 0.95),
    rest: between(0.86, 1),
    ground: between(0.9, 1),
  };
}

/**
 * Shows an element as the picture in `at`, without squeezing it: scaled to cover that rect and cut to it.
 * `rest` is where the element is by itself, and its transform origin is its top left corner.
 */
export function coverRect(rest: Rect, at: Rect): { x: number; y: number; scale: number; insetX: number; insetY: number } {
  const scale = Math.max(at.w / rest.w, at.h / rest.h);
  const overX = rest.w * scale - at.w;
  const overY = rest.h * scale - at.h;
  return {
    x: at.x - overX / 2 - rest.x,
    y: at.y - overY / 2 - rest.y,
    scale,
    insetX: overX / 2 / scale,
    insetY: overY / 2 / scale,
  };
}

/**
 * Scene cards beside the script. Each starts level with its scene and scrolls with it, then stays once it
 * reaches its row in the list. A card fills the space down to the next one, or to the end of the script, and
 * gives it up as that arrives. `track` is where it starts in the script, `y` where it is on screen.
 */
export function cardsBesideScript(
  rows: ReadonlyArray<{ y: number; h: number }>,
  /** Top of each scene, measured from the top of the script. */
  sceneTops: readonly number[],
  /** How far the script has scrolled past the top of the page. */
  scrolled: number,
  /** Foot of the stage. */
  bottom: number,
  /** Where the script ends on screen. */
  scriptEnd = bottom,
): Array<{ track: number; y: number; h: number }> {
  let free = Number.NEGATIVE_INFINITY;
  const cards = rows.map((row, i) => {
    // A scene shorter than its card holds the next one down.
    const track = Math.max(sceneTops[i], free);
    free = track + row.h;
    return { track, y: Math.max(row.y, track - scrolled), h: row.h };
  });
  return cards.map((card, i) => ({ ...card, h: Math.max(card.h, Math.min(cards[i + 1]?.y ?? scriptEnd, bottom) - card.y) }));
}

/**
 * How far a shot has appeared, in place. A row starts once the end of the script has passed above it, so rows
 * fill from the bottom up; its shots follow one another from left to right.
 */
export function shotArrival(rowTop: number, scriptEnd: number, position: number, visible: number): number {
  const wait = Math.min(70, 160 / Math.max(1, visible - 1));
  return clamp01((rowTop - scriptEnd - Math.min(position, visible - 1) * wait) / 90);
}
