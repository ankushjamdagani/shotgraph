import { z } from 'zod';
import { SkillDefinition, SkillExecutionContext } from '../core/types.js';
import { runModelJson } from '../../runners/modelRunner.js';
import { ideaFieldsSchema, ideaScaleSchema, inferIdeaScale, type IdeaScale } from '../../domain/idea.js';

export const IdeaQuestionOptionSchema = z.object({
  label: z.string().min(1),
  description: z.string().default(''),
  recommended: z.boolean().optional(),
});

export const IdeaQuestionSchema = z.object({
  id: z.string().min(1),
  topic: z.enum(['protagonist', 'opposition', 'stakes', 'endingFeel', 'scale', 'other']).default('other'),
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
  'logLine',
  'dramaticQuestion',
  'protagonist',
  'opposition',
  'stakes',
]);
export type IdeaRefineField = z.infer<typeof IdeaRefineFieldSchema>;

export const IdeaSharpenInputSchema = z.object({
  mode: z.enum(['next_question', 'synthesize', 'refine']),
  rawIdea: z.string().trim().min(1),
  genre: z.string().trim().optional(),
  targetDurationSec: z.number().positive().optional(),
  existingIdea: ideaFieldsSchema.optional(),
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
    logLine: z.string().min(1),
    protagonist: z.object({
      nameOrRole: z.string(),
      want: z.string(),
      flaw: z.string(),
    }),
    opposition: z.string(),
    stakes: z.string(),
    dramaticQuestion: z.string(),
    endingFeel: z.string(),
    scale: ideaScaleSchema,
  }).optional(),
});
export type IdeaSharpenOutput = z.infer<typeof IdeaSharpenOutputSchema>;

const ALLOWED_TOPICS = new Set(['protagonist', 'opposition', 'stakes', 'endingFeel', 'scale', 'other']);

function normalizeTopic(rawTopic: unknown): z.infer<typeof IdeaQuestionSchema>['topic'] {
  if (typeof rawTopic !== 'string') return 'other';
  const t = rawTopic.trim();
  if (ALLOWED_TOPICS.has(t)) return t as z.infer<typeof IdeaQuestionSchema>['topic'];
  const lower = t.toLowerCase();
  if (lower.includes('protagonist') || lower.includes('character') || lower.includes('want') || lower.includes('flaw')) return 'protagonist';
  if (lower.includes('oppos') || lower.includes('conflict') || lower.includes('antagon')) return 'opposition';
  if (lower.includes('stake') || lower.includes('risk')) return 'stakes';
  if (lower.includes('end') || lower.includes('tone') || lower.includes('feel')) return 'endingFeel';
  if (lower.includes('scale') || lower.includes('scope') || lower.includes('location')) return 'scale';
  return 'other';
}

function normalizeScale(rawScale: unknown): IdeaScale {
  if (typeof rawScale !== 'string') return 'contained';
  const lower = rawScale.trim().toLowerCase();
  if (lower === 'multi_location' || lower.includes('multi') || lower.includes('few')) return 'multi_location';
  if (lower === 'expansive' || lower.includes('world') || lower.includes('large') || lower.includes('epic')) return 'expansive';
  return 'contained';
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
  const prot = src.protagonist && typeof src.protagonist === 'object' ? src.protagonist : {};
  const logLine = String(src.logLine ?? src.logline ?? '').trim() || fallback?.logLine || '';
  const hasExplicitScale = typeof src.scale === 'string' && src.scale.trim().length > 0;

  return {
    idea: {
      logLine,
      protagonist: {
        nameOrRole: String(prot.nameOrRole ?? prot.name ?? '').trim() || fallback?.protagonist?.nameOrRole || '',
        want: String(prot.want ?? '').trim() || fallback?.protagonist?.want || '',
        flaw: String(prot.flaw ?? '').trim() || fallback?.protagonist?.flaw || '',
      },
      opposition: String(src.opposition ?? '').trim() || fallback?.opposition || '',
      stakes: String(src.stakes ?? '').trim() || fallback?.stakes || '',
      dramaticQuestion:
        String(src.dramaticQuestion ?? src.dramatic_question ?? '').trim() || fallback?.dramaticQuestion || '',
      endingFeel: String(src.endingFeel ?? src.ending_feel ?? '').trim() || fallback?.endingFeel || '',
      scale: hasExplicitScale
        ? normalizeScale(src.scale)
        : (fallback?.scale ?? inferIdeaScale(fallbackText || logLine)),
    },
  };
}

