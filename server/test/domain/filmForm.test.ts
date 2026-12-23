import { describe, expect, it } from 'vitest';
import { creativeBriefSchema, effectiveBrief } from '../../src/domain/creativeBrief.js';
import { isAnimated, renderStyleOf, showsText, STYLE_GROUPS } from '../../src/domain/filmForm.js';
import { deriveTreatment } from '../../src/domain/styleTreatment.js';
import { storyTone } from '../../src/domain/treatment.js';

describe('film form', () => {
  it('knows how every suggested style is drawn', () => {
    const drawn = Object.fromEntries(STYLE_GROUPS.flatMap(({ choices }) => choices).map((style) => [style, renderStyleOf(style)]));
    expect(drawn).toEqual({
      'Live action': 'photographic', 'Archive footage': 'photographic', 'Phone footage': 'photographic',
      Anime: '2d_illustrated', '2D cartoon': '2d_illustrated', 'Comic book': '2d_illustrated', Watercolour: '2d_illustrated', 'Pixel art': '2d_illustrated',
      '3D animation': 'stylized_3d', 'Stop motion': 'stop_motion', Claymation: 'stop_motion', 'Paper cut-out': 'stop_motion',
      'Motion graphics': '2d_illustrated', Collage: 'mixed', 'Mixed media': 'mixed',
    });
    expect(renderStyleOf('Something new')).toBeUndefined();
    expect(isAnimated({ style: 'Phone footage' })).toBe(false);
  });
  it('lets a named look win over the style', () => {
    expect(deriveTreatment('', { style: 'Anime' }).renderStyle).toBe('2d_illustrated');
    expect(deriveTreatment('Gritty 16mm', { style: 'Anime' }).renderStyle).toBe('photographic');
  });
  it('allows words in the picture only where they belong', () => {
    expect([{ kind: 'Lyric video' }, { kind: 'Ad' }, { style: 'Motion graphics' }, { kind: 'Short film' }].map(showsText)).toEqual([true, true, true, false]);
  });
});

describe('mood', () => {
  const idea = { id: 'i', stage: 'ideation', artifacts: {}, creativeBrief: { mood: 'Playful' } };
  const story = (feel?: string, mood?: string) => ({ id: 's', stage: 'story', parentId: 'i', artifacts: { feel }, creativeBrief: { mood } });
  it("is the story's feel until the story has its own", () => {
    expect(storyTone(story(), idea).feel).toBe('Playful');
    expect(storyTone(story(undefined, 'Eerie'), idea).feel).toBe('Eerie');
    expect(storyTone(story('Tense'), idea).feel).toBe('Tense');
  });
  it('leaves the brief once the story has its own feel, so prompts never name two', () => {
    const film = (node: unknown) => ({ nodes: { i: idea, s: node }, edges: {}, scenes: [] }) as never;
    expect(effectiveBrief(film(story()), story() as never).mood).toBe('Playful');
    expect(effectiveBrief(film(story('Tense')), story('Tense') as never)).not.toHaveProperty('mood');
  });
  it('opens a brief saved with the old format field, and drops it', () => {
    expect(creativeBriefSchema.parse({ mode: 'animation', genre: 'Comedy' })).toEqual({ genre: 'Comedy' });
  });
});
