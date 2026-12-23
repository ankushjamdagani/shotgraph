import { z } from 'zod';
import { SkillDefinition, SkillExecutionContext } from '../core/types.js';
import { runModelJson } from '../../runners/modelRunner.js';
import { ideaFieldsSchema, ideaInputSchema } from '../../domain/idea.js';

export const IdeaQuestionOptionSchema = z.object({
  label: z.string().min(1),
  description: z.string().default(''),
  recommended: z.boolean().optional(),
});

export const IdeaQuestionSchema = z.object({
  id: z.string().min(1),
  topic: z.enum(['conflict', 'stakes', 'ending', 'other']).default('other'),
  question: z.string().min(1),
  options: z.array(IdeaQuestionOptionSchema).min(2).max(5),
});

export const IdeaAnswerSchema = z.object({
  question: z.string(),
  topic: z.string().optional(),
  answer: z.string().trim().min(1),
  skipped: z.boolean().optional(),
});

export const IdeaRefineFieldSchema = z.enum([
  'all',
  'pitch',
  'logLine',
  'dramaticQuestion',
  'payoff',
]);
export type IdeaRefineField = z.infer<typeof IdeaRefineFieldSchema>;

export const IdeaSharpenInputSchema = z.object({
  mode: z.enum(['next_question', 'synthesize', 'refine']),
  premiseOnly: z.boolean().optional(),
  rawIdea: z.string().trim().min(1),
  genre: z.string().trim().optional(),
  targetDurationSec: z.number().positive().optional(),
  existingIdea: ideaInputSchema.optional(),
  answers: z.array(IdeaAnswerSchema).optional(),
  maxQuestions: z.number().int().min(1).max(6).default(4),
  targetField: IdeaRefineFieldSchema.default('all'),
  direction: z.string().trim().max(2000).optional(),
});
export type IdeaSharpenInput = z.infer<typeof IdeaSharpenInputSchema>;

export const IdeaSharpenOutputSchema = z.object({
  question: IdeaQuestionSchema.optional(),
  done: z.boolean().optional(),
  idea: z.object({
    pitch: z.string().optional(),
    logLine: z.string().min(1).optional(),
    dramaticQuestion: z.string(),
    payoff: z.string().optional(),
  }).optional(),
});
export type IdeaSharpenOutput = z.infer<typeof IdeaSharpenOutputSchema>;

const ALLOWED_TOPICS = new Set(['conflict', 'stakes', 'ending', 'other']);

function normalizeTopic(rawTopic: unknown): z.infer<typeof IdeaQuestionSchema>['topic'] {
  if (typeof rawTopic !== 'string') return 'other';
  const t = rawTopic.trim();
  if (ALLOWED_TOPICS.has(t)) return t as z.infer<typeof IdeaQuestionSchema>['topic'];
  const lower = t.toLowerCase();
  if (lower.includes('conflict') || lower.includes('oppos') || lower.includes('antagon') || lower.includes('protagonist')) return 'conflict';
  if (lower.includes('stake') || lower.includes('risk')) return 'stakes';
  if (lower.includes('end') || lower.includes('payoff') || lower.includes('resolv')) return 'ending';
  return 'other';
}

function normalizeSingleQuestion(candidate: any, index: number): z.infer<typeof IdeaQuestionSchema> | null {
  if (!candidate || typeof candidate !== 'object' || typeof candidate.question !== 'string' || !candidate.question.trim()) {
    return null;
  }

  const rawOptions = Array.isArray(candidate.options) ? candidate.options : [];
  const options = rawOptions
    .map((opt: any) => {
      if (typeof opt === 'string') {
        return { label: opt.trim(), description: '' };
      }
      if (!opt || typeof opt !== 'object') return null;
      const label =
        typeof opt.label === 'string'
          ? opt.label.trim()
          : typeof opt.text === 'string'
            ? opt.text.trim()
            : '';
      if (!label) return null;
      return {
        label,
        description: typeof opt.description === 'string' ? opt.description.trim() : '',
        ...(opt.recommended === true ? { recommended: true } : {}),
      };
    })
    .filter((opt: any): opt is z.infer<typeof IdeaQuestionOptionSchema> => Boolean(opt))
    .slice(0, 5);

  if (options.length < 2) {
    return null;
  }

  return {
    id:
      typeof candidate.id === 'string' && candidate.id.trim()
        ? candidate.id.trim()
        : `q${index + 1}`,
    topic: normalizeTopic(candidate.topic),
    question: candidate.question.trim(),
    options,
  };
}

