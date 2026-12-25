import { describe, expect, it } from 'vitest';
import { findAssetMentions, nameConflict, renameInText, type NamedAsset } from '../../src/domain/assetMentions.js';

const asset = (id: string, name: string, category: NamedAsset['category'] = 'character', aliases?: string[]): NamedAsset =>
  ({ id, name, category, aliases });
const ids = (text: string, assets: NamedAsset[]) => findAssetMentions(text, assets).map((m) => m.assetId);

describe('findAssetMentions', () => {
  it('matches whole words and gives their place in the text', () => {
    expect(findAssetMentions('Then Mara runs.', [asset('a', 'Mara')])).toEqual([{ start: 5, end: 9, assetId: 'a', name: 'Mara' }]);
    expect(ids('Marathon. Tamara.', [asset('a', 'Mara')])).toEqual([]);
  });
  it('needs a capital for a one-word character, not for a prop', () => {
    expect(ids('She will wait.', [asset('w', 'Will')])).toEqual([]);
    expect(ids('She will wait.', [asset('w', 'Bill', 'character', ['will'])])).toEqual([]);
    expect(ids('WILL waits.', [asset('w', 'Will')])).toEqual(['w']);
    expect(ids('3PO waits.', [asset('p', '3PO')])).toEqual(['p']);
    expect(ids('She lifts the lantern.', [asset('l', 'Lantern', 'prop')])).toEqual(['l']);
  });
  it('matches aliases of several words in any case', () => {
    expect(ids('the girl turns.', [asset('a', 'Mara', 'character', ['The girl'])])).toEqual(['a']);
  });
  it('prefers the longest name and never overlaps', () => {
    expect(ids('In the lamp room.', [asset('l', 'Lamp', 'prop'), asset('r', 'Lamp room', 'environment')])).toEqual(['r']);
  });
  it('links nothing for a name two assets share', () => {
    expect(ids('Mara runs.', [asset('a', 'Mara'), asset('b', 'Mara')])).toEqual([]);
  });
  it('links a shared name to the one it means there, and an only name to nobody once its asset is gone', () => {
    const two = [asset('a', 'Mara'), asset('b', 'Mara')];
    const meaning = { of: (key: string, all: readonly string[]) => (key === 'mara' ? all[1] : undefined), gone: new Set(['tom']) };
    expect(findAssetMentions('Mara calls Tom.', [...two, asset('t', 'Tom')], meaning).map((mention) => mention.assetId)).toEqual(['b']);
  });
  it('handles regex characters and letters outside ASCII', () => {
    expect(ids('Zoë (Z.) waits.', [asset('z', 'Zoë')])).toEqual(['z']);
    expect(ids('Mr. K+ waits.', [asset('k', 'Mr. K+')])).toEqual(['k']);
  });
});

describe('renameInText', () => {
  const mara = asset('a', 'Mara', 'character', ['The girl']);
  it('keeps capitals, other words and aliases', () => {
    expect(renameInText('Mara and MARA, not Tamara or the girl.', [mara], 'a', 'Nell')).toBe('Nell and NELL, not Tamara or the girl.');
  });
  it('leaves another asset whose name contains it', () => {
    expect(renameInText('Mara meets Mara Vale.', [mara, asset('v', 'Mara Vale')], 'a', 'Nell')).toBe('Nell meets Mara Vale.');
  });
  it('changes nothing when two assets share the name', () => {
    expect(renameInText('Mara runs.', [mara, asset('b', 'Mara')], 'a', 'Nell')).toBe('Mara runs.');
  });
  it('inserts the new name literally', () => {
    expect(renameInText('Mara', [mara], 'a', '$& Co')).toBe('$& Co');
  });
});

describe('nameConflict', () => {
  const all = { a: asset('a', 'Mara', 'character', ['The girl']), t: asset('t', 'Tom') };
  it('refuses an alias that is taken, and a name that is an alias', () => {
    expect(nameConflict(all, asset('t', 'Tom', 'character', ['mara']))).toEqual({ alias: 'mara', name: 'Mara' });
    expect(nameConflict(all, asset('t', 'The Girl'))).toEqual({ alias: 'The Girl', name: 'Mara' });
  });
  it('allows two assets with the same name, and other kinds', () => {
    expect(nameConflict(all, asset('t', 'Mara'))).toBeUndefined();
    expect(nameConflict(all, asset('p', 'Boat', 'prop', ['Mara']))).toBeUndefined();
  });
});
