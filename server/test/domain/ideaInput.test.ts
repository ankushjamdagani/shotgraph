import { describe, expect, it } from 'vitest';
import { answersText, ideaAnswers, ideaInput, ideaInputSchema, withAnswers } from '../../src/domain/idea.js';
import { planningSubject } from '../../src/domain/planningSubject.js';
import { filmCameraApproach } from '../../src/domain/treatment.js';

const turns = [
  { question: 'Who left the loaf?', options: ['A boy.'], answer: 'A boy who sleeps above the shop.' },
  { question: 'Is it shot on a drone?', options: ['Yes.'], skipped: true },
  { question: 'How does it look?', options: ['Handheld.'], answer: 'Filmed handheld, close to the dough.' },
  { question: 'How does it end?', options: ['At dawn.'] },
];
const idea = {
  id: 'idea', stage: 'ideation', parentId: null, prompt: '',
  artifacts: { pitch: 'A baker finds a warm loaf.', notes: 'No dialogue.', formatNotes: 'Vertical.', ideaTurns: turns },
};

describe('what a prompt gets from an Idea', () => {
  it('pairs answers with their questions and leaves out skipped and open ones', () => {
    expect(ideaAnswers(turns)).toEqual([
      { question: 'Who left the loaf?', answer: 'A boy who sleeps above the shop.' },
      { question: 'How does it look?', answer: 'Filmed handheld, close to the dough.' },
    ]);
    expect(ideaAnswers([turns[1]])).toBeUndefined();
    expect(answersText(turns)).toBe(
      'Who left the loaf?\nA boy who sleeps above the shop.\n\nHow does it look?\nFilmed handheld, close to the dough.',
    );
  });

  it('joins the answers to a text without their questions', () => {
    expect(withAnswers('A warm loaf.', turns.slice(0, 2))).toBe('A warm loaf.\n\nA boy who sleeps above the shop.');
    expect(withAnswers(undefined, [])).toBe('');
  });

  it('keeps the premise as written, merges notes and drops empty fields', () => {
    const input = ideaInput(idea)!;
    expect(input).toEqual({
      pitch: 'A baker finds a warm loaf.',
      formatNotes: 'No dialogue.\n\nVertical.',
      answers: ideaAnswers(turns),
    });
    expect(ideaInputSchema.parse(input)).toEqual(input);
    expect(ideaInput({ prompt: 'From the prompt', artifacts: {} })).toEqual({ pitch: 'From the prompt' });
    expect(ideaInput({ prompt: '', artifacts: {} })).toBeUndefined();
  });

  it('takes camera wording from answers, never from questions', () => {
    const project = { nodes: { idea }, edges: {} };
    expect(filmCameraApproach(project as never, idea as never)).toBe('Filmed handheld, close to the dough.');
  });

  it('uses the answers when the Idea is all there is to plan from', () => {
    expect(planningSubject({ nodes: { idea } }, idea)).toBe(
      'A baker finds a warm loaf.\n\nA boy who sleeps above the shop.\n\nFilmed handheld, close to the dough.',
    );
  });
});
