import { expect, test } from 'vitest';
import { storyText } from '../../src/domain/story.js';
import { planningSubject } from '../../src/domain/planningSubject.js';

test('the whole story is the synopsis followed by its ending', () => {
  expect(storyText({ synopsis: 'She waits.\n\n', payoff: ' He runs. ' })).toBe('She waits.\n\nEnding: He runs.');
  expect(storyText({ textContent: 'She waits.' })).toBe('She waits.');
  expect(storyText({ synopsis: '', payoff: 'He runs.' })).toBe('');
  expect(storyText(undefined)).toBe('');
});

test('a shot planned from the story also knows how it ends', () => {
  const story = { id: 'story', stage: 'story', prompt: '', artifacts: { synopsis: 'She waits.', payoff: 'He runs.' } };
  const shot = { id: 'shot', parentId: 'story', stage: 'shot', prompt: '', artifacts: {} };
  expect(planningSubject({ nodes: { story, shot } }, shot)).toContain('Ending: He runs.');
});
