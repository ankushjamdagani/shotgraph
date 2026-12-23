import Fastify from 'fastify';
import { afterAll, expect, it, vi } from 'vitest';
import { registerWritingPartnerRoutes } from '../../src/routes/writingPartnerRoutes.js';
import type { FilmProject } from '../../src/services/projectService.js';
import { runModelJson } from '../../src/runners/modelRunner.js';

vi.mock('../../src/runners/modelRunner.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/runners/modelRunner.js')>()),
  runModelJson: vi.fn(),
}));

const app = Fastify();
registerWritingPartnerRoutes(app, async () => ({ project: { id: 'film' } as FilmProject }));
afterAll(async () => {
  await app.close();
});

const first = { question: 'Who is on the train?', options: ['Arthur.', 'His sister.', 'The conductor.'] };
const next = { question: 'What does Arthur want?', options: ['A ticket.', 'A second chance.', 'A way out.'] };
function ask(history: unknown[], more = false) {
  return app.inject({
    method: 'POST',
    url: '/api/projects/film/writing/next-question',
    payload: {
      modelEngine: 'codex-cli',
      premise: 'Arthur boards the last train.',
      context: 'No dialogue',
      history,
      more,
    },
  });
}

it('grounds the next question in the draft and choices without treating unused options as facts', async () => {
  vi.mocked(runModelJson).mockResolvedValueOnce(next);
  const response = await ask([{ ...first, answer: first.options[0] }]);
  expect(response.json()).toEqual(next);
  const prompt = vi.mocked(runModelJson).mock.calls.at(-1)![0];
  expect(prompt).toContain('Arthur boards the last train.');
  expect(prompt).toContain('No dialogue');
  expect(prompt).toContain(first.question);
  expect(prompt).not.toContain(first.options[1]);
});

it('keeps the current question and filters duplicate alternatives when expanding', async () => {
  vi.mocked(runModelJson).mockResolvedValueOnce({
    ...next,
    options: ['Arthur.', 'A stranger.', 'A stranger.'],
  });
  const response = await ask([first], true);
  expect(response.json()).toEqual({ question: first.question, options: ['A stranger.'] });
});

it('rejects a repeated skipped question', async () => {
  vi.mocked(runModelJson).mockResolvedValueOnce(first);
  expect((await ask([{ ...first, skipped: true }])).statusCode).toBe(422);
});

it('reviews only the affected decisions and rejects a suggestion for an unrelated answer', async () => {
  const payload = {
    modelEngine: 'codex-cli',
    premise: 'His sister boards.',
    context: '',
    history: [
      { ...first, answer: first.options[1] },
      { ...next, answer: next.options[0], review: { status: 'pending' } },
    ],
  };
  const askReview = () =>
    app.inject({ method: 'POST', url: '/api/projects/film/writing/review-answers', payload });
  vi.mocked(runModelJson).mockResolvedValueOnce({
    reviews: [{ index: 1, status: 'revise', suggestion: 'She wants a ticket.' }],
  });
  expect((await askReview()).json().reviews[0].suggestion).toBe('She wants a ticket.');
  vi.mocked(runModelJson).mockResolvedValueOnce({ reviews: [{ index: 0, status: 'remove' }] });
  expect((await askReview()).statusCode).toBe(422);
});

it('limits screenplay continuity reviews to reports and revision previews to indexed edits', async () => {
  const generate = (task: string) => app.inject({
    method: 'POST',
    url: '/api/projects/film/writing/screenplay',
    payload: { task, modelEngine: 'codex-cli', context: 'Arthur has already boarded.' },
  });
  const edits = [{ index: 0, text: 'The carriage door slides shut.' }];
  const report = 'Scene 2 repeats the boarding from scene 1.';
  vi.mocked(runModelJson).mockResolvedValueOnce({ report, edits });
  expect((await generate('Check continuity')).json()).toEqual({ report });
  expect(vi.mocked(runModelJson).mock.calls.at(-1)?.[0]).toContain('Arthur has already boarded.');
  vi.mocked(runModelJson).mockResolvedValueOnce({ report, edits });
  expect((await generate('Improve pacing')).json()).toEqual({ edits });
});

it('asks for answers that stand beside the premise instead of extending it', async () => {
  vi.mocked(runModelJson).mockResolvedValueOnce(next);
  await ask([{ ...first, answer: first.options[0] }]);
  const question = vi.mocked(runModelJson).mock.calls.at(-1)![0];
  expect(question).not.toMatch(/append/i);
  expect(question).toContain('the premise wins');

  vi.mocked(runModelJson).mockResolvedValueOnce({ reviews: [{ index: 1, status: 'keep' }] });
  await app.inject({
    method: 'POST', url: '/api/projects/film/writing/review-answers',
    payload: {
      modelEngine: 'codex-cli', premise: 'A train leaves.', context: '',
      history: [{ ...first, answer: 'Arthur.' }, { ...next, answer: 'A ticket.', review: { status: 'pending' } }],
    },
  });
  expect(vi.mocked(runModelJson).mock.calls.at(-1)![0]).not.toContain('still contains the old');
});
