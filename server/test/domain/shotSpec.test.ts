import { describe, expect, it } from 'vitest';
import {
  needsNoCamera, canSkipPrevis, defaultApertureForLens, parseLook, parseLensMm, parseShotFraming, parseShotSize, parseShotType, renderDiagramSvg, shotSpecFromPanel,
  sideForLook, specAperture, shotSpecSchema,
} from '../../src/domain/shotSpec.js';
import { SEEN_FROM, SHOT_TYPES, shotFraming, type ShotType } from '../../src/domain/storyboard.js';

const panel = { action: 'She turns.', notes: '', shotType: 'MCU' as const, lens: '85mm f/1.4', movement: 'Slow push in', look: 'R→L', duration: 2.5, transition: 'Match Cut' };

describe('panel spec', () => {
  it('lets an explicit camera choice override the shot spec', () => {
    const insert = { ...panel, id: 'a', shotType: 'Insert' as const, movement: 'Static' };
    expect(needsNoCamera(insert)).toBe(true);
    expect(needsNoCamera({ ...insert, noCamera: false })).toBe(false);
    expect(needsNoCamera({ ...insert, movement: 'Push-In' })).toBe(false);
    expect(needsNoCamera({ ...insert, shotType: 'WS', noCamera: true })).toBe(true);
  });

  it('normalises free text into the typed spec', () => {
    const spec = shotSpecFromPanel(panel);
    expect(shotSpecSchema.parse(spec)).toEqual(spec);
    expect(spec).toMatchObject({ shotSize: 'MCU', lensMm: 85, aperture: 'f/1.4', movement: 'push_in', look: 'R->L', durationSec: 2.5, transition: 'match_cut', unparsed: [] });
  });

  it('understands the usual shot size, look and lens spellings', () => {
    expect(['extreme wide', 'wide', 'Medium', 'CU', 'extreme close-up', 'OTS MS', 'POV', 'Insert', 'macro detail'].map(parseShotSize))
      .toEqual(['EWS', 'WS', 'MS', 'CU', 'ECU', 'MS', undefined, 'Insert', 'Insert']);
    expect(['over the shoulder', 'POV', 'two shot', 'Medium Close-Up', 'extreme wide', 'OTS', 'nonsense'].map((text) => parseShotType(text)))
      .toEqual([undefined, undefined, 'MS', 'MCU', 'EWS', undefined, undefined]);
    expect(parseShotFraming('over the shoulder close-up')).toEqual({ shotType: 'CU', seenFrom: 'shoulder' });
    expect(parseShotFraming('two-shot')).toEqual({ shotType: 'MS' });
    expect(parseShotFraming('POV')).toEqual({ seenFrom: 'eyes' });
    // Viewpoint and size compose independently; seenFrom without a size frames at medium.
    expect(shotSpecFromPanel({ ...panel, shotType: 'MS', seenFrom: 'shoulder' }, { viewpointSubject: 'Mara' })).toMatchObject({ viewpoint: 'ots', viewpointSubject: 'Mara', shotSize: 'MS', unparsed: [] });
    expect(shotSpecFromPanel({ ...panel, shotType: undefined, seenFrom: 'eyes' })).toMatchObject({ viewpoint: 'pov', shotSize: 'MS', unparsed: [] });
    for (const size of [...SHOT_TYPES, undefined]) {
      for (const seenFrom of [undefined, 'straight', ...SEEN_FROM] as const) {
        const expectedViewpoint = seenFrom === 'shoulder' ? 'ots' : seenFrom === 'eyes' ? 'pov' : 'standard';
        expect(shotFraming(size, seenFrom)).toEqual({
          shotSize: size ?? (expectedViewpoint !== 'standard' ? 'MS' : undefined),
          viewpoint: expectedViewpoint,
        });
      }
    }
    expect(['L->R', 'left to right', 'looks screen right', 'R->L', 'looking left', 'to camera', 'up', 'down', 'sideways'].map(parseLook))
      .toEqual(['L->R', 'L->R', 'L->R', 'R->L', 'R->L', 'to_camera', 'up', 'down', undefined]);
    expect(parseLensMm('35mm Prime')).toBe(35);
    expect(parseLensMm('Wide')).toBeUndefined();
  });

  it('reports fields it could not understand instead of guessing', () => {
    expect(shotSpecFromPanel({ ...panel, look: 'sideways', lens: 'wide' }).unparsed).toEqual(['lens', 'look']);
  });

  it('picks a lens-appropriate aperture when the panel names none', () => {
    expect([10, 24, 35, 50, 85, 135, undefined].map(mm => defaultApertureForLens(mm))).toEqual(['f/5.6', 'f/5.6', 'f/2.8', 'f/2.8', 'f/2', 'f/2', 'f/2.8']);
    expect(specAperture(shotSpecFromPanel({ lens: '10mm', shotType: 'WS' }))).toBe('f/5.6');
    expect(specAperture(shotSpecFromPanel({ lens: '50mm f/1.8' }))).toBe('f/1.8');
  });

  it('lets a Previs card fill what the panel leaves empty, never the other way round', () => {
    expect(shotSpecFromPanel({ shotType: 'CU' }, { lens: '50mm' }).lensMm).toBe(50);
    expect(shotSpecFromPanel({ lens: '85mm' }, { lens: '24mm' }).lensMm).toBe(85);
  });

  it('skips previs only for static inserts and ECUs', () => {
    expect(canSkipPrevis(shotSpecFromPanel({ shotType: 'Insert', movement: 'static' }))).toBe(true);
    expect(canSkipPrevis(shotSpecFromPanel({ shotType: 'ECU', movement: 'Static' }))).toBe(true);
    expect(canSkipPrevis(shotSpecFromPanel({ shotType: 'ECU', movement: 'push in' }))).toBe(false);
    expect(canSkipPrevis(shotSpecFromPanel({ shotType: 'MS', movement: 'static' }))).toBe(false);
  });

  it('keeps a side that already satisfies the look and corrects one that does not', () => {
    expect(sideForLook('R->L', 'right')).toBe('right');
    expect(sideForLook('R->L', 'front_three_quarter')).toBe('front_three_quarter');
    expect(sideForLook('R->L', 'left')).toBe('right');
    expect(sideForLook('R->L', 'front')).toBe('front_three_quarter');
    expect(sideForLook('L->R', 'right')).toBe('left');
    expect(sideForLook('to_camera', 'rear')).toBe('front');
    expect(sideForLook('up', 'rear')).toBe('rear');
    expect(sideForLook(undefined, 'left')).toBe('left');
  });
});

