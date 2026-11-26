import { z } from 'zod';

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

export const DIALOGUE_CHANNELS = ['on_screen', 'off_screen', 'voice_over'] as const;
export type DialogueChannel = (typeof DIALOGUE_CHANNELS)[number];

export const scriptActionBeatSchema = z
  .object({
    id: z.string().min(1),
    kind: z.literal('action'),
    description: z.string().trim().min(1).max(4000),
    durationSec: z.coerce.number().finite().positive(),
  })
  .strict();

export const scriptDialogueBeatSchema = z
  .object({
    id: z.string().min(1),
    kind: z.literal('dialogue'),
    speaker: z.string().trim().min(1).max(120),
    line: z.string().trim().min(1).max(4000),
    delivery: z.string().trim().max(300).optional(),
    channel: z.enum(DIALOGUE_CHANNELS).optional().default('on_screen'),
    durationSec: z.coerce.number().finite().positive(),
  })
  .strict();

export const scriptSilenceBeatSchema = z
  .object({
    id: z.string().min(1),
    kind: z.literal('silence'),
    beatNote: z.string().trim().min(1).max(1000),
    durationSec: z.coerce.number().finite().positive(),
  })
  .strict();

export const scriptCueBeatSchema = z
  .object({
    id: z.string().min(1),
    kind: z.literal('cue'),
    cueType: z.enum(['sound', 'music', 'title', 'vfx']),
    description: z.string().trim().min(1).max(1000),
    durationSec: z.coerce.number().finite().positive(),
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
    slugline: z.string().trim().min(1).max(240),
    objective: z.string().trim().max(1000).default(''),
    emotionalShift: z.string().trim().max(240).optional(),
    beats: z.array(scriptBeatSchema).min(1),
  })
  .strict();
export type ScreenplayScene = z.infer<typeof screenplaySceneSchema>;

export const screenplayScenesSchema = z.array(screenplaySceneSchema).min(1);

export interface ScreenplayTimingReport {
  valid: boolean;
  totalDurationSec: number;
  dialogueWordCount: number;
  silenceDurationSec: number;
  speakers: string[];
  issues: string[];
}

export function validateScreenplayTiming(
  scenes: ScreenplayScene[],
  options: { maxWordsPerSecond?: number } = {},
): ScreenplayTimingReport {
  const maxWps = options.maxWordsPerSecond ?? 4.2;
  const issues: string[] = [];
  let totalDurationSec = 0;
  let dialogueWordCount = 0;
  let silenceDurationSec = 0;
  const speakers = new Set<string>();

  scenes.forEach((scene, sceneIndex) => {
    for (const beat of scene.beats) {
      totalDurationSec += beat.durationSec;
      if (beat.kind === 'silence') {
        silenceDurationSec += beat.durationSec;
      } else if (beat.kind === 'dialogue') {
        speakers.add(beat.speaker);
        const words = beat.line.trim().split(/\s+/).filter(Boolean).length;
        dialogueWordCount += words;
        const wps = words / beat.durationSec;
        if (words > 0 && wps > maxWps) {
          issues.push(
            `Scene ${sceneIndex + 1} (${beat.speaker}): ${words} words in ${beat.durationSec.toFixed(1)}s (${wps.toFixed(1)} wps) exceeds comfortable speech pace (${maxWps} wps).`,
          );
        }
      }
    }
  });

  return {
    valid: issues.length === 0,
    totalDurationSec: Number(totalDurationSec.toFixed(2)),
    dialogueWordCount,
    silenceDurationSec: Number(silenceDurationSec.toFixed(2)),
    speakers: [...speakers],
    issues,
  };
}

export function compileScriptDuration(scenes: ScreenplayScene[] | undefined): number {
  if (!Array.isArray(scenes) || scenes.length === 0) return 0;
  let total = 0;
  for (const scene of scenes) {
    for (const beat of scene.beats ?? []) {
      if (Number.isFinite(beat.durationSec) && beat.durationSec > 0) total += beat.durationSec;
    }
  }
  return Number(total.toFixed(1));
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
    for (const beat of scene.beats ?? []) {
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
    for (const beat of scene.beats ?? []) {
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
    const body = (scene.beats ?? [])
      .map((beat) => {
        if (beat.kind === 'action') return beat.description;
        if (beat.kind === 'silence') return `[SILENCE ${beat.durationSec}s: ${beat.beatNote}]`;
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
    for (const beat of scene.beats ?? []) {
      if (beat.kind === 'dialogue' && beat.speaker.trim()) {
        speakers.add(beat.speaker.trim());
      }
    }
  }
  return [...speakers];
}
