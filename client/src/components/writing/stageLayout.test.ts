import { describe, expect, it } from 'vitest';
import { LANDED, STAGE, arrivalAt, blend, boardFrames, cardsBesideScript, coverRect, landAt, planStage, stageRows, stripRects, travelled } from './stageLayout';

const H = 700;

describe('the cards beside the script', () => {
  it.each([1, 4, 8, 20, 60])('all fit on the page at every focus with %i scenes', (count) => {
    for (let focus = 0; focus <= count - 1; focus += 0.5) {
      const rows = stageRows(count, H, focus);
      expect(rows).toHaveLength(count);
      expect(Math.min(...rows.map((row) => row.h))).toBeGreaterThan(0);
      expect(rows[count - 1].y + rows[count - 1].h).toBeLessThanOrEqual(H - STAGE.bottom + 0.01);
    }
  });

  it('magnify the scene in focus once they get thin', () => {
    const rows = stageRows(20, H, 12);
    expect(rows[12].h).toBeGreaterThan(STAGE.minRow);
    expect(rows[0].h).toBeLessThan(30);
    expect(new Set(stageRows(4, H, 2).map((row) => row.h)).size).toBe(1);
    expect(stageRows(2, H, 0)[0].h).toBe(STAGE.maxRow);
  });
});

describe('the board', () => {
  it('scrolls to its end, holds still, and then sends its frames into Edit', () => {
    const plan = planStage(2000, H, true);
    expect(plan.cut.from).toBe(1300 + STAGE.hold);
    expect([0, plan.cut.from, plan.cut.from + STAGE.travel / 2, plan.length].map((at) => travelled(plan, at))).toEqual([0, 0, 0.5, 1]);
    expect(planStage(400, H, true).cut.from).toBe(STAGE.hold);
  });

  it('ends with its last scene while there is no Edit', () => {
    const plan = planStage(2000, H, false);
    expect(plan.length).toBe(1300);
    expect(travelled(plan, 1300)).toBe(0);
  });

  it('shows four wide frames to a row, more of a portrait film, and one scrolling row on a phone', () => {
    expect(boardFrames(1316, 16 / 9)).toEqual({ columns: 4 });
    expect(boardFrames(940, 16 / 9)).toEqual({ columns: 3 });
    expect(boardFrames(1316, 9 / 16)).toEqual({ columns: 7 });
    expect(boardFrames(358, 16 / 9)).toEqual({ frameWidth: 258 });
    expect(boardFrames(358, 9 / 16)).toEqual({ frameWidth: 150 });
  });

  it('expects clips end to end by duration, beside the names of the tracks', () => {
    const strip = stripRects([{ durationSec: 2 }, { durationSec: 6 }, { durationSec: 4 }], { width: STAGE.trackLabels + 1200, stageHeight: H });
    expect(strip.map((rect) => rect.x - STAGE.trackLabels)).toEqual([0, 200, 800]);
    expect(strip[2].x + strip[2].w).toBeLessThanOrEqual(STAGE.trackLabels + 1200);
  });
});

it('scrolls a card up with its scene, holds it at its row, and lets it fill the space until the next', () => {
  const rows = [{ y: 24, h: 200 }, { y: 224, h: 200 }, { y: 424, h: 200 }];
  // The second scene is shorter than its card.
  const at = (scrolled: number) =>
    cardsBesideScript(rows, [50, 900, 1000], scrolled, 624).map(({ y, h }) => [y, h]);
  expect(at(0)).toEqual([[50, 574], [900, 200], [1100, 200]]);
  expect(at(500)).toEqual([[24, 376], [400, 200], [600, 200]]);
  expect(at(700)).toEqual([[24, 200], [224, 200], [424, 200]]);
});

describe('the way into the timeline', () => {
  it.each([1, 2, 5, 20])('lands every shot of %i scenes before the timeline shows, the last scene first', (count) => {
    for (let scene = 0; scene < count; scene++) {
      for (const after of [0, 1, 9]) {
        expect(landAt(0, scene, count, after)).toBe(0);
        expect(landAt(LANDED, scene, count, after)).toBeCloseTo(1);
        if (scene > 0) expect(landAt(0.3, scene, count, after)).toBeGreaterThanOrEqual(landAt(0.3, scene - 1, count, after));
      }
    }
    expect(landAt(0.2, 0, count, 0)).toBeGreaterThanOrEqual(landAt(0.2, 0, count, 1));
  });

  it('shows none of the editor before the frames leave and all of it at the end', () => {
    expect(arrivalAt(0)).toEqual({ tracks: 0, preview: 0, rest: 0, ground: 0 });
    expect(arrivalAt(1)).toEqual({ tracks: 1, preview: 1, rest: 1, ground: 1 });
    expect(arrivalAt(LANDED).tracks).toBe(0);
  });

  it('starts on the frame and ends on the clip', () => {
    const from = { x: 160, y: 60, w: 120, h: 70 };
    const to = { x: 500, y: 560, w: 40, h: 116 };
    expect(blend(from, to, 0)).toEqual(from);
    expect(blend(from, to, 1)).toEqual(to);
  });

  it('cuts the preview to a clip of another shape without squeezing it', () => {
    const rest = { x: 24, y: 60, w: 640, h: 360 };
    expect(coverRect(rest, rest)).toEqual({ x: 0, y: 0, scale: 1, insetX: 0, insetY: 0 });
    const clip = { x: 300, y: 500, w: 50, h: 116 };
    const { x, y, scale, insetX, insetY } = coverRect(rest, clip);
    expect((rest.w - 2 * insetX) * scale).toBeCloseTo(clip.w);
    expect((rest.h - 2 * insetY) * scale).toBeCloseTo(clip.h);
    expect(rest.x + x + insetX * scale).toBeCloseTo(clip.x);
    expect(rest.y + y + insetY * scale).toBeCloseTo(clip.y);
  });
});
