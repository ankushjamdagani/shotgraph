import { describe, expect, it } from 'vitest';
import { avoidText, parseAvoid, toggleAvoid } from './avoidText';

describe('avoid field', () => {
  it('reads things separated by commas, once each', () => {
    expect(parseAvoid(' no rim light, lens flare,, No Rim Light ,')).toEqual(['no rim light', 'lens flare']);
    expect(parseAvoid(' , ')).toEqual([]);
  });

  it('keeps a comma or space being typed, and shows the list when it changed elsewhere', () => {
    expect(avoidText('lens flare, ', ['lens flare'])).toBe('lens flare, ');
    expect(avoidText('lens flare, ', ['no rim light', 'text'])).toBe('no rim light, text');
    expect(avoidText('', undefined)).toBe('');
  });

  it('adds a suggestion, or removes it when it is already there', () => {
    expect(toggleAvoid(undefined, 'text')).toEqual(['text']);
    expect(toggleAvoid(['Text', 'lens flare'], 'text')).toEqual(['lens flare']);
  });
});
