import { z } from 'zod';
import { SkillDefinition, SkillExecutionContext } from '../core/types.js';
import { runModelJson } from '../../runners/modelRunner.js';

export const BEAT_VISUAL_TYPES = [
  'talking_head',
  'motion_card',
  'kinetic_text',
  'broll_video',
  '3d_object',
  'dramatic_scene',
  'dialogue_scene',
  'establishing_shot',
  'silence_hold',
  'animation',
  'archival',
] as const;
export type BeatVisualType = (typeof BEAT_VISUAL_TYPES)[number];

export const BEAT_MOTION_MOVES = [
  'rise',
  'pop',
  'count-up',
  'checklist-tick',
  'typewriter',
  'slide-in',
  'blur-in',
  'punch-in',
  'reframe',
  'bar-fill',
  'none',
] as const;
export type BeatMotionMove = (typeof BEAT_MOTION_MOVES)[number];

export function normalizeVisualType(val: string): BeatVisualType | undefined {
  const v = (val || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (!v) return undefined;
  if ((BEAT_VISUAL_TYPES as readonly string[]).includes(v)) return v as BeatVisualType;
  if (v === 'talking' || v === 'presenter' || v === 'speaker' || v === 'talkinghead') return 'talking_head';
  if (v === 'motioncard' || v === 'card' || v === 'infographic') return 'motion_card';
  if (v === 'kinetictext' || v === 'kinetic' || v === 'title_card') return 'kinetic_text';
  if (v === '3d' || v === '3dobject' || v === 'three_d') return '3d_object';
  if (v === 'broll' || v === 'cutaway' || v === 'b_roll') return 'broll_video';
  if (v === 'dramatic' || v === 'drama' || v === 'live_action') return 'dramatic_scene';
  if (v === 'dialogue' || v === 'conversation') return 'dialogue_scene';
  if (v === 'establishing' || v === 'wide_establishing') return 'establishing_shot';
  if (v === 'silence' || v === 'stillness' || v === 'pause') return 'silence_hold';
  if (v === 'animated' || v === 'cel') return 'animation';
  if (v === 'archive' || v === 'documentary') return 'archival';
  return undefined;
}

export function normalizeMotionMove(val: string): BeatMotionMove | undefined {
  const v = (val || '').trim().toLowerCase().replace(/[\s_]+/g, '-');
  if (!v) return undefined;
  if ((BEAT_MOTION_MOVES as readonly string[]).includes(v)) return v as BeatMotionMove;
  if (v === 'none' || v === 'static' || v === 'still' || v === 'hold' || v === 'locked' || v === 'no-motion') {
    return 'none';
  }
  if (v === 'pop' || v === 'scale-pop') return 'pop';
  if (v === 'rise' || v === 'fade' || v === 'fade-up') return 'rise';
  if (v === 'count' || v === 'countup') return 'count-up';
  if (v === 'check' || v === 'tick' || v === 'checklist') return 'checklist-tick';
  if (v === 'type' || v === 'typewriter') return 'typewriter';
  if (v === 'slide' || v === 'slidein') return 'slide-in';
  if (v === 'blur' || v === 'blurin') return 'blur-in';
  if (v === 'punch' || v === 'punchin' || v === 'zoom') return 'punch-in';
  if (v === 'reframe') return 'reframe';
  if (v === 'bar' || v === 'progress' || v === 'barfill') return 'bar-fill';
  return undefined;
}

const visualTypeSchema = z.string().transform((val, ctx) => {
  const normalized = normalizeVisualType(val);
  if (!normalized) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `Unsupported visualType "${val}". Supported values: ${BEAT_VISUAL_TYPES.join(', ')}.`,
    });
    return z.NEVER;
  }
  return normalized;
});

const motionMoveSchema = z.string().transform((val, ctx) => {
  const normalized = normalizeMotionMove(val);
  if (!normalized) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `Unsupported motionMove "${val}". Supported values: ${BEAT_MOTION_MOVES.join(', ')}.`,
    });
    return z.NEVER;
  }
  return normalized;
});

export const ScriptBeatSchema = z.object({
  beatNumber: z.coerce.number().int().positive().default(1),
  sceneName: z.string().default('Scene'),
  startSec: z.coerce.number().finite().nonnegative().default(0),
  durationSec: z.coerce.number().finite().positive().default(3),
  spokenVoiceover: z.string(),
  onScreenText: z.string().optional(),
  visualType: visualTypeSchema,
  visualDescription: z.string().default(''),
  motionMove: motionMoveSchema,
  sfxCue: z.string().optional(),
});
export type ScriptBeat = z.infer<typeof ScriptBeatSchema>;

export const ScriptwriterInputSchema = z.object({
  selectedHook: z.string(),
  targetDurationSec: z.coerce.number().finite().positive().default(30),
  topicOrProduct: z.string(),
  keyPoints: z.array(z.string()).default([]),
  callToAction: z.string().trim().default(''),
  wordsPerMinute: z.coerce.number().finite().min(60).max(240).default(145),
});
export type ScriptwriterInput = z.infer<typeof ScriptwriterInputSchema>;

