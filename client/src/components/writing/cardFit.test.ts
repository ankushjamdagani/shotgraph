import { describe, expect, it } from 'vitest';
import { fitSceneCard, type CardNeeds } from './cardFit';

const card = (over: Partial<CardNeeds> = {}) => fitSceneCard({
  height: 180, width: 320, titleLength: 22, noteLength: 0, pill: false, faces: 'others', place: true, open: false, ...over,
});

describe('fitSceneCard', () => {
  it('shows the place wide where the script leaves a tall card', () => {
    expect(card({ height: 420, noteLength: 60 })).toMatchObject({ picture: 'wide', pictureWidth: 286, faces: true });
  });
  it('shows it beside the text on a row of the stage', () => {
    expect(card()).toMatchObject({ picture: 'beside', pictureWidth: 64, pictureTop: 14, faces: true, noteLines: 1 });
  });
  it('keeps it beside an objective when the heading is short', () => {
    expect(card({ titleLength: 20, noteLength: 40 })).toMatchObject({ picture: 'beside', pictureWidth: 64, noteLines: 3 });
    expect(card({ titleLength: 60, noteLength: 40 }).picture).toBe('none');
  });
  it('shows a smaller one, in the middle, on a thin row', () => {
    const thin = card({ height: 36 });
    expect(thin).toMatchObject({ picture: 'beside', pictureWidth: 43, thin: true, faces: false });
    expect(thin.pictureTop).toBeCloseTo((34 - (43 * 9) / 16) / 2);
    expect(card({ height: 18 }).picture).toBe('none');
  });
  it('gives way to a long heading or note', () => {
    expect(card({ titleLength: 70 }).picture).toBe('none');
    expect(card({ height: 180, noteLength: 90 }).picture).toBe('none');
    expect(card({ height: 400, noteLength: 40 }).picture).toBe('wide');
    expect(card({ height: 400, noteLength: 240 }).picture).not.toBe('wide');
  });
  it('gives way to an open script, and to a card too narrow to read', () => {
    expect(card({ height: 420, open: true }).picture).toBe('beside');
    expect(card({ height: 420, width: 120 }).picture).toBe('none');
  });
  it('gives a card without a place all its room', () => {
    expect(card({ place: false, noteLength: 40 })).toMatchObject({ picture: 'none', faces: true, noteLines: 3, titleLines: 3, title: 14, pad: 14 });
    expect(card({ place: false, height: 90 })).toMatchObject({ faces: false, noteLines: -1, titleLines: 1, thin: false });
  });
  it('does not keep a row for a place that has left the faces', () => {
    expect(card({ faces: 'place', titleLength: 20 }).noteLines).toBe(4);
    expect(card({ faces: 'place', place: false, titleLength: 20 }).noteLines).toBe(3);
  });
  it('takes the pill off the height only where there is room for it', () => {
    expect(card({ pill: true })).toMatchObject({ pill: true, faces: false });
    expect(card({ pill: true, height: 50 }).pill).toBe(false);
  });
});
