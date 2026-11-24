import { test, expect, vi } from 'vitest';
import { storyArcInput, storyArcOutput, skillStoryArc } from '../../src/skills/story/skillStoryArc.js';
import { runModelJson } from '../../src/runners/modelRunner.js';
import { planningSubject } from '../../src/domain/planningSubject.js';
vi.mock('../../src/runners/modelRunner.js', () => ({ runModelJson: vi.fn() }));

test('Story arc uses its own contract and selected premise, with provider budget', async () => {
  const input = storyArcInput.parse({ premise: 'A kid in a red hat runs with his dog.', synopsis: 'A quiet reunion.', structure: 'three_act', pacing: 'slow_burn', durationSec: 30 });
  vi.mocked(runModelJson).mockResolvedValue({ synopsis: 'Setup, obstacle, reunion.' });
  expect(await skillStoryArc.execute(input, { projectRoot: '/tmp', modelEngine: 'antigravity-cli', timeoutMs: 300000 })).toEqual({ synopsis: 'Setup, obstacle, reunion.' });
  expect(vi.mocked(runModelJson).mock.calls[0][0]).toContain('A quiet reunion.');
  expect(vi.mocked(runModelJson).mock.calls[0][2]).toMatchObject({ timeoutMs: 300000 });
  expect(storyArcOutput.safeParse({ prompt: 'Wrong Shot contract' }).success).toBe(false);
});

test('visual subject resolves ancestors and never substitutes spoken dialogue', () => {
  const story = { id: 'story', stage: 'story', prompt: 'Kid, red hat, dog, sci-fi street.', artifacts: {} };
  const script = { id: 'script', parentId: story.id, stage: 'script', prompt: 'Spoken dialogue only.', artifacts: { textContent: '' } };
  const shot = { id: 'shot', parentId: script.id, stage: 'shot', prompt: '', artifacts: {} };
  const project = { nodes: { story, script, shot } };
  expect(planningSubject(project, shot)).toBe(story.prompt);
  script.artifacts.textContent = 'The dog runs through a neon street.';
  expect(planningSubject(project, shot)).toBe(script.artifacts.textContent);
  shot.prompt = 'Close-up of red hat.';
  expect(planningSubject(project, shot)).toBe(shot.prompt);
  shot.prompt = ''; shot.parentId = shot.id;
  expect(planningSubject(project, shot)).toBe('');
});
