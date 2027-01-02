import { describe, expect, it } from 'vitest';
import { partName } from './partName';

describe('partName', () => {
  it('formats dotted part ids with modifiers in front', () => {
    expect(partName('wall.right')).toBe('Right wall');
    expect(partName('wall.left')).toBe('Left wall');
    expect(partName('door.front')).toBe('Front door');
  });

  it('formats dotted thing and part ids as plain words', () => {
    expect(partName('phone.handset')).toBe('Phone handset');
    expect(partName('coffee_table.leg')).toBe('Coffee table leg');
  });

  it('keeps plain display names intact', () => {
    expect(partName('Mara')).toBe('Mara');
    expect(partName('Brass Key')).toBe('Brass Key');
  });
});
