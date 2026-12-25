import { describe, expect, it } from 'vitest';
import { LANDED, STAGE, arrivalAt, blend, captionHeight, cardsBesideScript, coverRect, frameRect, frameView, landAt, planStage, rowLimit, shotArrival, stageAt, stageRows, stripRects, sweepAt } from './stageLayout';

const H = 700;
const every = (count: number) => Array.from({ length: count }, (_, i) => i);
const made = { previs: every(20), takes: every(20), cut: true };

describe('stageRows', () => {
  it.each([1, 4, 8, 20, 60])('keeps %i scenes on the stage at every focus', (count) => {
    for (let focus = 0; focus <= count - 1; focus += 0.5) {
      const rows = stageRows(count, H, focus);
      expect(rows).toHaveLength(count);
      expect(Math.min(...rows.map((row) => row.h))).toBeGreaterThan(0);
      const last = rows[count - 1];
      expect(last.y + last.h).toBeCloseTo(H - STAGE.bottom);
    }
  });

  it('magnifies the scene in focus once rows get thin', () => {
    const rows = stageRows(20, H, 12);
    expect(rows[12].h).toBeGreaterThan(STAGE.minRow);
    expect(rows[0].h).toBeLessThan(30);
    expect(new Set(stageRows(4, H, 2).map((row) => row.h)).size).toBe(1);
  });
});

it('gives an opened card most of the stage and shrinks the rest evenly', () => {
  const rows = stageRows(3, H, 0, [0, 1, 0]);
  expect(rows[1].h).toBeCloseTo((H - STAGE.top - STAGE.bottom) * 0.6);
  expect(rows[0].h).toBeCloseTo(rows[2].h);
  expect(rows[2].y + rows[2].h).toBeCloseTo(H - STAGE.bottom);
});

describe('rows of a short film', () => {
  const limit = rowLimit(16 / 9, true, 900);

  it('stay at their limit and leave the rest of the stage empty', () => {
    const rows = stageRows(3, H, 0, [], undefined, limit);
    expect(rows.map((row) => row.h)).toEqual([limit, limit, limit]);
    expect(frameRect(rows[0], 0, { viewWidth: 900, aspect: 16 / 9, captioned: true }).h).toBeCloseTo(STAGE.maxFrame);
    // Many scenes are not held to it.
    expect(stageRows(20, H, 12, [], undefined, limit)).toEqual(stageRows(20, H, 12));
  });

  it('give up a little so that a fourth frame fits whole', () => {
    const view = { viewWidth: 976, aspect: 16 / 9, captioned: true };
    const row = { y: 0, h: rowLimit(16 / 9, true, 976) };
    const fourth = frameRect(row, 3, view);
    expect(fourth.x + fourth.w).toBeLessThanOrEqual(976);
    expect(fourth.x + fourth.w).toBeGreaterThan(970);
    // A frame that would miss by more keeps the others at their size.
    expect(frameRect({ y: 0, h: 180 }, 0, { ...view, viewWidth: 850 }).h).toBe(STAGE.maxFrame);
  });

  it('are taller for a portrait film, whose frames would be too narrow to work in', () => {
    const row = { y: 0, h: rowLimit(9 / 16, true, 900) };
    expect(frameRect(row, 0, { viewWidth: 900, aspect: 9 / 16, captioned: true }).w).toBeGreaterThanOrEqual(STAGE.minFrameWidth - 1);
  });

  it('open into the empty space first', () => {
    const two = stageRows(2, H, 0, [1, 0], undefined, limit);
    expect(two[0].h).toBeCloseTo((H - STAGE.top - STAGE.bottom) * 0.6);
    expect(two[1].h).toBe(limit);
    expect(stageRows(1, H, 0, [1], undefined, limit)[0].h).toBeGreaterThan(limit);
    const four = stageRows(4, H, 0, [1, 0, 0, 0], undefined, 160);
    expect(four[3].y + four[3].h).toBeLessThanOrEqual(H - STAGE.bottom + 0.01);
  });
});

