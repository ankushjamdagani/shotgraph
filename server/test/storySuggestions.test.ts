import { describe, expect, it } from 'vitest';
import { describeStructure, storyStructureSchema } from '../src/domain/story.js';
import { storyDirectionsPrompt, storyPartPrompt, storyPartSchema } from '../src/domain/storySuggestions.js';

describe('story suggestions', () => {
  it('tells the model to follow the structure, the feel and the pace, and to leave the current story', () => {
    const prompt = storyDirectionsPrompt({
      mood: 'Tender', pacing: 'Unhurried', directive: 'Structure: Slow Burn',
      current: { title: 'Two Loaves', story: 'Mara waits.' }, avoid: ['Cold Ovens'],
    });
    expect(prompt).toContain('"mood":"Tender"');
    expect(prompt).toContain('Mara waits.');
    expect(prompt).toMatch(/must follow how the film is told.*Structure.*mood.*pacing/s);
    expect(prompt).toContain('never the same story in other words');
  });

  it('asks for each part in its own words and in the language of the story', () => {
    const prompts = storyPartSchema.options.map((field) => storyPartPrompt(field, '{"premise":"x"}'));
    expect(new Set(prompts).size).toBe(3);
    for (const prompt of prompts) {
      expect(prompt).toContain('language of the story text');
      expect(prompt.endsWith('{"premise":"x"}')).toBe(true);
    }
  });

  it('says what every structure means, not only its name', () => {
    const said = storyStructureSchema.options.map((structure) => describeStructure(structure));
    expect(new Set(said).size).toBe(said.length);
    for (const text of said) expect(text).toMatch(/^[A-Z][\w' -]+: .{60,}\.$/);
    expect(describeStructure(undefined)).toBe(describeStructure('three_act'));
  });
});
