export interface AxisTick {
  sec: number;
  pct: number;
  half: boolean;
  label: string;
}

export interface TrackFlagInput {
  id: string;
  label: string;
  sec: number;
}

export interface TrackFlagLayout extends TrackFlagInput {
  pct: number;
  flip: boolean;
  row: number;
}

/** Clamps `value` to `[min, max]`. */
export function clampSec(sec: number, durationSec: number): number {
  if (!Number.isFinite(sec) || !Number.isFinite(durationSec) || durationSec <= 0) return 0;
  return Math.max(0, Math.min(durationSec, sec));
}

/** Converts seconds to a percentage `[0, 100]` along the track. */
export function secToPercent(sec: number, durationSec: number): number {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return 0;
  return (clampSec(sec, durationSec) / durationSec) * 100;
}

/** Converts a percentage `[0, 100]` along the track back to seconds. */
export function percentToSec(percent: number, durationSec: number): number {
  if (!Number.isFinite(percent) || !Number.isFinite(durationSec) || durationSec <= 0) return 0;
  const clamped = Math.max(0, Math.min(100, percent));
  return (clamped / 100) * durationSec;
}

/** Converts a pointer `clientX` within a track bounding box to seconds. */
export function clientXToSec(clientX: number, rectLeft: number, rectWidth: number, durationSec: number): number {
  if (!Number.isFinite(rectWidth) || rectWidth <= 0) return 0;
  return percentToSec(((clientX - rectLeft) / rectWidth) * 100, durationSec);
}

/** Steps `currentSec` by `frames` at `fps`, clamped to `[0, durationSec]`. */
export function stepFrameSec(currentSec: number, frames: number, fps: number, durationSec: number): number {
  const rate = Number.isFinite(fps) && fps > 0 ? fps : 24;
  return clampSec(Math.round(currentSec * rate + frames) / rate, durationSec);
}

/**
 * Axis ticks for the take track: full seconds always, half seconds while `durationSec <= 6`.
 * Labels near the right edge (`durationSec - sec < 0.2`) are omitted so they do not clip.
 */
export function axisTicks(durationSec: number): AxisTick[] {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return [];
  const halves = durationSec <= 6;
  const count = Math.floor(durationSec * 2 + 0.01) + 1;
  const ticks: AxisTick[] = [];
  for (let i = 0; i < count; i += 1) {
    const sec = i / 2;
    const half = sec % 1 !== 0;
    if (half && !halves) continue;
    const hideLabel = sec > 0 && durationSec - sec < 0.2;
    ticks.push({
      sec,
      pct: secToPercent(sec, durationSec),
      half,
      label: hideLabel ? '' : sec === 0 ? '0 s' : String(sec),
    });
  }
  return ticks;
}

/**
 * Lays out moment flags on the track, flipping labels near the right edge (`pct > 60`)
 * and stacking colliding labels onto separate rows. With the width of the track, a label takes the room its words need.
 */
export function layoutFlags(
  flags: readonly TrackFlagInput[],
  durationSec: number,
  minGapPct = 18,
  trackPx = 0,
): TrackFlagLayout[] {
  const sorted = [...flags]
    .map((flag) => {
      const sec = clampSec(flag.sec, durationSec);
      const pct = secToPercent(sec, durationSec);
      return { ...flag, sec, pct, flip: pct > 60 };
    })
    .sort((a, b) => a.pct - b.pct || a.id.localeCompare(b.id));

  const rowEnds: number[] = [];
  return sorted.map((flag) => {
    const room = trackPx > 0 ? ((flag.label.length * 6.8 + 26) / trackPx) * 100 : minGapPct;
    const spanStart = flag.flip ? flag.pct - room : flag.pct;
    const spanEnd = flag.flip ? flag.pct : flag.pct + room;
    let row = 0;
    while (row < rowEnds.length && rowEnds[row]! > spanStart) {
      row += 1;
    }
    rowEnds[row] = spanEnd;
    return { ...flag, row };
  });
}