export function validateScriptTiming(data: {
  totalDurationSec: number;
  totalWordCount: number;
  beats: Array<{ startSec: number; durationSec: number; spokenVoiceover: string }>;
}, maxWordsPerSec = 5.5): string[] {
  const issues: string[] = [];
  if (!data.beats.length) {
    issues.push('Script must contain at least one beat.');
    return issues;
  }
  let prevStart = -1;
  let computedEnd = 0;
  let actualWordCount = 0;
  for (let i = 0; i < data.beats.length; i++) {
    const b = data.beats[i];
    if (!Number.isFinite(b.startSec) || b.startSec < 0) {
      issues.push(`Beat ${i + 1}: startSec must be >= 0.`);
    }
    if (!Number.isFinite(b.durationSec) || b.durationSec <= 0) {
      issues.push(`Beat ${i + 1}: durationSec must be > 0.`);
    }
    if (b.startSec < prevStart) {
      issues.push(`Beat ${i + 1}: startSec (${b.startSec}s) precedes previous beat (${prevStart}s).`);
    }
    prevStart = b.startSec;
    computedEnd = Math.max(computedEnd, b.startSec + b.durationSec);
    const words = b.spokenVoiceover.trim() ? b.spokenVoiceover.trim().split(/\s+/).length : 0;
    actualWordCount += words;
    if (words > 0 && b.durationSec > 0 && words / b.durationSec > maxWordsPerSec) {
      issues.push(
        `Beat ${i + 1}: ${words} spoken words in ${b.durationSec}s (${(words / b.durationSec).toFixed(1)} wps) exceeds speech feasibility (${maxWordsPerSec} wps).`,
      );
    }
  }
  const durationDelta = Math.abs(computedEnd - data.totalDurationSec);
  if (durationDelta > Math.max(3, data.totalDurationSec * 0.35)) {
    issues.push(
      `Beat schedule ends at ${computedEnd.toFixed(1)}s, which diverges from totalDurationSec (${data.totalDurationSec}s).`,
    );
  }
  if (actualWordCount > 0 && data.totalWordCount > 0) {
    const wordDelta = Math.abs(actualWordCount - data.totalWordCount);
    if (wordDelta > Math.max(12, actualWordCount * 0.5)) {
      issues.push(
        `Declared totalWordCount (${data.totalWordCount}) disagrees with beat spoken words (${actualWordCount}).`,
      );
    }
  }
  return issues;
}

export const ScriptwriterOutputSchema = z
  .object({
    totalDurationSec: z.coerce.number().finite().positive().default(30),
    totalWordCount: z.coerce.number().finite().nonnegative().default(0),
    beats: z.array(ScriptBeatSchema).min(1),
    fullSpokenScript: z.string().optional(),
    pacingReviewNotes: z.string().default(''),
  })
  .superRefine((data, ctx) => {
    for (const issue of validateScriptTiming(data)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: issue });
    }
  })
  .transform((data) => ({
    ...data,
    fullSpokenScript: data.fullSpokenScript ?? data.beats.map((b) => b.spokenVoiceover).filter(Boolean).join(' '),
  }));
export type ScriptwriterOutput = z.infer<typeof ScriptwriterOutputSchema>;

export const skillBeatScriptwriter: SkillDefinition<ScriptwriterInput, ScriptwriterOutput> = {
  id: 'skill-beat-scriptwriter',
  name: 'Timed Beat Sheet Scriptwriter',
  description: 'Composes timed narration and motion-graphics beat sheets with validated timing and speech rate.',
  version: '2.0.0',
  inputSchema: ScriptwriterInputSchema,
  outputSchema: ScriptwriterOutputSchema,

  async execute(input: ScriptwriterInput, context: SkillExecutionContext): Promise<ScriptwriterOutput> {
    const wps = (input.wordsPerMinute / 60).toFixed(2);
    const expectedWords = Math.round((input.targetDurationSec * input.wordsPerMinute) / 60);
    const prompt = `You are a timed narration and visual beat scriptwriter.
Write a timed, scene-by-scene beat sheet for this project:

OPENING / PREMISE: "${input.selectedHook}"
TARGET DURATION: ${input.targetDurationSec} seconds
SUBJECT: ${input.topicOrProduct}
KEY POINTS:
${input.keyPoints.map((p) => `- ${p}`).join('\n')}
${input.callToAction?.trim() ? `EXPLICITLY REQUESTED CALL TO ACTION: ${input.callToAction.trim()}` : 'CALL TO ACTION: None requested. Do not add a promotional or social-media call to action.'}
SPEAKING RATE: ~${input.wordsPerMinute} words per minute (~${wps} words per second; ~${expectedWords} words total when fully narrated, or fewer when silent holds are used)

PROJECT STYLE GUIDE:
${context.styleGuideMd || 'Clean pacing aligned with the story.'}

RULES:
1. Keep spoken words per beat feasible for the beat duration at ~${wps} words/sec (empty spokenVoiceover is allowed for silent beats).
2. Allowed motion moves: ${BEAT_MOTION_MOVES.join(', ')} (use "none" for locked/static beats).
3. Allowed visual types: ${BEAT_VISUAL_TYPES.join(', ')}.
4. Preserve the story's intended ending and emotional resolution. For a birthday tribute, retain a sincere birthday wish when that is the requested ending. The story's ending takes priority over visual style conventions.
5. Do not invent an invitation to follow, subscribe, buy, or engage. Include a call to action only when explicitly supplied in the story or the requested call-to-action field.

Return JSON in this format:
{
  "totalDurationSec": ${input.targetDurationSec},
  "totalWordCount": ${expectedWords},
  "beats": [
    {
      "beatNumber": 1,
      "sceneName": "Opening",
      "startSec": 0,
      "durationSec": 3,
      "spokenVoiceover": "<opening words grounded in the supplied story, or empty string for silence>",
      "onScreenText": "<optional short text, or empty string>",
      "visualType": "dramatic_scene",
      "visualDescription": "Visual action for this beat.",
      "motionMove": "none",
      "sfxCue": "room_tone"
    }
  ],
  "fullSpokenScript": "...",
  "pacingReviewNotes": "Pacing calibrated at ${wps} words per second."
}`;

    return runModelJson<ScriptwriterOutput>(prompt, context.modelEngine, {
      ...context,
      cwd: context.projectRoot,
      model: context.modelName,
    });
  },
};
