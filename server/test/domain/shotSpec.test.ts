import { describe, expect, it } from 'vitest';
import {
  canSkipPrevis, defaultApertureForLens, parseLook, parseLensMm, parseShotSize, renderSchematicSvg, shotSpecFromPanel,
  sideForLook, specAperture, shotSpecSchema,
} from '../../src/domain/shotSpec.js';

const panel = { action: 'She turns.', notes: '', shotSize: 'Medium Close-Up', lens: '85mm f/1.4', movement: 'Slow push in', look: 'R→L', duration: 2.5, transition: 'Match Cut' };

describe('panel spec', () => {
  it('normalises free text into the typed spec', () => {
    const spec = shotSpecFromPanel(panel);
    expect(shotSpecSchema.parse(spec)).toEqual(spec);
    expect(spec).toMatchObject({ shotSize: 'MCU', lensMm: 85, aperture: 'f/1.4', movement: 'push_in', look: 'R->L', durationSec: 2.5, transition: 'match_cut', unparsed: [] });
  });

  it('understands the usual shot size, look and lens spellings', () => {
    expect(['extreme wide', 'wide', 'Medium', 'CU', 'extreme close-up', 'OTS MS', 'POV', 'Insert', 'macro detail'].map(parseShotSize))
      .toEqual(['EWS', 'WS', 'MS', 'CU', 'ECU', 'MS', undefined, 'Insert', 'Insert']);
    // Viewpoint is separate from size: OTS and POV are where the camera stands, not how much it frames.
    expect(shotSpecFromPanel({ ...panel, shotSize: 'OTS MS' })).toMatchObject({ viewpoint: 'ots', shotSize: 'MS', unparsed: [] });
    const pov = shotSpecFromPanel({ ...panel, shotSize: 'POV' });
    expect(pov).toMatchObject({ viewpoint: 'pov', unparsed: [] });
    expect(pov.shotSize).toBeUndefined();
    expect(['L->R', 'left to right', 'looks screen right', 'R->L', 'looking left', 'to camera', 'up', 'down', 'sideways'].map(parseLook))
      .toEqual(['L->R', 'L->R', 'L->R', 'R->L', 'R->L', 'to_camera', 'up', 'down', undefined]);
    expect(parseLensMm('35mm Prime')).toBe(35);
    expect(parseLensMm('Wide')).toBeUndefined();
  });

  it('reports fields it could not understand instead of guessing', () => {
    expect(shotSpecFromPanel({ ...panel, shotSize: 'Fancy', look: 'sideways', lens: 'wide' }).unparsed).toEqual(['shotSize', 'lens', 'look']);
  });

  it('picks a lens-appropriate aperture when the panel names none', () => {
    expect([10, 24, 35, 50, 85, 135, undefined].map(mm => defaultApertureForLens(mm))).toEqual(['f/5.6', 'f/5.6', 'f/2.8', 'f/2.8', 'f/2', 'f/2', 'f/2.8']);
    expect(specAperture(shotSpecFromPanel({ lens: '10mm', shotSize: 'EWS' }))).toBe('f/5.6');
    expect(specAperture(shotSpecFromPanel({ lens: '50mm f/1.8' }))).toBe('f/1.8');
  });

  it('lets a Previs card fill what the panel leaves empty, never the other way round', () => {
    expect(shotSpecFromPanel({ shotSize: 'CU' }, { lens: '50mm' }).lensMm).toBe(50);
    expect(shotSpecFromPanel({ lens: '85mm' }, { lens: '24mm' }).lensMm).toBe(85);
  });

  it('skips previs only for static inserts and ECUs', () => {
    expect(canSkipPrevis(shotSpecFromPanel({ shotSize: 'Insert', movement: 'static' }))).toBe(true);
    expect(canSkipPrevis(shotSpecFromPanel({ shotSize: 'ECU', movement: 'Static' }))).toBe(true);
    expect(canSkipPrevis(shotSpecFromPanel({ shotSize: 'ECU', movement: 'push in' }))).toBe(false);
    expect(canSkipPrevis(shotSpecFromPanel({ shotSize: 'MS', movement: 'static' }))).toBe(false);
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

describe('schematic', () => {
  const subjects = [{ name: 'Mara', kind: 'actor' }, { name: 'Jonah', kind: 'actor' }, { name: 'Key', kind: 'prop' }];
  const figureHeights = (svg: string) => [...svg.matchAll(/data-role="subject"[^>]*data-fig-height="([\d.]+)"/g)].map(match => Number(match[1]));
  const count = (svg: string, role: string) => (svg.match(new RegExp(`data-role="${role}"`, 'g')) ?? []).length;

  it('is deterministic', () => {
    const spec = shotSpecFromPanel(panel);
    expect(renderSchematicSvg(spec, '2.39:1', subjects)).toBe(renderSchematicSvg(spec, '2.39:1', subjects));
  });

  it('draws the frame at the requested aspect ratio', () => {
    const spec = shotSpecFromPanel(panel);
    const ratio = (aspect: string) => {
      const svg = renderSchematicSvg(spec, aspect, subjects);
      const frame = svg.match(/data-role="frame" data-aspect="[\d.]+" x="\d+" y="\d+" width="(\d+)" height="(\d+)"/)!;
      return Number(frame[1]) / Number(frame[2]);
    };
    expect(ratio('16:9')).toBeCloseTo(16 / 9, 2);
    expect(ratio('9:16')).toBeCloseTo(9 / 16, 2);
    expect(ratio('2.39:1')).toBeCloseTo(2.39, 2);
    expect(ratio('nonsense')).toBeCloseTo(16 / 9, 2);
  });

  it('scales silhouettes by shot size: ECU fills the frame with a head, WS keeps figures small', () => {
    const heights = (size: string) => figureHeights(renderSchematicSvg(shotSpecFromPanel({ shotSize: size }), '16:9', subjects));
    const [wide] = heights('WS');
    const [medium] = heights('MS');
    const [close] = heights('CU');
    const [extreme] = heights('ECU');
    expect(wide).toBeLessThan(0.5);
    expect(wide).toBeLessThan(medium!);
    expect(medium).toBeLessThan(close!);
    expect(close).toBeLessThan(extreme!);
    expect(extreme).toBeGreaterThanOrEqual(8);
    const radius = (size: string) => Number(renderSchematicSvg(shotSpecFromPanel({ shotSize: size }), '16:9', subjects).match(/data-head-radius="([\d.]+)"/)![1]);
    // ECU head radius exceeds half the frame height (360 / 2): the head fills the frame.
    expect(radius('ECU')).toBeGreaterThan(180);
    expect(radius('WS')).toBeLessThan(20);
  });

  it('draws exactly one subject for an Insert or ECU and many for a wide shot', () => {
    expect(count(renderSchematicSvg(shotSpecFromPanel({ shotSize: 'Insert' }), '16:9', subjects), 'subject')).toBe(1);
    expect(count(renderSchematicSvg(shotSpecFromPanel({ shotSize: 'ECU' }), '16:9', subjects), 'subject')).toBe(1);
    expect(count(renderSchematicSvg(shotSpecFromPanel({ shotSize: 'WS' }), '16:9', subjects), 'subject')).toBe(3);
  });

  it('shows the camera move, the look and the duration', () => {
    const svg = renderSchematicSvg(shotSpecFromPanel(panel), '16:9', subjects);
    expect(svg).toContain('data-role="camera-move" data-move="push_in"');
    expect(svg).toContain('data-role="look" data-direction="R->L"');
    expect(svg).toMatch(/data-role="duration"[^>]*>2\.5s</);
    expect(renderSchematicSvg(shotSpecFromPanel({ movement: 'whip pan' }), '16:9', subjects)).toContain('data-move="whip_pan"');
    expect(renderSchematicSvg(shotSpecFromPanel({ shotSize: 'MS' }), '16:9', subjects)).not.toContain('data-role="look"');
  });

  it('escapes subject names', () => {
    const svg = renderSchematicSvg(shotSpecFromPanel({ shotSize: 'MS' }), '16:9', [{ name: '<script>"x"&' }]);
    expect(svg).not.toContain('<script>');
    expect(svg).toContain('&lt;script&gt;');
  });
});
