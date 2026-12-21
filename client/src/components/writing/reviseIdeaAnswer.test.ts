import { describe, it, expect } from 'vitest';
import { reviseIdeaAnswer } from './reviseIdeaAnswer';

const turns = [
  { question: 'Who?', answer: 'Arthur.', options: ['Arthur.', 'Rose.'] },
  { question: 'Why?', answer: 'To escape.', options: ['To escape.'] },
  { question: 'When?', skipped: true, options: ['Tomorrow.'] },
];
describe('earlier idea answers', () => {
  it('replaces only the chosen paragraph and marks later answers for review', () => {
    const result = reviseIdeaAnswer('My opening.\n\nArthur.\n\nTo escape.\n\nMy ending.', turns, 0, 'Rose.');
    expect(result.pitch).toBe('My opening.\n\nRose.\n\nTo escape.\n\nMy ending.');
    expect(result.needsConfirmation).toBe(false);
    expect(result.history[1].review?.status).toBe('pending');
    expect(result.history[2]).toEqual(turns[2]);
  });
  it.each(['Arthur.\n\nArthur.', 'It was Arthur.', 'Arthur returns.'])(
    'protects ambiguous or edited text: %s',
    (text) => {
      const result = reviseIdeaAnswer(text, turns, 0, 'Rose.');
      expect(result.needsConfirmation).toBe(true);
      expect(result.pitch).toContain(text);
    },
  );
  it('removes only the original answer and keeps its options for reuse', () => {
    const result = reviseIdeaAnswer('Opening.\n\nArthur.\n\nTo escape.', turns, 0);
    expect(result.pitch).toBe('Opening.\n\nTo escape.');
    expect(result.history[0].options).toEqual(turns[0].options);
    expect(result.history[0].skipped).toBe(true);
    expect(reviseIdeaAnswer(result.pitch, result.history, 0, 'Rose.').pitch).toBe(
      'Opening.\n\nRose.\n\nTo escape.',
    );
  });
});
