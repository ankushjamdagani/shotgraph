import { nanoid } from 'nanoid';
import { z } from 'zod';
import { dialogueVoiceSchema } from './voiceContracts.js';

export const PROJECT_MODES = [
  'narrative_film',
  'documentary',
  'animation',
  'music_video',
  'commercial',
  'motion_graphics',
  'personal_tribute',
  'experimental',
] as const;
export const projectModeSchema = z.enum(PROJECT_MODES);
export type ProjectMode = z.infer<typeof projectModeSchema>;

export const PROJECT_MODE_LABELS: Record<ProjectMode, string> = {
  narrative_film: 'Narrative film',
  documentary: 'Documentary',
  animation: 'Animation',
  music_video: 'Music video',
  commercial: 'Commercial / explainer',
  motion_graphics: 'Motion graphics',
  personal_tribute: 'Personal tribute',
  experimental: 'Experimental / slow cinema',
};

export const projectIntentSchema = z
  .object({
    mode: projectModeSchema.default('narrative_film'),
    genre: z.string().trim().max(100).optional(),
    subgenre: z.string().trim().max(100).optional(),
    tone: z.string().trim().max(200).optional(),
    pov: z.string().trim().max(120).optional(),
    realismLevel: z
      .enum(['documentary', 'naturalistic', 'heightened', 'stylized', 'abstract'])
      .optional(),
    audienceRating: z.string().trim().max(64).optional(),
    language: z.string().trim().min(2).max(32).default('en'),
    constraints: z.array(z.string().trim().min(1).max(300)).default([]),
  })
  .strict();
export type ProjectIntent = z.infer<typeof projectIntentSchema>;

export const SCENE_SETTINGS = ['INT', 'EXT', 'INT/EXT'] as const;
export const sceneSettingSchema = z.enum(SCENE_SETTINGS);
export type SceneSetting = z.infer<typeof sceneSettingSchema>;

export const DIALOGUE_CHANNELS = ['on_screen', 'off_screen', 'voice_over'] as const;
export type DialogueChannel = (typeof DIALOGUE_CHANNELS)[number];

export const scriptActionBeatSchema = z
  .object({
    id: z.string().min(1),
    kind: z.literal('action'),
    description: z.string().trim().min(1).max(4000),
  })
  .strict();

export const scriptDialogueBeatSchema = z
  .object({
    id: z.string().min(1),
    kind: z.literal('dialogue'),
    speakerId: z.string().min(1),
    /** Server-derived display name from the referenced character asset. */
    speaker: z.string().trim().min(1).max(120),
    line: z.string().trim().min(1).max(4000),
    delivery: z.string().trim().max(300).optional(),
    channel: z.enum(DIALOGUE_CHANNELS).optional().default('on_screen'),
    voice: dialogueVoiceSchema.optional(),
  })
  .strict();
export type ScriptDialogueBeat = z.infer<typeof scriptDialogueBeatSchema>;

export const scriptSilenceBeatSchema = z
  .object({
    id: z.string().min(1),
    kind: z.literal('silence'),
    beatNote: z.string().trim().min(1).max(1000),
  })
  .strict();

export const scriptCueBeatSchema = z
  .object({
    id: z.string().min(1),
    kind: z.literal('cue'),
    cueType: z.enum(['sound', 'music', 'title', 'vfx']),
    description: z.string().trim().min(1).max(1000),
  })
  .strict();

export const scriptBeatSchema = z.discriminatedUnion('kind', [
  scriptActionBeatSchema,
  scriptDialogueBeatSchema,
  scriptSilenceBeatSchema,
  scriptCueBeatSchema,
]);
export type ScriptBeat = z.infer<typeof scriptBeatSchema>;

