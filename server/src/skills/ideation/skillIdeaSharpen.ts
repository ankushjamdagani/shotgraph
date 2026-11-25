import { z } from 'zod';
import { SkillDefinition, SkillExecutionContext } from '../core/types.js';
import { runModelJson } from '../../runners/modelRunner.js';
import { ideaFieldsSchema, ideaScaleSchema, type IdeaScale } from '../../domain/idea.js';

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
});

export const IdeaSharpenInputSchema = z.object({
  mode: z.enum(['questions', 'synthesize']),
  rawIdea: z.string().trim().min(1),
  targetDurationSec: z.number().positive().optional(),
  existingIdea: ideaFieldsSchema.optional(),
  answers: z.array(IdeaAnswerSchema).optional(),
});
export type IdeaSharpenInput = z.infer<typeof IdeaSharpenInputSchema>;

export const IdeaSharpenOutputSchema = z.object({
  questions: z.array(IdeaQuestionSchema).optional(),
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

function normalizeQuestionsResponse(raw: unknown): unknown {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as any).questions)
      ? (raw as any).questions
      : null;
  if (!list) return raw;

  return {
    questions: list
      .filter((q: any) => q && typeof q.question === 'string' && q.question.trim())
      .slice(0, 5)
      .map((q: any, idx: number) => {
        const rawOptions = Array.isArray(q.options) ? q.options : [];
        const options = rawOptions
          .map((opt: any) => {
            if (typeof opt === 'string') {
              return { label: opt.trim(), description: '' };
            }
            if (!opt || typeof opt !== 'object') return null;
            const label = typeof opt.label === 'string' ? opt.label.trim() : typeof opt.text === 'string' ? opt.text.trim() : '';
            if (!label) return null;
            return {
              label,
              description: typeof opt.description === 'string' ? opt.description.trim() : '',
              ...(opt.recommended === true ? { recommended: true } : {}),
            };
          })
          .filter(Boolean)
          .slice(0, 5);

        return {
          id: typeof q.id === 'string' && q.id.trim() ? q.id.trim() : `q${idx + 1}`,
          topic: normalizeTopic(q.topic),
          question: q.question.trim(),
          options,
        };
      }),
  };
}

function normalizeSynthesizeResponse(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return raw;
  const obj = raw as Record<string, any>;
  const src = obj.idea && typeof obj.idea === 'object' ? obj.idea : obj;
  const prot = src.protagonist && typeof src.protagonist === 'object' ? src.protagonist : {};

  return {
    idea: {
      logLine: String(src.logLine ?? src.logline ?? '').trim(),
      protagonist: {
        nameOrRole: String(prot.nameOrRole ?? prot.name ?? '').trim(),
        want: String(prot.want ?? '').trim(),
        flaw: String(prot.flaw ?? '').trim(),
      },
      opposition: String(src.opposition ?? '').trim(),
      stakes: String(src.stakes ?? '').trim(),
      dramaticQuestion: String(src.dramaticQuestion ?? src.dramatic_question ?? '').trim(),
      endingFeel: String(src.endingFeel ?? src.ending_feel ?? '').trim(),
      scale: normalizeScale(src.scale),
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
    if (input.mode === 'questions') {
      const prompt = `You are a seasoned filmmaker and story development executive.
A creator pitched this raw film idea:
"${input.rawIdea}"
${input.existingIdea ? `Existing details (do not re-ask unless clearly incomplete): ${JSON.stringify(input.existingIdea)}` : ''}

Analyze what is already clear and identify the 3 to 4 highest-leverage missing or vague dramatic elements among:
- Protagonist (who they are, what they want, what flaw holds them back)
- Opposition & Stakes (what pushes back, what they lose if they fail)
- Ending Feel (triumphant, bittersweet, tragic, ambiguous)
- Production Scale (contained single location, few locations, or expansive world-building)

Rules:
1. Never ask about details the user already stated clearly.
2. Ask at most 4 concise, plain-English questions (no film-school jargon).
3. For each question, provide 3 to 4 concrete, vivid options tailored specifically to this idea (never generic filler).
4. Put your strongest dramatic choice first and mark "recommended": true on that first option only.

Return JSON only with this exact structure:
{
  "questions": [
    {
      "id": "q1",
      "topic": "stakes",
      "question": "What does the protagonist lose if they fail?",
      "options": [
        { "label": "<strongest tailored choice>", "description": "<1-line dramatic reason>", "recommended": true },
        { "label": "<alternative choice>", "description": "<1-line dramatic reason>" },
        { "label": "<alternative choice>", "description": "<1-line dramatic reason>" }
      ]
    }
  ]
}`;

      const raw = await runModelJson<unknown>(prompt, context.modelEngine, {
        ...context,
        cwd: context.projectRoot,
        model: context.modelName,
      });
      return IdeaSharpenOutputSchema.parse(normalizeQuestionsResponse(raw));
    }

    const answersBlock = (input.answers ?? [])
      .map((a, i) => `${i + 1}. ${a.question}\n   Answer: ${a.answer}`)
      .join('\n');

    const prompt = `You are a seasoned filmmaker and story development executive.
Synthesize the creator's raw pitch and their Q&A answers into a sharp, structured Idea record.

RAW PITCH:
"${input.rawIdea}"
${input.existingIdea ? `Existing fields: ${JSON.stringify(input.existingIdea)}` : ''}

CREATOR ANSWERS:
${answersBlock || '(No extra answers provided; infer the strongest dramatic defaults faithful to the pitch.)'}

Rules:
1. Keep everything faithful to the raw pitch and the creator's answers. Do not invent unrelated subplots.
2. "logLine": 1 to 2 crisp sentences (protagonist + inciting incident + goal + stakes).
3. "dramaticQuestion": A single "Will X...?" tension question the audience waits to see answered.
4. "scale": Must be exactly one of "contained", "multi_location", or "expansive".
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
    "scale": "contained"
  }
}`;

    const raw = await runModelJson<unknown>(prompt, context.modelEngine, {
      ...context,
      cwd: context.projectRoot,
      model: context.modelName,
    });
    return IdeaSharpenOutputSchema.parse(normalizeSynthesizeResponse(raw));
  },
};
