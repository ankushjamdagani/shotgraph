import { describe, expect, it } from 'vitest';
import type { NamedAsset } from '../../src/domain/assetMentions.js';
import { isTypo, likelyAsset, nameIndex, suggestNames } from '../../src/domain/nameSuggestions.js';

const asset = (id: string, name: string, category: NamedAsset['category'] = 'character', aliases?: string[]): NamedAsset => ({ id, name, category, aliases });
const cast = [
  asset('kitten', 'The Tiny Kitten'), asset('mara', 'Mara Vale'), asset('will', 'Will Hunter'), asset('henry', 'Henry'),
  asset('martin', 'Martin'), asset('maria', 'Maria'), asset('man', 'The Old Man'),
  asset('harbour', 'Harbour', 'environment'), asset('light', 'The Old Lighthouse', 'environment'),
  asset('door', 'The Cellar Door', 'environment'), asset('lantern', 'Lantern', 'prop'), asset('lamp', 'Brass Lamp', 'prop'),
];
const found = (text: string, assets = cast, ignored: string[] = []) =>
  suggestNames(text, nameIndex(assets, ignored)).map(({ words, reason, assetIds }) => [words, reason, assetIds.join()]);

describe('suggestNames: strong matches', () => {
  it.each([
    ['She lifts the kitten.', 'the kitten', 'part', 'kitten'],
    ['The kitten sleeps.', 'The kitten', 'part', 'kitten'],
    ["He strokes the kitten's ear.", 'the kitten', 'part', 'kitten'],
    ['THE KITTEN jumps.', 'THE KITTEN', 'part', 'kitten'],
    ['Smoke over the lighthouse.', 'the lighthouse', 'part', 'light'],
    ['He lights the lamp.', 'the lamp', 'part', 'lamp'],
    ['Vale runs.', 'Vale', 'part', 'mara'],
    ['Then Vale runs.', 'Vale', 'part', 'mara'],
    ['Captain Vale runs.', 'Vale', 'part', 'mara'],
    ['A shout. Hunter turns.', 'Hunter', 'part', 'will'],
    ['He sees Hnery there.', 'Hnery', 'typo', 'henry'],
    ['Fog in the harbor.', 'harbor', 'typo', 'harbour'],
    ['She drops the lantren.', 'lantren', 'typo', 'lantern'],
    ['Then the tiny kiten yawns.', 'the tiny kiten', 'typo', 'kitten'],
  ])('%s', (text, words, reason, id) => expect(found(text)).toEqual([[words, reason, id]]));
});

describe('suggestNames: must not match', () => {
  it.each([
    ['A kitten sleeps.', 'any kitten'],
    ['The tiny kitten sleeps.', 'already links'],
    ['The tiny bird.', 'only a describing word'],
    ['The old man coughs. The man leaves.', 'the generic word alone'],
    ['He opens the door.', 'a generic thing'],
    ['Will she go? She will.', 'an ordinary word at the start'],
    ['Will waits.', 'a first name that is also a word'],
    ['The hunter aims.', 'a surname as an ordinary word'],
    ['A green vale below.', 'a surname without its capital'],
    ['They cross Vale Street.', 'part of another name'],
    ['John Vale enters.', 'someone else of that family'],
    ['Marvin enters.', 'another name one letter away'],
    ['Then Marina enters.', 'another name with one letter more'],
    ['Then Mario enters.', 'another ending'],
    ['Three lanterns glow.', 'a plural'],
    ['She trips on the lamp-post.', 'half of a joined word'],
    ['He says henri.', 'no capital'],
    ['', 'nothing'],
  ])('%s (%s)', (text) => expect(found(text)).toEqual([]));

  it('shows nothing when two assets fit equally well', () => {
    expect(found('The kitten sleeps.', [...cast, asset('black', 'The Black Kitten')])).toEqual([]);
    expect(found('Vale runs.', [...cast, asset('tom', 'Tom Vale')])).toEqual([]);
  });
  it('never asks again about words that are not a name', () => {
    expect(found('The kitten sleeps.', cast, ['the kitten'])).toEqual([]);
    expect(found('Vale runs to the lamp.', cast, ['VALE'])).toEqual([['the lamp', 'part', 'lamp']]);
  });
});

describe('suggestNames: shared names', () => {
  const two = [asset('a', 'Mara'), asset('b', 'Mara')];
  it('offers everyone who has the name', () => {
    expect(found('Mara runs.', two)).toEqual([['Mara', 'shared', 'a,b']]);
    expect(found('The boat rocks.', [asset('p', 'Boat', 'prop'), asset('e', 'Boat', 'environment')])).toEqual([['boat', 'shared', 'p,e']]);
  });
  it('keeps quiet where it is known who is meant, and asks again elsewhere', () => {
    const index = nameIndex(two);
    const here = { of: () => 'b', gone: new Set<string>() };
    expect(suggestNames('Mara runs.', index, here)).toEqual([]);
    expect(suggestNames('Mara runs.', index)).toHaveLength(1);
  });
  it('asks about the only one left when the one who was meant is deleted', () => {
    const here = { of: () => undefined, gone: new Set(['mara']) };
    expect(suggestNames('Mara runs.', nameIndex([two[0]]), here)).toMatchObject([{ words: 'Mara', reason: 'shared', assetIds: ['a'] }]);
  });
  it('still needs the capital of a person', () => {
    expect(found('She will wait.', [asset('a', 'Will'), asset('b', 'Will')])).toEqual([]);
  });
});

describe('isTypo', () => {
  it.each([['hnery', 'henry', true], ['harbor', 'harbour', true], ['lantren', 'lantern', true], ['marvin', 'martin', false],
    ['maria', 'marina', false], ['helen', 'helena', false], ['mara', 'mara', false], ['mars', 'mara', false], ['jason', 'mason', false],
  ])('%s / %s: %s', (a, b, expected) => expect(isTypo(a, b)).toBe(expected));
});

describe('likelyAsset', () => {
  const people = cast.filter((entry) => entry.category === 'character');
  const places = cast.filter((entry) => entry.category === 'environment');
  it.each([['KITTEN', 'kitten'], ['THE KITTEN', 'kitten'], ['MARA', 'mara'], ['VALE', 'mara'], ['HENRY (V.O.)', 'henry'], ['HNERY', 'henry'],
    ['MAN', undefined], ['WILL', undefined], ['MARVIN', undefined], ['YOUNG MARA', undefined], ['TOM', undefined], ['', undefined],
  ])('speaker %s: %s', (name, id) => expect(likelyAsset(name, people)?.id).toBe(id));
  it.each([['HARBOR', 'harbour'], ['LIGHTHOUSE', 'light'], ['DOOR', undefined], ['HARBOUR STAIRS', undefined]])(
    'place %s: %s', (name, id) => expect(likelyAsset(name, places)?.id).toBe(id));
});

it('reads a long script once, then only the line that changed', () => {
  const index = nameIndex(cast);
  const lines = Array.from({ length: 3000 }, (_, i) => `${i}. Vale carries the kitten along the harbor wall while Henry waits by the old lighthouse door.`);
  const read = () => { const from = performance.now(); lines.forEach((line) => suggestNames(line, index)); return performance.now() - from; };
  const first = read();
  lines[1500] += ' Then';
  const again = read();
  expect(again).toBeLessThan(first / 5);
});