export const screenplaySceneSchema = z
  .object({
    id: z.string().min(1),
    setting: sceneSettingSchema,
    locationId: z.string().min(1),
    timeOfDay: z.string().trim().max(40).default(''),
    /** Server-derived slugline: `${setting}. ${LOCATION}${timeOfDay ? ' - ' + TIME : ''}`. */
    slugline: z.string().trim().min(1).max(240),
    objective: z.string().trim().max(1000).default(''),
    elements: z.array(scriptBeatSchema).min(1),
  })
  .strict();
export type ScreenplayScene = z.infer<typeof screenplaySceneSchema>;

/** A Script's scenes. Empty is allowed: every scene can be removed. Scene and element ids are unique. */
export const screenplayScenesSchema = z
  .array(screenplaySceneSchema)
  .superRefine((scenes, ctx) => {
    const seen = new Set<string>();
    const sceneIds = new Set<string>();
    for (const scene of scenes) {
      if (sceneIds.has(scene.id)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Duplicate screenplay scene id "${scene.id}".` });
      }
      sceneIds.add(scene.id);
      for (const el of scene.elements) {
        if (seen.has(el.id)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `Duplicate screenplay element id "${el.id}".`,
          });
        }
        seen.add(el.id);
      }
    }
  });

export function ensureUniqueScreenplayElementIds<
  T extends { elements: ReadonlyArray<{ id: string }> },
>(scenes: readonly T[]): T[] {
  const seen = new Set<string>();
  return scenes.map((scene) => ({
    ...scene,
    elements: scene.elements.map((el) => {
      let id = el.id;
      if (!id || seen.has(id)) {
        do {
          id = `b_${nanoid(6)}`;
        } while (seen.has(id));
      }
      seen.add(id);
      return id === el.id ? el : { ...el, id };
    }),
  }));
}

/**
 * LLM-facing schemas use free-text `speaker` and `slugline`; `bindScreenplayAssets`
 * resolves or creates the referenced character/environment assets before saving.
 */
export const llmScriptDialogueBeatSchema = z
  .object({
    id: z.string().min(1),
    kind: z.literal('dialogue'),
    speaker: z.string().trim().min(1).max(120),
    line: z.string().trim().min(1).max(4000),
    delivery: z.string().trim().max(300).optional(),
    channel: z.enum(DIALOGUE_CHANNELS).optional().default('on_screen'),
  })
  .strict();

export const llmScriptBeatSchema = z.discriminatedUnion('kind', [
  scriptActionBeatSchema,
  llmScriptDialogueBeatSchema,
  scriptSilenceBeatSchema,
  scriptCueBeatSchema,
]);
export type LlmScriptBeat = z.infer<typeof llmScriptBeatSchema>;

export const llmScreenplaySceneSchema = z
  .object({
    id: z.string().min(1),
    slugline: z.string().trim().min(1).max(240),
    objective: z.string().trim().max(1000).default(''),
    elements: z.array(llmScriptBeatSchema).min(1),
  })
  .strict();
export type LlmScreenplayScene = z.infer<typeof llmScreenplaySceneSchema>;

export const llmScreenplayScenesSchema = z.array(llmScreenplaySceneSchema).min(1);

export interface ScreenplayTimingReport {
  valid: boolean;
  dialogueWordCount: number;
  silenceCount: number;
  speakers: string[];
  issues: string[];
}

export function validateScreenplayTiming(
  scenes: ReadonlyArray<{ elements?: ReadonlyArray<{ kind: string; speaker?: string; line?: string }> }>,
  options: { targetDurationSec?: number; maxWordsPerSecond?: number } = {},
): ScreenplayTimingReport {
  const maxWps = options.maxWordsPerSecond ?? 4.2;
  const issues: string[] = [];
  let dialogueWordCount = 0;
  let silenceCount = 0;
  const speakers = new Set<string>();

  for (const scene of scenes) {
    for (const beat of scene.elements ?? []) {
      if (beat.kind === 'silence') {
        silenceCount += 1;
      } else if (beat.kind === 'dialogue') {
        if (beat.speaker) speakers.add(beat.speaker);
        dialogueWordCount += (beat.line ?? '').trim().split(/\s+/).filter(Boolean).length;
      }
    }
  }

  if (options.targetDurationSec && options.targetDurationSec > 0 && dialogueWordCount > 0) {
    const wps = dialogueWordCount / options.targetDurationSec;
    if (wps > maxWps) {
      issues.push(
        `Total dialogue (${dialogueWordCount} words for ${options.targetDurationSec}s, ${wps.toFixed(1)} wps) exceeds comfortable speech pace (${maxWps} wps).`,
      );
    }
  }

  return {
    valid: issues.length === 0,
    dialogueWordCount,
    silenceCount,
    speakers: [...speakers],
    issues,
  };
}

/**
 * Compiles the full script into a natural spoken read-through for a writer/narrator
 * reading the story aloud to an audience.
 */
export function compileScriptNarration(scenes: ScreenplayScene[] | undefined): string {
  if (!Array.isArray(scenes) || scenes.length === 0) return '';
  const blocks: string[] = [];
  scenes.forEach((scene, index) => {
    const parts: string[] = [];
    if (scene.slugline?.trim()) {
      parts.push(`Scene ${index + 1}. ${scene.slugline.trim()}.`);
    }
    for (const beat of scene.elements ?? []) {
      if (beat.kind === 'action' && beat.description.trim()) {
        parts.push(beat.description.trim());
      } else if (beat.kind === 'dialogue' && beat.line.trim()) {
        const delivery = beat.delivery?.trim() ? ` (${beat.delivery.trim()})` : '';
        parts.push(`${beat.speaker.trim()}${delivery}: "${beat.line.trim()}"`);
      } else if (beat.kind === 'silence' && beat.beatNote.trim()) {
        parts.push(`Pause. ${beat.beatNote.trim()}`);
      } else if (beat.kind === 'cue' && beat.description.trim()) {
        parts.push(`${beat.cueType}: ${beat.description.trim()}`);
      }
    }
    if (parts.length > 0) blocks.push(parts.join('\n'));
  });
  return blocks.join('\n\n');
}

export function compileScriptDialogue(scenes: ScreenplayScene[] | undefined): string {
  if (!Array.isArray(scenes) || scenes.length === 0) return '';
  const lines: string[] = [];
  for (const scene of scenes) {
    for (const beat of scene.elements ?? []) {
      if (beat.kind !== 'dialogue') continue;
      const qualifier =
        beat.channel === 'voice_over' ? ' (V.O.)' : beat.channel === 'off_screen' ? ' (O.S.)' : '';
      const delivery = beat.delivery?.trim() ? ` (${beat.delivery.trim()})` : '';
      lines.push(`${beat.speaker}${qualifier}${delivery}: ${beat.line}`);
    }
  }
  return lines.join('\n');
}

export function compileScriptAction(scenes: ScreenplayScene[] | undefined): string {
  if (!Array.isArray(scenes) || scenes.length === 0) return '';
  const blocks: string[] = [];
  for (const scene of scenes) {
    const header = `${scene.slugline}${scene.objective ? ` — ${scene.objective}` : ''}`;
    const body = (scene.elements ?? [])
      .map((beat) => {
        if (beat.kind === 'action') return beat.description;
        if (beat.kind === 'silence') return `[SILENCE: ${beat.beatNote}]`;
        if (beat.kind === 'cue') return `[${beat.cueType.toUpperCase()}: ${beat.description}]`;
        return `${beat.speaker}: "${beat.line}"`;
      })
      .join('\n');
    blocks.push(`${header}\n${body}`);
  }
  return blocks.join('\n\n');
}

export function extractScreenplaySpeakers(scenes: ScreenplayScene[] | undefined): string[] {
  if (!Array.isArray(scenes)) return [];
  const speakers = new Set<string>();
  for (const scene of scenes) {
    for (const beat of scene.elements ?? []) {
      if (beat.kind === 'dialogue' && beat.speaker.trim()) {
        speakers.add(beat.speaker.trim());
      }
    }
  }
  return [...speakers];
}
