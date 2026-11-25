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

export const screenplayActionElementSchema = z
  .object({
    id: z.string().min(1),
    kind: z.literal('action'),
    description: z.string().trim().min(1).max(4000),
    durationSec: z.number().finite().positive(),
    charactersPresent: z.array(z.string().trim().min(1)).optional(),
    visualNote: z.string().max(1000).optional(),
  })
  .strict();

export const screenplayDialogueElementSchema = z
  .object({
    id: z.string().min(1),
    kind: z.literal('dialogue'),
    characterId: z.string().trim().min(1).optional(),
    characterName: z.string().trim().min(1).max(120),
    line: z.string().trim().min(1).max(4000),
    parenthetical: z.string().trim().max(300).optional(),
    delivery: z.string().trim().max(300).optional(),
    overlapping: z.boolean().optional(),
    offScreen: z.boolean().optional(),
    voiceOver: z.boolean().optional(),
    pronunciationNotes: z.string().trim().max(500).optional(),
    durationSec: z.number().finite().positive(),
  })
  .strict();

export const screenplaySilenceElementSchema = z
  .object({
    id: z.string().min(1),
    kind: z.literal('silence'),
    durationSec: z.number().finite().positive(),
    beatNote: z.string().trim().min(1).max(1000),
  })
  .strict();

export const screenplayCueElementSchema = z
  .object({
    id: z.string().min(1),
    kind: z.literal('cue'),
    cueType: z.enum(['sound', 'music', 'title', 'vfx']),
    description: z.string().trim().min(1).max(1000),
    durationSec: z.number().finite().positive(),
  })
  .strict();

export const screenplayElementSchema = z.discriminatedUnion('kind', [
  screenplayActionElementSchema,
  screenplayDialogueElementSchema,
  screenplaySilenceElementSchema,
  screenplayCueElementSchema,
]);
export type ScreenplayElement = z.infer<typeof screenplayElementSchema>;

export const screenplaySceneSchema = z
  .object({
    id: z.string().min(1),
    sceneNumber: z.number().int().positive(),
    slugline: z.string().trim().min(1).max(240),
    intExt: z.enum(['INT.', 'EXT.', 'INT./EXT.', 'UNSPECIFIED']).default('INT.'),
    location: z.string().trim().max(160).default(''),
    timeOfDay: z.string().trim().max(64).default('DAY'),
    objective: z.string().trim().max(1000).default(''),
    emotionalStart: z.string().trim().max(200).optional(),
    emotionalEnd: z.string().trim().max(200).optional(),
    language: z.string().trim().min(2).max(32).default('en'),
    targetDurationSec: z.number().finite().positive(),
    elements: z.array(screenplayElementSchema).min(1),
  })
  .strict();
export type ScreenplayScene = z.infer<typeof screenplaySceneSchema>;

export const screenplayDocumentSchema = z
  .object({
    schemaVersion: z.literal(1).default(1),
    mode: projectModeSchema.default('narrative_film'),
    title: z.string().trim().max(200).optional(),
    genre: z.string().trim().max(100).optional(),
    language: z.string().trim().min(2).max(32).default('en'),
    scenes: z.array(screenplaySceneSchema).min(1),
    notes: z.string().max(4000).optional(),
  })
  .strict();
export type ScreenplayDocument = z.infer<typeof screenplayDocumentSchema>;

export interface ScreenplayTimingReport {
  valid: boolean;
  totalDurationSec: number;
  dialogueWordCount: number;
  silenceDurationSec: number;
  speakers: string[];
  issues: string[];
}

export function validateScreenplayTiming(
  doc: ScreenplayDocument,
  options: { maxWordsPerSecond?: number } = {},
): ScreenplayTimingReport {
  const maxWps = options.maxWordsPerSecond ?? 4.2;
  const issues: string[] = [];
  let totalDurationSec = 0;
  let dialogueWordCount = 0;
  let silenceDurationSec = 0;
  const speakers = new Set<string>();

  for (const scene of doc.scenes) {
    let sceneElementsDuration = 0;
    for (const el of scene.elements) {
      sceneElementsDuration += el.durationSec;
      if (el.kind === 'silence') {
        silenceDurationSec += el.durationSec;
      } else if (el.kind === 'dialogue') {
        speakers.add(el.characterName);
        const words = el.line.trim().split(/\s+/).filter(Boolean).length;
        dialogueWordCount += words;
        const wps = words / el.durationSec;
        if (words > 0 && wps > maxWps) {
          issues.push(
            `Scene ${scene.sceneNumber} (${el.characterName}): ${words} words in ${el.durationSec.toFixed(1)}s (${wps.toFixed(1)} wps) exceeds comfortable speech pace (${maxWps} wps).`,
          );
        }
      }
    }
    totalDurationSec += scene.targetDurationSec;
    const diff = Math.abs(sceneElementsDuration - scene.targetDurationSec);
    if (diff > Math.max(2, scene.targetDurationSec * 0.35)) {
      issues.push(
        `Scene ${scene.sceneNumber}: elements total ${sceneElementsDuration.toFixed(1)}s vs target ${scene.targetDurationSec.toFixed(1)}s.`,
      );
    }
  }

  return {
    valid: issues.length === 0,
    totalDurationSec: Number(totalDurationSec.toFixed(2)),
    dialogueWordCount,
    silenceDurationSec: Number(silenceDurationSec.toFixed(2)),
    speakers: [...speakers],
    issues,
  };
}

