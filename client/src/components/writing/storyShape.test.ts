import { describe, expect, it } from 'vitest';
import { STORY_STRUCTURE_LABELS, type StoryStructure } from '../../../../server/src/domain/story';
import { addToMiddle, drawTension, joinSynopsis, splitSynopsis, STORY_SHAPES, standHeights, timeAt } from './storyShape';

const structures = Object.keys(STORY_STRUCTURE_LABELS) as StoryStructure[];

describe('splitSynopsis', () => {
  it('takes the first paragraph as the opening and the rest as the middle', () => {
    const text = 'She finds a loaf.\n\nShe waits.\n\nFeet on the stairs.';
    const parts = splitSynopsis(text, 'three_act');
    expect(parts).toMatchObject({ opening: 'She finds a loaf.', middle: 'She waits.\n\nFeet on the stairs.' });
    expect(text.slice(parts.middleStart)).toBe(parts.middle);
  });

  it('divides one paragraph at the sentence nearest the break of its structure', () => {
    const text = 'One two three. Four five six. Seven eight nine. Ten eleven twelve.';
    expect(splitSynopsis(text, 'three_act').opening).toBe('One two three.');
    expect(splitSynopsis(text, 'slow_burn').opening).toBe('One two three. Four five six.');
    const parts = splitSynopsis(text, 'three_act');
    expect(text.slice(parts.middleStart)).toBe(parts.middle);
  });

  it('gives back what was written in the two fields', () => {
    for (const [opening, middle] of [['A long opening. With two sentences.', ''], ['', 'Only a middle.'], ['a', 'b\n\nc'], ['', '']]) {
      expect(splitSynopsis(joinSynopsis(opening, middle), 'three_act')).toMatchObject({ opening, middle });
    }
  });

  it('keeps a single sentence whole', () => {
    expect(splitSynopsis('She waits', 'loop')).toMatchObject({ opening: 'She waits', middle: '' });
  });
});

it('adds a passage to the middle without turning the whole story into the opening', () => {
  expect(addToMiddle('One two. Three four. Five six.', 'New.', 'three_act')).toBe('One two.\n\nThree four. Five six.\n\nNew.');
  expect(addToMiddle('', 'New.', 'three_act')).toBe('\n\nNew.');
});

describe.each(structures)('the shape of %s', (structure) => {
  const shape = STORY_SHAPES[structure];

  it('stays between 0 and 1 and starts its parts in order', () => {
    for (let i = 0; i <= 200; i++) {
      expect(shape.tension(i / 200)).toBeGreaterThanOrEqual(0);
      expect(shape.tension(i / 200)).toBeLessThanOrEqual(1);
    }
    expect(shape.parts[0][1]).toBe(0);
    expect(shape.parts[1][1]).toBeLessThan(shape.parts[2][1]);
  });

  it('starts each part at its own column', () => {
    expect([0, 0.3, 0.7].map((x) => timeAt(shape, x))).toEqual(shape.parts.map(([, at]) => expect.closeTo(at)));
  });

  it('leaves room for the curve under each text', () => {
    const art = drawTension(shape, 100, 17, [true, true, true]);
    const rows = art.edge.split('\n');
    const highest = (from: number, to: number) => rows.length - rows.findIndex((row) => row.slice(from, to).includes('*'));
    const heights = standHeights(shape);
    expect(heights[0]).toBeGreaterThan(highest(0, 30) * 12);
    expect(heights[1]).toBeGreaterThan(highest(30, 70) * 12);
    expect(heights[2]).toBeGreaterThan(highest(70, 100) * 12);
  });
});

it('draws only an outline for what is not written', () => {
  const shape = STORY_SHAPES.three_act;
  const nothing = drawTension(shape, 80, 13, [false, false, false]);
  expect(nothing.fill.trim() + nothing.edge.trim()).toBe('');
  expect(nothing.ghost).toContain('*');
  const open = drawTension(shape, 80, 13, [true, true, false]);
  expect(open.edge.split('\n').every((row) => !row.slice(56).trim())).toBe(true);
  expect(open.ghost.split('\n').every((row) => !row.slice(0, 56).trim())).toBe(true);
  const middleOnly = drawTension(shape, 80, 13, [false, true, false]);
  expect(middleOnly.edge.split('\n').every((row) => !row.slice(0, 24).trim())).toBe(true);
  expect(middleOnly.edge.split('\n').some((row) => row.slice(24, 56).includes('*'))).toBe(true);
});

