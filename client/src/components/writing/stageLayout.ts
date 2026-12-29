/**
 * Geometry for the script's cards, the board of shots, and the scroll that takes its frames into the timeline of the
 * editor. Pure: same scroll, same picture.
 */

export type StageStep = 'shots' | 'cut';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const STAGE = {
  /** Where the cards beside the script stop under the top of the page, and how much is left under them. */
  top: 24,
  bottom: 12,
  /** The tallest a scene's card gets there. Below `minRow` they stop sharing the height, and the one being read is larger. */
  maxRow: 187,
  minRow: 88,
  /** The title and filters of Shots, which stay in view over its scenes. */
  header: 64,
  gap: 12,
  /** How wide a frame is meant to be, and how tall in a portrait film. */
  frameWidth: 320,
  frameHeight: 300,
  /** Narrower than this, the shots of a scene are one row that scrolls sideways. */
  rowsFrom: 620,
  /** The editor's own timeline: the column with the names of its tracks, and its clips. */
  trackLabels: 112,
  trackHeight: 116,
  /** Scroll for which the end of the board holds still before its frames leave for Edit, and for which they travel. */
  hold: 110,
  travel: 640,
} as const;

export const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const ease = (t: number) => {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
};

export interface StagePlan {
  /** Scroll, from the top of the board, over which its frames travel into the editor. */
  cut: { from: number; to: number };
  /** Scroll from the top of the board to the end of the page. */
  length: number;
}

/** The board scrolls like any page. Once its end is in view it stays, and its frames leave for the editor. */
export function planStage(boardHeight: number, viewHeight: number, withEdit: boolean): StagePlan {
  const end = Math.max(0, boardHeight - viewHeight);
  if (!withEdit) return { cut: { from: end, to: end }, length: end };
  const from = end + STAGE.hold;
  return { cut: { from, to: from + STAGE.travel }, length: from + STAGE.travel + 60 };
}

/** How far the frames are on their way at a scroll offset. */
export const travelled = ({ cut }: StagePlan, scroll: number) => (cut.to > cut.from ? clamp01((scroll - cut.from) / (cut.to - cut.from)) : 0);

/** How the frames of a scene lie: so many to a row, or on a narrow page one row that scrolls, with frames this wide. */
export function boardFrames(width: number, aspect: number): { columns: number; frameWidth?: undefined } | { columns?: undefined; frameWidth: number } {
  if (width < STAGE.rowsFrom) return { frameWidth: Math.round(Math.min(258, width * 0.72, Math.max(150, 230 * aspect))) };
  const wanted = Math.min(STAGE.frameWidth, Math.max(168, STAGE.frameHeight * aspect));
  return { columns: Math.max(1, Math.round((width + STAGE.gap) / (wanted + STAGE.gap))) };
}

/** The cards beside the script, sharing the height of the page. When they would get thin, the one at `focus` is larger. */
export function stageRows(count: number, pageHeight: number, focus: number): Array<{ y: number; h: number }> {
  if (count === 0) return [];
  const height = Math.max(0, pageHeight - STAGE.top - STAGE.bottom);
  const equal = Math.min(STAGE.maxRow, height / count);
  let heights = Array.from({ length: count }, () => equal);
  if (equal < STAGE.minRow) {
    const big = Math.max(equal, Math.min(170, height * 0.3));
    const weights = heights.map((_, i) => clamp01(1 - Math.abs(i - focus) / 1.8));
    const total = weights.reduce((sum, w) => sum + w, 0);
    const thin = (height - big * total) / (count - total);
    heights = weights.map((w) => (thin > 0 ? mix(thin, big, w) : equal));
  }
  let y: number = STAGE.top;
  return heights.map((h) => {
    const row = { y, h };
    y += h;
    return row;
  });
}

/** Every clip side by side, sized by duration: where the timeline will be on the page, until the editor has opened and says so itself. */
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
