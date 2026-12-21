import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { defaultLanguageEngine, runModelJson } from '../runners/modelRunner.js';
import { resolveOllamaModel } from '../runners/ollamaRunner.js';
import type { FilmProject } from '../services/projectService.js';
import { generationBudget, generationFailure } from '../services/generationPolicy.js';
import { recordError, currentTraceId } from '../observability/trace.js';

const WRITING_PARTNER_MAX_CONTEXT = 12000;
const WRITING_PARTNER_MAX_PREVIEW = 4000;
const WRITING_PARTNER_MAX_TITLE = 120;
const WRITING_PARTNER_MAX_SPEAKER = 120;

const ALLOWED_TARGET_FIELDS_BY_STAGE = {
  idea: ['pitch', 'logLine', 'dramaticQuestion', 'payoff', 'notes'],
  story: ['angle', 'synopsis', 'payoff', 'beat'],
  script: ['action', 'dialogue'],
} as const;

const writingPartnerRequestSchema = z.object({
  stage: z.enum(['idea', 'story', 'script']),
  nodeId: z.string().min(1).optional(),
  prompt: z.string().trim().min(1).max(4000),
  contextSummary: z.string().max(WRITING_PARTNER_MAX_CONTEXT).optional(),
  modelEngine: z.enum(['antigravity-cli', 'codex-cli', 'claude-cli', 'ollama']).optional(),
  modelName: z.string().trim().max(200).optional(),
});

export interface WritingPartnerSuggestion {
  title: string;
  targetField:
    | 'pitch'
    | 'logLine'
    | 'dramaticQuestion'
    | 'payoff'
    | 'notes'
    | 'synopsis'
    | 'angle'
    | 'beat'
    | 'action'
    | 'dialogue';
  previewText: string;
  speaker?: string;
}

export interface WritingPartnerResponse {
  reply: string;
  suggestion?: WritingPartnerSuggestion;
}

function normalizeSuggestion(
  rawSuggestion: unknown,
  stage: 'idea' | 'story' | 'script',
): WritingPartnerSuggestion | undefined {
  if (!rawSuggestion || typeof rawSuggestion !== 'object' || Array.isArray(rawSuggestion)) {
    return undefined;
  }
  const candidate = rawSuggestion as Record<string, unknown>;
  const allowedFields: readonly string[] = ALLOWED_TARGET_FIELDS_BY_STAGE[stage];
  if (typeof candidate.targetField !== 'string' || !allowedFields.includes(candidate.targetField)) {
    return undefined;
  }
  if (typeof candidate.previewText !== 'string') {
    return undefined;
  }
  const previewText = candidate.previewText.trim().slice(0, WRITING_PARTNER_MAX_PREVIEW);
  if (!previewText) {
    return undefined;
  }

  const title =
    typeof candidate.title === 'string' && candidate.title.trim()
      ? candidate.title.trim().slice(0, WRITING_PARTNER_MAX_TITLE)
      : 'Suggested draft';

  const targetField = candidate.targetField as WritingPartnerSuggestion['targetField'];
  const speaker =
    targetField === 'dialogue' && typeof candidate.speaker === 'string' && candidate.speaker.trim()
      ? candidate.speaker.trim().slice(0, WRITING_PARTNER_MAX_SPEAKER)
      : undefined;

  return {
    title,
    targetField,
    previewText,
    ...(speaker ? { speaker } : {}),
  };
}

function buildWritingPartnerPrompt(params: {
  project: FilmProject;
  stage: 'idea' | 'story' | 'script';
  nodeId?: string;
  userPrompt: string;
  contextSummary?: string;
}): string {
  const { project, stage, nodeId, userPrompt, contextSummary } = params;
  const node = nodeId ? project.nodes[nodeId] : undefined;
  const nodeSnapshot = node
    ? JSON.stringify({
        id: node.id,
        title: node.title,
        stage: node.stage,
        artifacts: node.artifacts,
      }).slice(0, 5000)
    : '';

  const allowedFields = ALLOWED_TARGET_FIELDS_BY_STAGE[stage].join(', ');
  const characterNames =
    stage === 'script'
      ? Object.values(project.assets ?? {})
          .filter((asset) => asset.category === 'character')
          .map((asset) => asset.name.trim())
          .filter(Boolean)
      : [];

  return [
    'You are the Shotgraph Writing Partner, a concise, insightful story and screenplay collaborator for filmmakers.',
    `Project title: ${project.name}`,
    `Current writing stage: ${stage}`,
    characterNames.length > 0 ? `Existing project characters: ${characterNames.join(', ')}` : '',
    contextSummary ? `Current document context:\n${contextSummary}` : '',
    nodeSnapshot ? `Node snapshot:\n${nodeSnapshot}` : '',
    `Filmmaker request:\n${userPrompt}`,
    '',
    'Respond with ONLY valid JSON matching this schema:',
    '{',
    '  "reply": "1-3 concise sentences of direct creative feedback or answer",',
    '  "suggestion": {',
    '    "title": "Short label for the proposed text (e.g. \'Sharper logline\', \'Opening beat\', \'Scene action\')",',
    `    "targetField": "one of: ${allowedFields}",`,
    '    "previewText": "Ready-to-insert prose, beat summary, or screenplay line (max 4000 chars)",',
    ...(stage === 'script'
      ? [
          '    "speaker": "Required when targetField is dialogue: exact name of an existing character from the scene or project"',
        ]
      : []),
    '  }',
    '}',
    ...(stage === 'script'
      ? [
          'Only include "speaker" when targetField is "dialogue", using an existing character name from the scene or project; put only the spoken line in "previewText".',
        ]
      : []),
    'Omit "suggestion" only if the user is purely asking a factual question with no text to insert.',
  ]
    .filter(Boolean)
    .join('\n');
}

export function registerWritingPartnerRoutes(
  server: FastifyInstance,
  resolveProjectRoot: (id: string) => Promise<{ project?: FilmProject }>,
) {
  server.post('/api/projects/:id/ai/writing-partner', async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = writingPartnerRequestSchema.parse(req.body);
    const { project } = await resolveProjectRoot(id);
    if (!project) {
      return reply.code(404).send({ success: false, error: 'Project not found.' });
    }

    const startedAt = Date.now();
    const requestId = currentTraceId() ?? 'wp';
    const engine = body.modelEngine ?? (await defaultLanguageEngine());
    const modelName = engine === 'ollama' ? await resolveOllamaModel(body.modelName) : body.modelName;

    try {
      const prompt = buildWritingPartnerPrompt({
        project,
        stage: body.stage,
        nodeId: body.nodeId,
        userPrompt: body.prompt,
        contextSummary: body.contextSummary,
      });

      const raw = await runModelJson<WritingPartnerResponse>(prompt, engine, {
        model: modelName,
        timeoutMs: generationBudget('story', engine),
      });

      const replyText =
        raw && typeof raw === 'object' && typeof raw.reply === 'string' && raw.reply.trim()
          ? raw.reply.trim()
          : 'Here is a direction to consider.';

      const suggestion = normalizeSuggestion(
        raw && typeof raw === 'object' ? raw.suggestion : undefined,
        body.stage,
      );

      return {
        success: true,
        reply: replyText,
        ...(suggestion ? { suggestion } : {}),
        provider: engine,
      };
    } catch (error: any) {
      recordError(error);
      const diagnostics = {
        ...generationFailure(error, engine, Date.now() - startedAt),
        requestId,
      };
      return reply.code(502).send({
        success: false,
        error: diagnostics.message,
        diagnostics,
      });
    }
  });
}
