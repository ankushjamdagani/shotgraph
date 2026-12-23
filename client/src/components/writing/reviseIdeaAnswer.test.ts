import { describe, expect, it } from 'vitest';
import { premiseMoved, reviseIdeaAnswer } from './reviseIdeaAnswer';

const turns = [
  { question: 'Who?', answer: 'Arthur.', options: ['Arthur.', 'Rose.'] },
  { question: 'Why?', answer: 'To escape.', options: ['To hide.'] },
  { question: 'When?', skipped: true, options: ['Tomorrow.'] },
  { question: 'Where?', options: ['Paris.'] },
];

describe('changing an answer', () => {
  it('marks only later answers for another look', () => {
    const next = reviseIdeaAnswer(turns, 0, 'Rose.');
    expect(next[0]).toMatchObject({ answer: 'Rose.', skipped: false });
    expect(next[1].review?.status).toBe('pending');
    expect(next[2]).toBe(turns[2]);
    expect(next[3]).toBe(turns[3]);
  });
  it('keeps a written answer so it can be chosen again', () => {
    const next = reviseIdeaAnswer(turns, 1, 'To hide.');
    expect(next[1].previousAnswers).toEqual(['To escape.']);
    expect(reviseIdeaAnswer(next, 1, 'To escape.')[1].previousAnswers).toEqual([]);
  });
  it('skips a question when its answer is removed', () => {
    expect(reviseIdeaAnswer(turns, 0)[0]).toMatchObject({ answer: undefined, skipped: true });
  });
});

describe('noticing a changed premise', () => {
  it('ignores spacing, and an edit that was undone', () => {
    expect(premiseMoved('A last train.', 'A last train.', turns)).toBe(false);
    expect(premiseMoved(' A last\n\ntrain. ', 'A last train.', turns)).toBe(false);
    expect(premiseMoved('A first train.', 'A last train.', turns)).toBe(true);
  });
  it('stays quiet without answers or without anything to compare', () => {
    expect(premiseMoved('A first train.', 'A last train.', [turns[2]])).toBe(false);
    expect(premiseMoved('A first train.', '', turns)).toBe(false);
  });
});