export function compileScreenplayToDialogueText(doc: ScreenplayDocument): string {
  const lines: string[] = [];
  for (const scene of doc.scenes) {
    for (const el of scene.elements) {
      if (el.kind !== 'dialogue') continue;
      const qualifier = el.voiceOver ? ' (V.O.)' : el.offScreen ? ' (O.S.)' : '';
      const paren = el.parenthetical ? ` (${el.parenthetical})` : '';
      lines.push(`${el.characterName}${qualifier}${paren}: ${el.line}`);
    }
  }
  return lines.join('\n');
}

export function compileScreenplayToActionText(doc: ScreenplayDocument): string {
  const blocks: string[] = [];
  for (const scene of doc.scenes) {
    const header = `${scene.slugline}${scene.objective ? ` — Objective: ${scene.objective}` : ''}`;
    const body = scene.elements
      .map((el) => {
        if (el.kind === 'action') return el.description;
        if (el.kind === 'silence') return `[SILENCE ${el.durationSec}s: ${el.beatNote}]`;
        if (el.kind === 'cue') return `[${el.cueType.toUpperCase()}: ${el.description}]`;
        return `${el.characterName}: "${el.line}"`;
      })
      .join('\n');
    blocks.push(`${header}\n${body}`);
  }
  return blocks.join('\n\n');
}

export function extractScreenplaySpeakers(doc: ScreenplayDocument): Array<{
  characterName: string;
  characterId?: string;
  lineCount: number;
  lines: Array<{ sceneNumber: number; sceneId: string; elementId: string; line: string; parenthetical?: string; delivery?: string; pronunciationNotes?: string; durationSec: number }>;
}> {
  const map = new Map<
    string,
    {
      characterName: string;
      characterId?: string;
      lineCount: number;
      lines: Array<{ sceneNumber: number; sceneId: string; elementId: string; line: string; parenthetical?: string; delivery?: string; pronunciationNotes?: string; durationSec: number }>;
    }
  >();

  for (const scene of doc.scenes) {
    for (const el of scene.elements) {
      if (el.kind !== 'dialogue') continue;
      const key = el.characterId || el.characterName.toLowerCase();
      let entry = map.get(key);
      if (!entry) {
        entry = {
          characterName: el.characterName,
          characterId: el.characterId,
          lineCount: 0,
          lines: [],
        };
        map.set(key, entry);
      }
      entry.lineCount += 1;
      entry.lines.push({
        sceneNumber: scene.sceneNumber,
        sceneId: scene.id,
        elementId: el.id,
        line: el.line,
        parenthetical: el.parenthetical,
        delivery: el.delivery,
        pronunciationNotes: el.pronunciationNotes,
        durationSec: el.durationSec,
      });
    }
  }
  return [...map.values()];
}

export interface CastDialogueSpeaker {
  characterName: string;
  lineCount: number;
  compiledText: string;
  totalDurationSec: number;
  deliveryHint?: string;
}

/**
 * Extracts per-character dialogue lines either from a typed ScreenplayDocument
 * or from plain `CHARACTER: dialogue` lines when authored manually.
 */
export function extractDialogueSpeakers(
  screenplay: ScreenplayDocument | undefined,
  dialogueText: string,
): CastDialogueSpeaker[] {
  if (screenplay && Array.isArray(screenplay.scenes) && screenplay.scenes.length > 0) {
    const structured = extractScreenplaySpeakers(screenplay);
    if (structured.length > 0) {
      return structured.map((sp) => ({
        characterName: sp.characterName,
        lineCount: sp.lineCount,
        compiledText: sp.lines.map((l) => l.line).join('\n'),
        totalDurationSec: Number(sp.lines.reduce((sum, l) => sum + l.durationSec, 0).toFixed(2)),
        deliveryHint: sp.lines
          .map((l) => l.delivery || l.parenthetical)
          .filter(Boolean)
          .slice(0, 2)
          .join('; ') || undefined,
      }));
    }
  }

  const byCharacter = new Map<string, CastDialogueSpeaker>();
  for (const rawLine of dialogueText.split(/\r?\n/)) {
    const match = rawLine.trim().match(/^([A-Za-z0-9 _.'-]{1,48}?)(?:\s*\(([^)]*)\))?\s*:\s*(.+)$/);
    if (!match) continue;
    const characterName = match[1].trim();
    const hint = match[2]?.trim();
    const spoken = match[3].trim();
    if (!characterName || !spoken || /^(scene|int\.|ext\.|action|note|http|https)$/i.test(characterName)) {
      continue;
    }
    const key = characterName.toLowerCase();
    const existing = byCharacter.get(key);
    const estDuration = Math.max(1, Number((spoken.split(/\s+/).length / 2.4).toFixed(2)));
    if (existing) {
      existing.lineCount += 1;
      existing.compiledText += `\n${spoken}`;
      existing.totalDurationSec = Number((existing.totalDurationSec + estDuration).toFixed(2));
      if (!existing.deliveryHint && hint) existing.deliveryHint = hint;
    } else {
      byCharacter.set(key, {
        characterName,
        lineCount: 1,
        compiledText: spoken,
        totalDurationSec: estDuration,
        ...(hint ? { deliveryHint: hint } : {}),
      });
    }
  }
  return [...byCharacter.values()];
}