export const skillIdeaSharpen: SkillDefinition<IdeaSharpenInput, IdeaSharpenOutput> = {
  id: 'skill-idea-sharpen',
  name: 'Sharpen Film Idea (Q&A)',
  description: 'Parses a raw film idea, asks targeted multiple-choice questions for missing dramatic pillars, and synthesizes structured Idea fields.',
  version: '1.0.0',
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
- Protagonist (who they are, what they want, what flaw holds them back)
- Opposition & Stakes (what pushes back, what they lose if they fail)
- Ending Feel (triumphant, bittersweet, tragic, ambiguous)
- Production Scale (contained single location, few locations, or expansive world-building)

Rules:
1. Never ask about details the user already stated in the pitch or already answered/skipped above.
2. CRITICAL: Your question AND every option MUST directly build on the creator's previous answers so far (never generic or disconnected from earlier choices).
3. Ask 1 concise, plain-English question (no film-school jargon).
4. Provide 3 to 4 concrete, vivid options tailored specifically to this idea and prior choices.
5. Put your strongest dramatic choice first and mark "recommended": true on that first option only.
6. If all essential dramatic pillars are already clear and no further question is needed, return {"done": true}.

Return JSON only with this exact structure:
{
  "done": false,
  "question": {
    "id": "q${priorAnswers.length + 1}",
    "topic": "stakes",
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
        logLine: input.existingIdea?.logLine || input.rawIdea,
        protagonist: input.existingIdea?.protagonist ?? { nameOrRole: '', want: '', flaw: '' },
        opposition: input.existingIdea?.opposition ?? '',
        stakes: input.existingIdea?.stakes ?? '',
        dramaticQuestion: input.existingIdea?.dramaticQuestion ?? '',
        endingFeel: input.existingIdea?.endingFeel ?? '',
        scale: input.existingIdea?.scale ?? 'contained',
      };
      const target = input.targetField ?? 'all';
      if (target !== 'all') {
        const fieldSpec: Record<Exclude<IdeaRefineField, 'all'>, string> = {
          logLine: '{"logLine":"1-2 crisp sentences"}',
          dramaticQuestion: '{"dramaticQuestion":"single Will X...? question"}',
          protagonist: '{"protagonist":{"nameOrRole":"who they are","want":"external goal","flaw":"internal blindspot"}}',
          opposition: '{"opposition":"who or what pushes back"}',
          stakes: '{"stakes":"what they lose if they fail"}',
        };
        const raw = await runModelJson<Record<string, any>>(
          `Refine ONLY the "${target}" field for this film Idea based on the creator's direction and existing Idea context.\n` +
            JSON.stringify({ rawPitch: input.rawIdea, genre: input.genre, existingIdea: baseIdea, direction: input.direction }) +
            `\nReturn JSON only: ${fieldSpec[target]}.`,
          context.modelEngine,
          { ...context, cwd: context.projectRoot, model: context.modelName },
        );
        const merged = {
          ...baseIdea,
          ...(target === 'protagonist' && raw?.protagonist
            ? {
                protagonist: {
                  nameOrRole: String(raw.protagonist.nameOrRole ?? baseIdea.protagonist.nameOrRole).trim(),
                  want: String(raw.protagonist.want ?? baseIdea.protagonist.want).trim(),
                  flaw: String(raw.protagonist.flaw ?? baseIdea.protagonist.flaw).trim(),
                },
              }
            : {}),
          ...(target !== 'protagonist' && typeof raw?.[target] === 'string' && raw[target].trim()
            ? { [target]: raw[target].trim() }
            : {}),
        };
        return IdeaSharpenOutputSchema.parse({ idea: merged });
      }

      const raw = await runModelJson<unknown>(
        `Refine this structured film Idea as a whole based on the creator's direction. Keep unchanged parts faithful.\n` +
          JSON.stringify({ rawPitch: input.rawIdea, genre: input.genre, existingIdea: baseIdea, direction: input.direction }) +
          '\nReturn JSON only: {"idea":{"logLine":"...","protagonist":{"nameOrRole":"...","want":"...","flaw":"..."},"opposition":"...","stakes":"...","dramaticQuestion":"...","endingFeel":"...","scale":"contained"}}.',
        context.modelEngine,
        { ...context, cwd: context.projectRoot, model: context.modelName },
      );
      return IdeaSharpenOutputSchema.parse(normalizeSynthesizeResponse(raw, baseIdea));
    }

    const answersBlock = (input.answers ?? [])
      .filter((a) => !a.skipped && a.answer.trim() && a.answer !== '(Skipped)')
      .map((a, i) => `${i + 1}. ${a.question}\n   Answer: ${a.answer}`)
      .join('\n');

    const prompt = `You are a seasoned filmmaker and story development executive.
Synthesize the creator's raw pitch and their Q&A answers into a sharp, structured Idea record.

RAW PITCH:
"${input.rawIdea}"
${input.genre ? `GENRE: ${input.genre}` : ''}
${input.existingIdea ? `Existing fields: ${JSON.stringify(input.existingIdea)}` : ''}

CREATOR ANSWERS:
${answersBlock || '(No extra answers provided; infer the strongest dramatic defaults faithful to the pitch.)'}

Rules:
1. Keep everything faithful to the raw pitch and the creator's answers. Do not invent unrelated subplots.
2. "logLine": 1 to 2 crisp sentences (protagonist + inciting incident + goal + stakes).
3. "dramaticQuestion": A single "Will X...?" tension question the audience waits to see answered.
4. "scale": REQUIRED — infer from the idea and answers, and set to exactly one of "contained" (1 location, 1-2 characters), "multi_location" (chases, journeys, road trips, several places, or a crew), or "expansive" (world-building, wars, many factions).
5. "endingFeel": Short label like "hopeful", "bittersweet", "tragic", "triumphant", or "ambiguous".

Return JSON only with this exact structure:
{
  "idea": {
    "logLine": "<1-2 sentences>",
    "protagonist": {
      "nameOrRole": "<who the protagonist is>",
      "want": "<tangible external goal>",
      "flaw": "<internal blindspot or habit holding them back>"
    },
    "opposition": "<who or what pushes back>",
    "stakes": "<what happens if they fail>",
    "dramaticQuestion": "<Will they...? question>",
    "endingFeel": "<emotional landing>",
    "scale": "contained | multi_location | expansive"
  }
}`;

    const raw = await runModelJson<unknown>(prompt, context.modelEngine, {
      ...context,
      cwd: context.projectRoot,
      model: context.modelName,
    });
    const fallbackText = [
      input.rawIdea,
      ...(input.answers ?? []).filter((a) => !a.skipped).map((a) => a.answer),
    ].join(' ');
    return IdeaSharpenOutputSchema.parse(normalizeSynthesizeResponse(raw, undefined, fallbackText));
  },
};
