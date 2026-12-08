import { describe, it, expect } from 'vitest';
import {
  IdeaSharpenInputSchema,
  IdeaSharpenOutputSchema,
  normalizeNextQuestionResponse,
  normalizeSynthesizeResponse,
} from '../../src/skills/ideation/skillIdeaSharpen.js';

describe('skill-idea-sharpen sequential mode', () => {
  it('accepts next_question input with prior answers, skipped items, and genre', () => {
    const parsed = IdeaSharpenInputSchema.parse({
      mode: 'next_question',
      rawIdea: 'A lone lighthouse keeper hears a voice on a dead radio.',
      genre: 'Psychological thriller',
      answers: [
        {
          question: 'Who is the keeper?',
          topic: 'protagonist',
          answer: 'A retired sonar operator hiding from a mistake.',
        },
        {
          question: 'What is the scale?',
          topic: 'scale',
          answer: '(Skipped)',
          skipped: true,
        },
      ],
    });

    expect(parsed.mode).toBe('next_question');
    expect(parsed.genre).toBe('Psychological thriller');
    expect(parsed.maxQuestions).toBe(4);
    expect(parsed.answers).toHaveLength(2);
    expect(parsed.answers?.[1].skipped).toBe(true);
  });

  it('normalizes a single question response and falls back to done when empty or insufficient options', () => {
    const normalized = normalizeNextQuestionResponse(
      {
        done: false,
        question: {
          topic: 'stakes',
          question: 'What happens if the keeper ignores the voice?',
          options: [
            { label: 'A ship runs aground', description: 'Lives depend on the signal', recommended: true },
            { label: 'The past catches up', description: 'The voice knows their secret' },
          ],
        },
      },
      1,
    );

    const parsed = IdeaSharpenOutputSchema.parse(normalized);
    expect(parsed.done).toBe(false);
    expect(parsed.question?.id).toBe('q2');
    expect(parsed.question?.topic).toBe('stakes');
    expect(parsed.question?.options).toHaveLength(2);

    expect(IdeaSharpenOutputSchema.parse(normalizeNextQuestionResponse({ done: true }, 2))).toEqual({
      done: true,
    });

    expect(
      IdeaSharpenOutputSchema.parse(
        normalizeNextQuestionResponse({ question: { question: 'Too few', options: [{ label: 'Only one' }] } }, 0),
      ),
    ).toEqual({ done: true });
  });

  it('validates refine mode inputs for targeted single-field updates', async () => {
    const { IdeaSharpenInputSchema } = await import('../../src/skills/ideation/skillIdeaSharpen.js');
    const parsed = IdeaSharpenInputSchema.parse({
      mode: 'refine',
      rawIdea: 'A courier finds a lost robot dog.',
      targetField: 'stakes',
      direction: 'Raise the personal cost',
      existingIdea: {
        logLine: 'A courier risks curfew to save a robot dog.',
        protagonist: { nameOrRole: 'Mara', want: 'Finish her route', flaw: 'Never slows down' },
        opposition: 'Curfew drones',
        stakes: 'Loses her license',
        dramaticQuestion: 'Will Mara risk her livelihood?',
        endingFeel: 'bittersweet',
        scale: 'contained',
      },
    });
    expect(parsed.mode).toBe('refine');
    expect(parsed.targetField).toBe('stakes');
    expect(parsed.direction).toBe('Raise the personal cost');
  });

  it('infers scale from fallback text when synthesize output omits scale', () => {
    const parsed = IdeaSharpenOutputSchema.parse(
      normalizeSynthesizeResponse(
        {
          idea: {
            logLine: 'A courier outruns rival crews.',
            protagonist: { nameOrRole: 'Kai', want: 'Deliver the drive', flaw: 'Trusts no one' },
            opposition: 'Three syndicate crews',
            stakes: 'Captured if caught',
            dramaticQuestion: 'Will Kai reach the border?',
            endingFeel: 'bittersweet',
          },
        },
        undefined,
        'A multi-vehicle highway chase across the desert',
      ),
    );
    expect(parsed.idea?.scale).toBe('multi_location');
  });
});