describe('diagram', () => {
  const subjects = [{ name: 'Mara', kind: 'actor' }, { name: 'Jonah', kind: 'actor' }, { name: 'Key', kind: 'prop' }];
  const figureHeights = (svg: string) => [...svg.matchAll(/data-role="subject"[^>]*data-fig-height="([\d.]+)"/g)].map(match => Number(match[1]));
  const count = (svg: string, role: string) => (svg.match(new RegExp(`data-role="${role}"`, 'g')) ?? []).length;

  it('is deterministic', () => {
    const spec = shotSpecFromPanel(panel);
    expect(renderDiagramSvg(spec, '2.39:1', subjects)).toBe(renderDiagramSvg(spec, '2.39:1', subjects));
  });

  it('draws the frame at the requested aspect ratio', () => {
    const spec = shotSpecFromPanel(panel);
    const ratio = (aspect: string) => {
      const svg = renderDiagramSvg(spec, aspect, subjects);
      const frame = svg.match(/data-role="frame" data-aspect="[\d.]+" x="\d+" y="\d+" width="(\d+)" height="(\d+)"/)!;
      return Number(frame[1]) / Number(frame[2]);
    };
    expect(ratio('16:9')).toBeCloseTo(16 / 9, 2);
    expect(ratio('9:16')).toBeCloseTo(9 / 16, 2);
    expect(ratio('2.39:1')).toBeCloseTo(2.39, 2);
    expect(ratio('nonsense')).toBeCloseTo(16 / 9, 2);
  });

  it('scales silhouettes by shot size: ECU fills the frame with a head, WS keeps figures small', () => {
    const heights = (size: string) => figureHeights(renderDiagramSvg(shotSpecFromPanel({ shotType: size as ShotType }), '16:9', subjects));
    const [wide] = heights('WS');
    const [medium] = heights('MS');
    const [close] = heights('CU');
    const [extreme] = heights('ECU');
    expect(wide).toBeLessThan(0.5);
    expect(wide).toBeLessThan(medium!);
    expect(medium).toBeLessThan(close!);
    expect(close).toBeLessThan(extreme!);
    expect(extreme).toBeGreaterThanOrEqual(8);
    const radius = (size: string) => Number(renderDiagramSvg(shotSpecFromPanel({ shotType: size as ShotType }), '16:9', subjects).match(/data-head-radius="([\d.]+)"/)![1]);
    // ECU head radius exceeds half the frame height (360 / 2): the head fills the frame.
    expect(radius('ECU')).toBeGreaterThan(180);
    expect(radius('WS')).toBeLessThan(20);
  });

  it('draws exactly one subject for an Insert or ECU and many for a wide shot', () => {
    expect(count(renderDiagramSvg(shotSpecFromPanel({ shotType: 'Insert' }), '16:9', subjects), 'subject')).toBe(1);
    expect(count(renderDiagramSvg(shotSpecFromPanel({ shotType: 'ECU' }), '16:9', subjects), 'subject')).toBe(1);
    expect(count(renderDiagramSvg(shotSpecFromPanel({ shotType: 'WS' }), '16:9', subjects), 'subject')).toBe(3);
  });

  it('shows the camera move, the look and the duration', () => {
    const svg = renderDiagramSvg(shotSpecFromPanel(panel), '16:9', subjects);
    expect(svg).toContain('data-role="camera-move" data-move="push_in"');
    expect(svg).toContain('data-role="look" data-direction="R->L"');
    expect(svg).toMatch(/data-role="duration"[^>]*>2\.5s</);
    expect(renderDiagramSvg(shotSpecFromPanel({ movement: 'whip pan' }), '16:9', subjects)).toContain('data-move="whip_pan"');
    expect(renderDiagramSvg(shotSpecFromPanel({ shotType: 'MS' }), '16:9', subjects)).not.toContain('data-role="look"');
  });

  it('escapes subject names', () => {
    const svg = renderDiagramSvg(shotSpecFromPanel({ shotType: 'MS' }), '16:9', [{ name: '<script>"x"&' }]);
    expect(svg).not.toContain('<script>');
    expect(svg).toContain('&lt;script&gt;');
  });
});