describe('stageAt', () => {
  const plan = planStage(20, made, H);

  it('never jumps between scenes as the page scrolls', () => {
    let previous = stageAt(plan, -H).focus;
    expect(previous).toBe(19);
    for (let scroll = -H; scroll <= plan.length; scroll += 5) {
      const { focus } = stageAt(plan, scroll);
      expect(Math.abs(focus - previous)).toBeLessThan(0.5);
      previous = focus;
    }
  });

  it('runs the steps in order and finishes each before the next starts', () => {
    const { spans } = plan;
    expect(stageAt(plan, spans.shots.to)).toMatchObject({ step: 'shots', progress: { shots: 1, previs: 0 } });
    expect(stageAt(plan, spans.previs.to)).toMatchObject({ step: 'previs', progress: { previs: 1, takes: 0 } });
    expect(stageAt(plan, spans.takes.to)).toMatchObject({ step: 'takes', progress: { takes: 1, cut: 0 } });
    expect(stageAt(plan, plan.length)).toMatchObject({ step: 'cut', progress: { cut: 1 } });
  });

  it('takes no scroll for a step the film has not reached', () => {
    const early = planStage(3, { previs: [], takes: [], cut: true }, H);
    expect(early.spans.cut.from - early.spans.shots.to).toBe(2 * STAGE.hold);
    for (let scroll = -H; scroll <= early.length; scroll += 20) {
      expect(['shots', 'cut']).toContain(stageAt(early, scroll).step);
      expect(stageAt(early, scroll).progress).toMatchObject({ previs: 0, takes: 0 });
    }
    const only = planStage(3, { previs: [], takes: [], cut: false }, H);
    expect(stageAt(only, only.length)).toMatchObject({ step: 'shots', progress: { shots: 1, cut: 0 } });
  });

  it('leaves scenes that have not come this far out of a step, and brings them back for the timeline', () => {
    const some = planStage(4, { previs: [1, 3], takes: [3], cut: true }, H);
    const { spans } = some;
    expect(stageAt(some, spans.shots.to).presence).toEqual([1, 1, 1, 1]);
    expect(stageAt(some, spans.previs.to).presence).toEqual([0, 1, 0, 1]);
    expect(stageAt(some, spans.takes.to).presence).toEqual([0, 0, 0, 1]);
    expect(stageAt(some, some.length).presence).toEqual([1, 1, 1, 1]);
    expect(stageAt(some, spans.previs.from + 1).focus).toBe(1);
    expect(stageAt(some, spans.previs.to - 1).focus).toBe(3);
    const rows = stageRows(4, H, 1, [], [0, 1, 0, 1]);
    expect(rows.map((row) => Math.round(row.h))).toEqual([0, 332, 0, 332]);
  });
});

describe('sweepAt', () => {
  it('starts empty, ends full, and runs from the first scene to the last', () => {
    for (const scene of [0, 3]) {
      for (const shot of [0, 12]) {
        expect(sweepAt(0, scene, shot, 4)).toBe(0);
        expect(sweepAt(1, scene, shot, 4)).toBe(1);
      }
    }
    expect(sweepAt(0.3, 0, 0, 4)).toBeGreaterThan(sweepAt(0.3, 3, 0, 4));
  });
});

describe('frames and strip', () => {
  it('gives frames the full height of their row in the shape of the film', () => {
    const view = frameView(1100, 240, STAGE.endWidth);
    const row = { y: 60, h: 160 };
    const first = frameRect(row, 0, { viewWidth: view.w, aspect: 16 / 9, captioned: true });
    expect(first.h + captionHeight(row.h, true) + STAGE.rowGap).toBeCloseTo(row.h);
    expect(first.w / first.h).toBeCloseTo(16 / 9);
    // Without captions the picture takes their room too.
    const bare = frameRect({ y: 60, h: 120 }, 0, { viewWidth: view.w, aspect: 16 / 9, captioned: false });
    expect(bare.h).toBeCloseTo(120 - STAGE.rowGap);
    // Many shots run on past the view, all the same size.
    const last = frameRect(row, 11, { viewWidth: view.w, aspect: 16 / 9, captioned: true });
    expect(last).toMatchObject({ w: first.w, h: first.h });
    expect(last.x).toBeGreaterThan(view.w);
  });

  it('never makes a frame wider than its view, nor taller in the row of an opened card', () => {
    expect(frameRect({ y: 24, h: 160 }, 0, { viewWidth: 120, aspect: 16 / 9, captioned: true }).w).toBeCloseTo(120);
    expect(frameRect({ y: 24, h: 600 }, 0, { viewWidth: 1100, aspect: 16 / 9, captioned: true }).h).toBe(STAGE.maxFrame);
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

it('loads shots from the bottom row up, and from left to right within a row', () => {
  const at = (row: number, shot: number, end: number) => shotArrival(row, end, shot, 3);
  expect(at(424, 0, 430)).toBe(0);
  expect(at(424, 0, 334)).toBe(1);
  expect(at(424, 1, 334)).toBeLessThan(1);
  expect(at(224, 0, 334)).toBe(0);
  // Shots past the edge of the window come with the last one in it.
  expect(at(424, 9, 300)).toBe(at(424, 2, 300));
  expect(at(24, 9, -230)).toBe(1);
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