export function normalizeNextQuestionResponse(raw: unknown, nextIndex = 0): unknown {
  if (!raw || typeof raw !== 'object') return raw;
  const obj = raw as Record<string, any>;
  if (obj.done === true) {
    return { done: true };
  }

  const candidate =
    obj.question && typeof obj.question === 'object'
      ? obj.question
      : Array.isArray(obj.questions) && obj.questions.length > 0
        ? obj.questions[0]
        : typeof obj.question === 'string'
          ? obj
          : null;

  const normalized = normalizeSingleQuestion(candidate, nextIndex);
  if (!normalized) {
    return { done: true };
  }

  return {
    done: false,
    question: normalized,
  };
}

export function normalizeSynthesizeResponse(
  raw: unknown,
  fallback?: Partial<z.infer<typeof ideaFieldsSchema>>,
  fallbackText?: string,
): unknown {
  if (!raw || typeof raw !== 'object') return raw;
  const obj = raw as Record<string, any>;
  const src = obj.idea && typeof obj.idea === 'object' ? obj.idea : obj;
  const pitch = String(src.pitch ?? '').trim() || fallback?.pitch || fallbackText?.trim() || '';
  const logLine = String(src.logLine ?? src.logline ?? '').trim() || fallback?.logLine || pitch;

  return {
    idea: {
      ...(pitch ? { pitch } : {}),
      logLine,
      dramaticQuestion:
        String(src.dramaticQuestion ?? src.dramatic_question ?? '').trim() || fallback?.dramaticQuestion || '',
      payoff: String(src.payoff ?? src.endingPayoff ?? '').trim() || fallback?.payoff || '',
    },
  };
}

