import { describe, it, expect } from 'vitest';
import {
  IdeaSharpenInputSchema,
  IdeaSharpenOutputSchema,
  normalizeNextQuestionResponse,
  normalizeSynthesizeResponse,
} from '../../src/skills/ideation/skillIdeaSharpen.js';

describe('skill-idea-sharpen sequential mode', () => {
  it('accepts a Write premise without a second pitch field', () => {
    const input = IdeaSharpenInputSchema.parse({
      mode: 'synthesize', premiseOnly: true, rawIdea: 'A keeper hears a voice.',
    });
    expect(input.premiseOnly).toBe(true);
    const idea = { pitch: input.rawIdea, dramaticQuestion: 'What if it is her own voice?' };
    expect(IdeaSharpenOutputSchema.parse({ idea })).toEqual({ idea });
  });

  it('accepts next_question input with prior answers, skipped items, and genre', () => {
    const parsed = IdeaSharpenInputSchema.parse({
      mode: 'next_question',
      rawIdea: 'A lone lighthouse keeper hears a voice on a dead radio.',
      genre: 'Psychological thriller',
      answers: [
        {
          question: 'Who pushes back against the keeper?',
          topic: 'conflict',
          answer: 'A retired sonar operator hiding from a mistake.',
        },
        {
          question: 'How does it end?',
          topic: 'ending',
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
    const parsed = IdeaSharpenInputSchema.parse({
      mode: 'refine',
      rawIdea: 'A courier finds a lost robot dog.',
      targetField: 'logLine',
      direction: 'Raise the personal cost',
      existingIdea: {
        pitch: 'A courier finds a lost robot dog.',
        logLine: 'A courier risks curfew to save a robot dog.',
        dramaticQuestion: 'Will Mara risk her livelihood?',
        payoff: 'She keeps the dog.',
        formatNotes: '30s',
        tags: ['sci-fi'],
      },
    });
    expect(parsed.mode).toBe('refine');
    expect(parsed.targetField).toBe('logLine');
    expect(parsed.direction).toBe('Raise the personal cost');
  });

  it('normalizes synthesize output into pitch, logLine, dramaticQuestion, and payoff without legacy fields', () => {
    const parsed = IdeaSharpenOutputSchema.parse(
      normalizeSynthesizeResponse(
        {
          idea: {
            pitch: 'A courier outruns rival crews across the desert.',
            logLine: 'A courier outruns rival crews.',
            dramaticQuestion: 'Will Kai reach the border?',
            payoff: 'Kai crosses the border at dawn.',
          },
        },
        undefined,
        'A multi-vehicle highway chase across the desert',
      ),
    );
    expect(parsed.idea).toEqual({
      pitch: 'A courier outruns rival crews across the desert.',
      logLine: 'A courier outruns rival crews.',
      dramaticQuestion: 'Will Kai reach the border?',
      payoff: 'Kai crosses the border at dawn.',
    });
  });
});