export const skillIdeaSharpen: SkillDefinition<IdeaSharpenInput, IdeaSharpenOutput> = {
  id: 'skill-idea-sharpen',
  name: 'Sharpen Film Idea (Q&A)',
  description: 'Parses a raw film idea, asks targeted multiple-choice questions about conflict, stakes, and ending, and proposes sharpened Idea fields.',
  version: '2.0.0',
  inputSchema: IdeaSharpenInputSchema,
  outputSchema: IdeaSharpenOutputSchema,

  async execute(input: IdeaSharpenInput, context: SkillExecutionContext): Promise<IdeaSharpenOutput> {
    if (input.mode === 'next_question') {
      const priorAnswers = input.answers ?? [];
      if (priorAnswers.length >= input.maxQuestions) {
        return { done: true };
      }

      const historyBlock = priorAnswers.length
        ? priorAnswers
            .map(
              (a, i) =>
                `${i + 1}. [${a.topic || 'other'}] ${a.question}\n   ${
                  a.skipped ? 'Creator skipped this question — do not re-ask this topic.' : `Creator chose: ${a.answer}`
                }`,
            )
            .join('\n')
        : '(None yet — this is Question 1.)';

      const prompt = `You are a seasoned filmmaker and story development executive.
A creator pitched this raw film idea:
"${input.rawIdea}"
${input.genre ? `Genre: ${input.genre}` : ''}
${input.existingIdea ? `Existing details (do not re-ask unless clearly incomplete): ${JSON.stringify(input.existingIdea)}` : ''}

SO FAR (Question ${priorAnswers.length + 1} of up to ${input.maxQuestions}):
${historyBlock}

Analyze what is already clear from the pitch and the creator's previous answers, and decide the SINGLE highest-leverage remaining missing or vague dramatic pillar among:
- Conflict (who wants what, and what pushes back)
- Stakes (what they risk or lose if they fail)
- Ending (how the central tension resolves / emotional payoff)

Rules:
1. Never ask about details the user already stated in the pitch or already answered/skipped above.
2. CRITICAL: Your question AND every option MUST directly build on the creator's previous answers so far (never generic or disconnected from earlier choices).
3. Ask 1 concise, plain-English question (no film-school jargon).
4. Provide 3 to 4 concrete, vivid options tailored specifically to this idea and prior choices.
5. Put your strongest dramatic choice first and mark "recommended": true on that first option only.
6. If conflict, stakes, and ending are already clear and no further question is needed, return {"done": true}.

Return JSON only with this exact structure:
{
  "done": false,
  "question": {
    "id": "q${priorAnswers.length + 1}",
    "topic": "conflict | stakes | ending",
    "question": "<1 concise question>",
    "options": [
      { "label": "<strongest tailored choice>", "description": "<1-line dramatic reason>", "recommended": true },
      { "label": "<alternative choice>", "description": "<1-line dramatic reason>" },
      { "label": "<alternative choice>", "description": "<1-line dramatic reason>" }
    ]
  }
}`;

      const raw = await runModelJson<unknown>(prompt, context.modelEngine, {
        ...context,
        cwd: context.projectRoot,
        model: context.modelName,
      });
      return IdeaSharpenOutputSchema.parse(normalizeNextQuestionResponse(raw, priorAnswers.length));
    }

    if (input.mode === 'refine') {
      const baseIdea = {
        pitch: input.existingIdea?.pitch || input.rawIdea,
        logLine: input.existingIdea?.logLine || input.rawIdea,
        dramaticQuestion: input.existingIdea?.dramaticQuestion ?? '',
        payoff: input.existingIdea?.payoff ?? '',
        answers: input.existingIdea?.answers,
      };
      const target = input.targetField ?? 'all';
      if (target !== 'all') {
        const fieldSpec: Record<Exclude<IdeaRefineField, 'all'>, string> = {
          pitch: '{"pitch":"sharp 1-3 sentence pitch"}',
          logLine: '{"logLine":"1-2 crisp sentences"}',
          dramaticQuestion: '{"dramaticQuestion":"single Will X...? question"}',
          payoff: '{"payoff":"concrete ending beat or emotional resolution"}',
        };
        const raw = await runModelJson<Record<string, any>>(
          `Refine ONLY the "${target}" field for this film Idea based on the creator's direction and existing Idea context.\n` +
            JSON.stringify({ rawPitch: input.rawIdea, genre: input.genre, existingIdea: baseIdea, direction: input.direction }) +
            `\nexistingIdea.answers are the creator's decisions, kept beside the pitch. Stay consistent with them and do not copy them into the pitch.\nReturn JSON only: ${fieldSpec[target]}.`,
          context.modelEngine,
          { ...context, cwd: context.projectRoot, model: context.modelName },
        );
        const merged = {
          ...baseIdea,
          ...(typeof raw?.[target] === 'string' && raw[target].trim()
            ? { [target]: raw[target].trim() }
            : {}),
        };
        return IdeaSharpenOutputSchema.parse({ idea: merged });
      }

      const raw = await runModelJson<unknown>(
        `Refine this structured film Idea as a whole based on the creator's direction. Keep unchanged parts faithful.\n` +
          JSON.stringify({ rawPitch: input.rawIdea, genre: input.genre, existingIdea: baseIdea, direction: input.direction }) +
          "\nexistingIdea.answers are the creator's decisions, kept beside the pitch. Stay consistent with them and do not copy them into the pitch." +
          '\nReturn JSON only: {"idea":{"pitch":"...","logLine":"...","dramaticQuestion":"...","payoff":"..."}}.',
        context.modelEngine,
        { ...context, cwd: context.projectRoot, model: context.modelName },
      );
      return IdeaSharpenOutputSchema.parse(normalizeSynthesizeResponse(raw, baseIdea, input.rawIdea));
    }

    const answersBlock = (input.answers ?? [])
      .filter((a) => !a.skipped && a.answer.trim() && a.answer !== '(Skipped)')
      .map((a, i) => `${i + 1}. ${a.question}\n   Answer: ${a.answer}`)
      .join('\n');

    if (input.premiseOnly) {
      const raw = await runModelJson<unknown>([
        'Refine the film premise using the creator’s answers. Keep their voice and language. Express the central conflict and stakes in one to three sentences.',
        'Return only JSON {"pitch":"...","dramaticQuestion":"What if ...?"}.',
        JSON.stringify({ premise: input.rawIdea, genre: input.genre, answers: answersBlock }),
      ].join('\n'), context.modelEngine, {
        ...context, cwd: context.projectRoot, model: context.modelName,
      });
      return { idea: z.object({ pitch: z.string().trim().min(1), dramaticQuestion: z.string().default('') }).parse(raw) };
    }

    const prompt = `You are a seasoned filmmaker and story development executive.
Synthesize the creator's raw pitch and their Q&A answers into sharp, concise Idea fields.

RAW PITCH:
"${input.rawIdea}"
${input.genre ? `GENRE: ${input.genre}` : ''}
${input.existingIdea ? `Existing fields: ${JSON.stringify(input.existingIdea)}` : ''}

CREATOR ANSWERS:
${answersBlock || '(No extra answers provided; infer the strongest dramatic defaults faithful to the pitch.)'}

Rules:
1. Keep everything faithful to the raw pitch and the creator's answers. Do not invent unrelated subplots.
2. "pitch": A sharpened 1 to 3 sentence pitch incorporating the conflict, stakes, and tone from the answers.
3. "logLine": 1 to 2 crisp sentences (character + inciting incident + goal + stakes).
4. "dramaticQuestion": A single "Will X...?" tension question the audience waits to see answered.
5. "payoff": A concrete ending beat or emotional resolution (under 25 words).

Return JSON only with this exact structure:
{
  "idea": {
    "pitch": "<1-3 crisp sentences>",
    "logLine": "<1-2 sentences>",
    "dramaticQuestion": "<Will they...? question>",
    "payoff": "<concrete ending payoff>"
  }
}`;

    const raw = await runModelJson<unknown>(prompt, context.modelEngine, {
      ...context,
      cwd: context.projectRoot,
      model: context.modelName,
    });
    return IdeaSharpenOutputSchema.parse(normalizeSynthesizeResponse(raw, input.existingIdea, input.rawIdea));
  },
};
