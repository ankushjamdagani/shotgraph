import { z } from 'zod';
import { ASPECT_RATIOS, type AspectRatio } from './aspectRatio.js';
import { rationalFrameRate } from './timebase.js';
import { summarizeContinuityForPrompt, type ShotContinuitySnapshot } from './continuity.js';
import type { ProjectIntent } from './screenplay.js';
import type { PromptSection, PromptSource } from './promptProvenance.js';

export const SHOT_TYPES = [
  'extreme_close_up',
  'close_up',
  'medium_close_up',
  'medium_shot',
  'medium_wide',
  'wide_establishing',
  'extreme_wide',
  'two_shot',
  'over_the_shoulder',
  'pov',
  'macro_detail',
  'ui_isometric',
] as const;
export const shotTypeSchema = z.enum(SHOT_TYPES);
export type ShotType = z.infer<typeof shotTypeSchema>;

export const HAZE_LEVELS = ['none', 'subtle', 'volumetric', 'heavy'] as const;
export const hazeLevelSchema = z.enum(HAZE_LEVELS);
export type HazeLevel = z.infer<typeof hazeLevelSchema>;

export type ProvenanceSource =
  | 'explicit_request'
  | 'shot'
  | 'scene'
  | 'script'
  | 'direction_node'
  | 'project_style'
  | 'project_intent'
  | 'default';

export interface ResolvedField<T> {
  value: T;
  source: ProvenanceSource;
}

export interface CreativePlanAsset {
  id: string;
  name: string;
  coreDescription: string;
  variantLabel?: string;
  variantDescription?: string;
  mediaUrl?: string;
}

export interface CreativePlanInput {
  shotConcept: string;
  targetPlatform?:
    | 'midjourney'
    | 'flux'
    | 'kling'
    | 'runway'
    | 'luma'
    | 'minimax'
    | 'comfyui'
    | 'elevenlabs'
    | 'generic';
  aspectRatio?: AspectRatio;
  durationSec?: number;
  fps?: number;
  shotType?: ShotType;
  lensFocalLength?: string;
  sensorFormat?: string;
  aperture?: string;
  shutterAngle?: string;
  cameraElevation?: string;
  cameraMovement?: string;
  motionSpeed?: 'slow_cinematic' | 'normal' | 'high_energy' | 'time_lapse';
  lightingStyle?: string;
  hazeAtmosphere?: HazeLevel;
  grainIntensity?: number;
  monochrome?: boolean;
  creativeSkills?: string[];
  spokenVoiceover?: string;
  continuityContext?: string;
  continuitySnapshot?: ShotContinuitySnapshot;
  assets?: CreativePlanAsset[];
  referenceImageUrls?: string[];
  direction?: import('./direction.js').NodeDirection;
  styleTokens?: Record<string, any>;
  styleGuideMd?: string;
  projectIntent?: Partial<ProjectIntent>;
  guardOverrides?: {
    allowStylizedAnimation?: boolean;
    allowTextOverlays?: boolean;
    allowSurrealFloating?: boolean;
    allowNonStandardAnatomy?: boolean;
    disabledExclusions?: string[];
  };
  sources?: Partial<Record<string, ProvenanceSource>>;
}

export interface ResolvedCreativePlan {
  shotConcept: string;
  targetPlatform: NonNullable<CreativePlanInput['targetPlatform']>;
  aspectRatio: ResolvedField<AspectRatio>;
  durationSec: ResolvedField<number>;
  fps: ResolvedField<number>;
  totalFrames: number;
  dimensions: { width: number; height: number; arFlag: string; label: string };
  shotType: ResolvedField<ShotType>;
  lensFocalLength: ResolvedField<string>;
  sensorFormat: ResolvedField<string | undefined>;
  aperture: ResolvedField<string>;
  deepFocus: boolean;
  shutterAngle: ResolvedField<string>;
  cameraElevation: ResolvedField<string>;
  cameraMovement: ResolvedField<string>;
  motionSpeed: ResolvedField<'slow_cinematic' | 'normal' | 'high_energy' | 'time_lapse'>;
  lighting: ResolvedField<string>;
  allowRimLight: boolean;
  hazeAtmosphere: ResolvedField<HazeLevel>;
  grainIntensity: ResolvedField<number>;
  monochrome: boolean;
  monochromeSource: ProvenanceSource;
  mood: ResolvedField<string | undefined>;
  look: ResolvedField<string | undefined>;
  directorNotes: ResolvedField<string | undefined>;
  archetype: string;
  palette: { background: string; card: string; accent: string; text: string };
  soundIntent: {
    pointOfAudition?: string;
    dialogueIntent?: string;
    ambienceIntent?: string;
    silenceAllowed: boolean;
    targetLufs?: number;
    musicDuckingDb?: number;
  };
  projectIntent: {
    mode: string;
    genre?: string;
    realismLevel?: string;
    language: string;
  };
  creativeSkills: string[] | undefined;
  appliedSkillNotes: string[];
  overriddenDirectives: string[];
  continuityContext: string;
  spokenVoiceover: string;
  assets: CreativePlanAsset[];
  referenceImageUrls: string[];
  technicalGuards: string[];
  creativeExclusions: string[];
  combinedNegativeGuards: string[];
}

export function parseApertureNumber(aperture: string | undefined): number | undefined {
  if (!aperture) return undefined;
  const match = aperture.match(/f\s*\/?\s*(\d+(?:\.\d+)?)/i);
  if (!match) return undefined;
  const n = Number(match[1]);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

export function aspectDimensions(aspectRatio: AspectRatio): {
  width: number;
  height: number;
  arFlag: string;
  label: string;
} {
  switch (aspectRatio) {
    case '9:16':
      return { width: 1080, height: 1920, arFlag: '--ar 9:16', label: '9:16 vertical' };
    case '16:9':
      return { width: 1920, height: 1080, arFlag: '--ar 16:9', label: '16:9 widescreen' };
    case '2.39:1':
      return { width: 2390, height: 1000, arFlag: '--ar 2.39:1', label: '2.39:1 anamorphic' };
    case '4:3':
      return { width: 1440, height: 1080, arFlag: '--ar 4:3', label: '4:3 academy' };
    case '1:1':
    default:
      return { width: 1080, height: 1080, arFlag: '--ar 1:1', label: '1:1 square' };
  }
}

export const SHOT_TYPE_LABELS: Record<ShotType, string> = {
  extreme_close_up: 'extreme close-up shot',
  close_up: 'tight close-up shot',
  medium_close_up: 'medium close-up shot',
  medium_shot: 'cinematic medium shot',
  medium_wide: 'medium wide shot',
  wide_establishing: 'wide establishing environmental shot',
  extreme_wide: 'extreme wide vista shot',
  two_shot: 'framed two-shot',
  over_the_shoulder: 'over-the-shoulder coverage shot',
  pov: 'first-person point-of-view shot',
  macro_detail: 'extreme macro detail shot',
  ui_isometric: 'isometric perspective shot with clean depth',
};

const CAMERA_MOVE_DESCRIPTORS: Record<
  string,
  { key: string; label: string; runwayTag: string; klingTag: string; narrative: string }
> = {
  slow_dolly_in: {
    key: 'slow_dolly_in',
    label: 'Slow Dolly In',
    runwayTag: 'camera: push in slowly',
    klingTag: 'Camera Movement: Zoom In (Gentle)',
    narrative: 'the camera pushes forward slowly on the z-axis with subtle parallax',
  },
  pan: {
    key: 'pan',
    label: 'Pan Right',
    runwayTag: 'camera: pan right from a fixed position',
    klingTag: 'Camera Movement: Pan Right',
    narrative: 'the camera rotates smoothly to the right from a fixed position',
  },
  tilt: {
    key: 'tilt',
    label: 'Tilt Up',
    runwayTag: 'camera: tilt up from a fixed position',
    klingTag: 'Camera Movement: Tilt Up',
    narrative: 'the camera tilts upward from a fixed position',
  },
  dolly_zoom: {
    key: 'dolly_zoom',
    label: 'Dolly Zoom',
    runwayTag: 'camera: dolly back while zooming in',
    klingTag: 'Camera Movement: Dolly Zoom',
    narrative: 'the camera pulls back while zooming in, holding the subject at a nearly constant size',
  },
  crane: {
    key: 'crane',
    label: 'Descending Crane',
    runwayTag: 'camera: crane down toward the subject',
    klingTag: 'Camera Movement: Vertical Down',
    narrative: 'the camera descends from a high angle and moves gently toward the subject',
  },
  smooth_tracking_pan: {
    key: 'smooth_tracking_pan',
    label: 'Smooth Tracking Pan',
    runwayTag: 'camera: pan right smoothly',
    klingTag: 'Camera Movement: Horizontal Right',
    narrative: 'the camera tracks smoothly laterally alongside the subject',
  },
  crane_up: {
    key: 'crane_up',
    label: 'Crane / Pedestal Up',
    runwayTag: 'camera: pedestal up',
    klingTag: 'Camera Movement: Vertical Up',
    narrative: 'the camera elevates gracefully on a pedestal crane revealing scale',
  },
  orbit: {
    key: 'orbit',
    label: 'Orbit Around Subject',
    runwayTag: 'camera: arc orbit around subject',
    klingTag: 'Camera Movement: Clockwise Arc',
    narrative: 'the camera arcs smoothly around the subject in an orbital trajectory',
  },
  static_lock: {
    key: 'static_lock',
    label: 'Static Tripod Lock',
    runwayTag: 'camera: static lock, zero shake',
    klingTag: 'Camera Movement: Static Fixed',
    narrative: 'the camera is locked rigidly on a tripod with zero camera shake',
  },
  handheld_kinetic: {
    key: 'handheld_kinetic',
    label: 'Handheld Kinetic',
    runwayTag: 'camera: subtle handheld movement',
    klingTag: 'Camera Movement: Handheld Natural',
    narrative: 'the camera moves with responsive handheld presence',
  },
  pull_out: {
    key: 'pull_out',
    label: 'Pull Out',
    runwayTag: 'camera: pull back slowly',
    klingTag: 'Camera Movement: Zoom Out',
    narrative: 'the camera pulls back smoothly revealing surrounding context',
  },
};

export function normalizeCameraMovementKey(raw: string | undefined): string {
  const lower = (raw || '').trim().toLowerCase();
  if (!lower) return 'slow_dolly_in';
  if (lower in CAMERA_MOVE_DESCRIPTORS) return lower;
  if (lower.includes('static') || lower.includes('locked')) return 'static_lock';
  if (lower.includes('handheld')) return 'handheld_kinetic';
  if (lower.includes('orbit')) return 'orbit';
  if (lower.includes('crane') || lower.includes('boom')) return 'crane_up';
  if (lower.includes('pull')) return 'pull_out';
  if (lower.includes('truck') || lower.includes('track') || lower.includes('pan')) return 'smooth_tracking_pan';
  if (lower.includes('push') || lower.includes('dolly')) return 'slow_dolly_in';
  return 'slow_dolly_in';
}

const MONOCHROME_WORDS = /\b(?:black[\s-]+and[\s-]+white|b&w|b\/w|monochrome|monochromatic|greyscale|grayscale)\b/gi;
const NEGATED_BEFORE = /(?:\b(?:no|not|never|without|avoid|avoiding|instead of|rather than)\s+(?:\w+\s+){0,2}|\bnon-?)$/i;
const NEGATIVE_VALUE_AFTER = /^\W{0,3}\s*(?::|=|-)?\s*(?:no|false|off|none|disabled)\b/i;
const POSITIVE_VALUE_AFTER = /^\W{0,3}\s*(?::|=|-)\s*(?:yes|true|on|enabled)\b/i;

/** true / false when the text asks for or rules out black-and-white, undefined when it does not say. */
export function monochromeInProse(text: string): boolean | undefined {
  let affirmed = false, negated = false;
  for (const match of text.matchAll(MONOCHROME_WORDS)) {
    const before = text.slice(Math.max(0, match.index - 40), match.index), after = text.slice(match.index + match[0].length, match.index + match[0].length + 20);
    if (NEGATIVE_VALUE_AFTER.test(after) || NEGATED_BEFORE.test(before)) negated = true;
    else if (POSITIVE_VALUE_AFTER.test(after) || !/^\W{0,3}\s*[:=]/.test(after)) affirmed = true;
  }
  return affirmed ? true : negated ? false : undefined;
}

export function resolveCreativePlan(input: CreativePlanInput): ResolvedCreativePlan {
  const tokens = input.styleTokens ?? {};
  const src = input.sources ?? {};
  const direction = input.direction ?? {};
  const styleText = [
    input.styleGuideMd ?? '',
    direction.mood ?? '',
    direction.look ?? '',
    direction.notes ?? '',
    input.shotConcept ?? '',
  ]
    .join('\n')
    .toLowerCase();

  const aspectRatio: AspectRatio =
    input.aspectRatio && ASPECT_RATIOS.includes(input.aspectRatio) ? input.aspectRatio : '9:16';
  const durationSec = Number.isFinite(input.durationSec) && (input.durationSec ?? 0) > 0 ? input.durationSec! : 4;
  const fps = Number.isFinite(input.fps) && (input.fps ?? 0) > 0 ? input.fps! : 24;
  const rate = rationalFrameRate(fps);
  const totalFrames = Math.max(1, Math.round(durationSec * rate.exactFps));

  const lensFocalLength = input.lensFocalLength?.trim() || '35mm';
  const aperture = input.aperture?.trim() || 'f/2.8';
  const apertureNum = parseApertureNumber(aperture);
  const explicitDeepFocus = /\bdeep\s+focus\b/i.test(styleText);
  const deepFocus = explicitDeepFocus || (apertureNum !== undefined && apertureNum >= 5.6);

  const cameraMoveKey = normalizeCameraMovementKey(input.cameraMovement);
  const shutterAngle = input.shutterAngle?.trim() || '180° Cinema Standard';
  const cameraElevation = input.cameraElevation?.trim() || 'Eye Level';
  const shotType: ShotType = input.shotType ?? 'medium_shot';
  const motionSpeed = input.motionSpeed ?? 'slow_cinematic';

  // Haze resolution: explicit setting or negative prose wins over default volumetric haze
  let hazeAtmosphere: HazeLevel = input.hazeAtmosphere ?? direction.hazeAtmosphere ?? 'subtle';
  let hazeSource: ProvenanceSource =
    src.hazeAtmosphere ?? (input.hazeAtmosphere ? 'shot' : direction.hazeAtmosphere ? 'direction_node' : 'default');
  if (/\bno\s+(?:haze|fog|mist|volumetric(?:\s+atmosphere)?)\b|\bhaze[-\s]?free\b/i.test(styleText)) {
    hazeAtmosphere = 'none';
    hazeSource = 'direction_node';
  }

  // Rim light suppression when explicitly disabled
  const allowRimLight = !/\bno\s+rim(?:\s+light)?\b/i.test(styleText);

  // Monochrome: explicit settings win over prose, specific (shot, direction) over project-wide (tokens, STYLE.md).
  // Prose is read with negation, so the generated STYLE.md line "Monochrome: No" means colour.
  const directionProse = monochromeInProse([direction.mood, direction.look, direction.notes].join('\n'));
  const conceptProse = monochromeInProse(input.shotConcept ?? '');
  const [monochrome, monochromeSource]: [boolean, ProvenanceSource] =
    typeof input.monochrome === 'boolean' ? [input.monochrome, src.monochrome ?? 'shot']
    : typeof direction.monochrome === 'boolean' ? [direction.monochrome, src.monochrome ?? 'direction_node']
    : directionProse !== undefined ? [directionProse, 'direction_node']
    : conceptProse !== undefined ? [conceptProse, 'shot']
    : typeof tokens.imageTreatment?.monochrome === 'boolean' ? [tokens.imageTreatment.monochrome, 'project_style']
    : monochromeInProse(input.styleGuideMd ?? '') !== undefined ? [monochromeInProse(input.styleGuideMd ?? '')!, 'project_style']
    : [false, 'default'];

  // Grain resolution: 0 MUST stay 0!
  const tokenGrain =
    typeof tokens.imageTreatment?.grainIntensity === 'number'
      ? tokens.imageTreatment.grainIntensity
      : typeof tokens.grainIntensity === 'number'
      ? tokens.grainIntensity
      : undefined;
  const grainIntensity = Math.max(
    0,
    Math.min(100, input.grainIntensity ?? direction.grainIntensity ?? tokenGrain ?? 0),
  );
  const grainSource: ProvenanceSource =
    input.grainIntensity !== undefined
      ? src.grainIntensity ?? 'shot'
      : direction.grainIntensity !== undefined
      ? 'direction_node'
      : tokenGrain !== undefined
      ? 'project_style'
      : 'default';

  // Lighting resolution
  const tokenLighting =
    typeof tokens.cinematography?.lightingMood === 'string'
      ? tokens.cinematography.lightingMood
      : typeof tokens.lightingMood === 'string'
      ? tokens.lightingMood
      : undefined;
  const archetype = String(direction.basePresetId || tokens.archetype || 'liquid_glass');
  const lightingValue =
    input.lightingStyle?.trim() ||
    direction.lighting?.trim() ||
    tokenLighting?.trim() ||
    (archetype === 'editorial_grain'
      ? 'natural motivated light'
      : archetype === 'kinetic_type'
      ? 'high-contrast directional studio key'
      : archetype === 'pop_bold'
      ? 'bright flat studio lighting'
      : 'soft diffused motivated key light');
  const lightingSource: ProvenanceSource = input.lightingStyle
    ? src.lightingStyle ?? 'shot'
    : direction.lighting?.trim()
    ? 'direction_node'
    : tokenLighting
    ? 'project_style'
    : 'default';

  const palette = {
    background: String(tokens.palette?.background || '#0F172A'),
    card: String(tokens.palette?.card || '#1E293B'),
    accent: String(direction.paletteAccent || tokens.palette?.accent || '#38BDF8'),
    text: String(tokens.palette?.text || '#F8FAFC'),
  };

  // Technical vs Creative Negative Guards (F18)
  const technicalGuards = [
    'compression artifacts',
    'low-resolution blockiness',
    'watermarks',
    'temporal jitter',
    'flickering frames',
  ];

  const disabled = new Set((input.guardOverrides?.disabledExclusions ?? []).map((s) => s.toLowerCase()));
  const mode = input.projectIntent?.mode ?? 'narrative_film';
  const allowAnimation =
    input.guardOverrides?.allowStylizedAnimation ||
    mode === 'animation' ||
    /\b(?:anime|animated|animation|cartoon|cel[-\s]?shaded|illustrated|2d|3d\s+animated)\b/i.test(styleText);
  const allowText =
    input.guardOverrides?.allowTextOverlays ||
    mode === 'motion_graphics' ||
    mode === 'commercial' ||
    /\b(?:title\s+card|subtitle|caption|kinetic\s+text|on[-\s]?screen\s+text|text\s+overlay)\b/i.test(styleText);
  const allowSurreal =
    input.guardOverrides?.allowSurrealFloating ||
    mode === 'experimental' ||
    /\b(?:floating|levitat|zero[-\s]?gravity|surreal|dream)\b/i.test(styleText);
  const allowNonStandardAnatomy =
    input.guardOverrides?.allowNonStandardAnatomy ||
    mode === 'animation' ||
    /\b(?:prosthetic|amputee|missing\s+limb|nonhuman|alien|creature|robot)\b/i.test(styleText);

  const projectNegativeConstraints: string[] = Array.isArray(tokens.negativeConstraints)
    ? tokens.negativeConstraints.filter((item: unknown): item is string => typeof item === 'string' && Boolean(item.trim()))
    : [];
  const directionNegativeConstraints: string[] = Array.isArray(direction.negativeGuards)
    ? direction.negativeGuards.filter((item: unknown): item is string => typeof item === 'string' && Boolean(item.trim()))
    : [];

  const candidateExclusions = [
    ...projectNegativeConstraints,
    ...directionNegativeConstraints,
    ...(!allowAnimation ? ['cartoonish 3D render look', 'plastic airbrushed skin'] : []),
    ...(!allowText ? ['unsolicited text overlay'] : []),
    ...(!allowSurreal ? ['floating disembodied objects'] : []),
    ...(!allowNonStandardAnatomy ? ['distorted hands', 'unintended extra limbs'] : []),
  ].filter((item) => !disabled.has(item.toLowerCase()));

  const creativeExclusions = Array.from(new Set(candidateExclusions));
  const combinedNegativeGuards = Array.from(new Set([...technicalGuards, ...creativeExclusions]));

  const continuityFromLedger = summarizeContinuityForPrompt(input.continuitySnapshot);
  const continuityContext = [input.continuityContext?.trim(), continuityFromLedger]
    .filter(Boolean)
    .join('; ');

  const refUrls = new Set<string>(input.referenceImageUrls ?? []);
  for (const a of input.assets ?? []) {
    if (a.mediaUrl) refUrls.add(a.mediaUrl);
  }

  return {
    shotConcept: input.shotConcept,
    targetPlatform: input.targetPlatform ?? 'runway',
    aspectRatio: { value: aspectRatio, source: src.aspectRatio ?? 'project_style' },
    durationSec: { value: durationSec, source: src.durationSec ?? 'shot' },
    fps: { value: fps, source: src.fps ?? 'project_style' },
    totalFrames,
    dimensions: aspectDimensions(aspectRatio),
    shotType: { value: shotType, source: src.shotType ?? (input.shotType ? 'shot' : 'default') },
    lensFocalLength: {
      value: lensFocalLength,
      source: src.lensFocalLength ?? (input.lensFocalLength ? 'shot' : 'default'),
    },
    sensorFormat: {
      value: input.sensorFormat,
      source: input.sensorFormat ? 'shot' : 'default',
    },
    aperture: { value: aperture, source: src.aperture ?? (input.aperture ? 'shot' : 'default') },
    deepFocus,
    shutterAngle: {
      value: shutterAngle,
      source: src.shutterAngle ?? (input.shutterAngle ? 'shot' : 'default'),
    },
    cameraElevation: {
      value: cameraElevation,
      source: src.cameraElevation ?? (input.cameraElevation ? 'shot' : 'default'),
    },
    cameraMovement: {
      value: cameraMoveKey,
      source: src.cameraMovement ?? (input.cameraMovement ? 'shot' : 'default'),
    },
    motionSpeed: {
      value: motionSpeed,
      source: src.motionSpeed ?? (input.motionSpeed ? 'shot' : 'default'),
    },
    lighting: { value: lightingValue, source: lightingSource },
    allowRimLight,
    hazeAtmosphere: { value: hazeAtmosphere, source: hazeSource },
    grainIntensity: { value: grainIntensity, source: grainSource },
    monochrome,
    monochromeSource,
    mood: {
      value: direction.mood?.trim() || undefined,
      source: direction.mood?.trim() ? src.mood ?? 'direction_node' : 'default',
    },
    look: {
      value: direction.look?.trim() || undefined,
      source: direction.look?.trim() ? src.look ?? 'direction_node' : 'default',
    },
    directorNotes: {
      value: direction.notes?.trim() || undefined,
      source: direction.notes?.trim() ? src.notes ?? 'direction_node' : 'default',
    },
    archetype,
    palette,
    soundIntent: {
      silenceAllowed: true,
      targetLufs: typeof tokens.audioRules?.targetLufs === 'number' ? tokens.audioRules.targetLufs : undefined,
      musicDuckingDb:
        typeof tokens.audioRules?.musicDuckingDb === 'number' ? tokens.audioRules.musicDuckingDb : undefined,
    },
    projectIntent: {
      mode,
      genre: input.projectIntent?.genre,
      realismLevel: input.projectIntent?.realismLevel,
      language: input.projectIntent?.language ?? 'en',
    },
    creativeSkills: input.creativeSkills,
    appliedSkillNotes: [],
    overriddenDirectives: [],
    continuityContext,
    spokenVoiceover: input.spokenVoiceover?.trim() || '',
    assets: input.assets ?? [],
    referenceImageUrls: [...refUrls],
    technicalGuards,
    creativeExclusions,
    combinedNegativeGuards,
  };
}

export interface PlatformPromptDetail {
  platform: string;
  prompt: string;
  negativePrompt?: string;
  fullString: string;
  notes: string;
  referenceImageUrls?: string[];
  parameters?: Record<string, any>;
}

/** Where each resolved plan field came from, for the trace. */
export function creativePlanFieldSources(plan: ResolvedCreativePlan): Record<string, { value: unknown; source: ProvenanceSource }> {
  const out: Record<string, { value: unknown; source: ProvenanceSource }> = {};
  for (const [key, field] of Object.entries(plan)) {
    if (field && typeof field === 'object' && 'source' in field && 'value' in field) out[key] = { value: (field as ResolvedField<unknown>).value, source: (field as ResolvedField<unknown>).source };
  }
  return out;
}

const planSource = (plan: ResolvedCreativePlan, ...fields: (keyof ResolvedCreativePlan)[]): PromptSource => {
  const sources = fields.map(field => [field, (plan[field] as ResolvedField<unknown> | undefined)?.source ?? 'derived'] as const);
  const owners = [...new Set(sources.map(([, source]) => source))];
  return {
    stage: owners.length === 1 ? owners[0] : 'mixed',
    path: fields.map(field => `creativePlan.${String(field)}`).join(' + '),
    ...(owners.length > 1 ? { note: sources.map(([field, source]) => `${String(field)}=${source}`).join(', ') } : {}),
  };
};

export function buildPlatformPromptsFromPlan(
  plan: ResolvedCreativePlan,
  enrichedConcept: string,
): {
  allPlatformPrompts: Record<string, PlatformPromptDetail>;
  active: PlatformPromptDetail;
  /** Building blocks of every platform prompt, each with the plan field(s) it came from. Locate them with `locateSections`. */
  sections: PromptSection[];
} {
  const moveDetails =
    CAMERA_MOVE_DESCRIPTORS[plan.cameraMovement.value] || CAMERA_MOVE_DESCRIPTORS.slow_dolly_in;
  const shotTypeLabel = SHOT_TYPE_LABELS[plan.shotType.value] || 'cinematic shot';
  const depthText = plan.deepFocus ? 'deep focus' : 'selective focus';
  const grainText =
    plan.grainIntensity.value === 0
      ? 'clean grain-free image'
      : plan.grainIntensity.value <= 25
      ? `subtle ${plan.grainIntensity.value}% film grain`
      : plan.grainIntensity.value <= 65
      ? `moderate ${plan.grainIntensity.value}% tactile film grain`
      : `pronounced ${plan.grainIntensity.value}% film grain`;
  const hazeText =
    plan.hazeAtmosphere.value === 'none'
      ? 'clear crisp air with no haze'
      : plan.hazeAtmosphere.value === 'volumetric'
      ? 'volumetric atmospheric depth'
      : plan.hazeAtmosphere.value === 'heavy'
      ? 'dense atmospheric fog and haze'
      : '';
  const colorClause = plan.monochrome
    ? 'monochrome black-and-white tonal palette'
    : `color palette guided by ${plan.palette.background} and ${plan.palette.accent}`;
  const directionParts = [
    plan.mood.value ? `mood: ${plan.mood.value}` : '',
    plan.look.value ? `look: ${plan.look.value}` : '',
    plan.directorNotes.value ? `direction: ${plan.directorNotes.value}` : '',
  ].filter(Boolean);
  const directionClause = directionParts.length ? `, ${directionParts.join(', ')}` : '';

  const assetDescriptions = plan.assets.map((anchor) => {
    let desc = `${anchor.name} (${anchor.coreDescription})`;
    if (anchor.variantDescription) desc += `, featuring ${anchor.variantDescription}`;
    return desc;
  });
  const assetPromptText = assetDescriptions.length ? `featuring ${assetDescriptions.join('; ')}. ` : '';

  const opticsAndLighting = [
    `shot on ${plan.lensFocalLength.value} lens at ${plan.aperture.value} (${depthText})`,
    `${plan.shutterAngle.value} shutter`,
    `${plan.cameraElevation.value.toLowerCase()} angle`,
    `${plan.lighting.value}${plan.allowRimLight ? '' : ', no rim light'}`,
    hazeText,
    grainText,
    colorClause,
  ]
    .filter(Boolean)
    .join(', ');

  const continuityText = plan.continuityContext ? ` Continuity: ${plan.continuityContext}.` : '';
  const spokenText = plan.spokenVoiceover ? ` Spoken line aligned: "${plan.spokenVoiceover}".` : '';
  const sections: PromptSection[] = [
    ...plan.assets.map((anchor, index) => ({ key: `asset.${anchor.name}`, text: assetDescriptions[index], source: { stage: 'asset', path: 'creativePlan.assets', assetIds: [anchor.id] } })),
    { key: 'concept', text: enrichedConcept, source: { stage: enrichedConcept === plan.shotConcept ? 'shot' : 'mixed', path: 'creativePlan.shotConcept', ...(enrichedConcept !== plan.shotConcept ? { note: 'shot concept enriched by creative skills' } : {}) } },
    { key: 'shotType', text: shotTypeLabel, source: planSource(plan, 'shotType') },
    { key: 'cameraMovement', text: moveDetails.narrative, source: planSource(plan, 'cameraMovement') },
    { key: 'opticsAndLighting', text: opticsAndLighting.replace(`, ${colorClause}`, ''), source: planSource(plan, 'lensFocalLength', 'aperture', 'shutterAngle', 'cameraElevation', 'lighting', 'hazeAtmosphere', 'grainIntensity') },
    { key: 'colour', text: colorClause, source: { stage: plan.monochromeSource, path: plan.monochrome ? 'creativePlan.monochrome' : 'creativePlan.palette', note: `monochrome=${plan.monochrome} from ${plan.monochromeSource}` } },
    ...(plan.mood.value ? [{ key: 'direction.mood', text: `mood: ${plan.mood.value}`, source: planSource(plan, 'mood') }] : []),
    ...(plan.look.value ? [{ key: 'direction.look', text: `look: ${plan.look.value}`, source: planSource(plan, 'look') }] : []),
    ...(plan.directorNotes.value ? [{ key: 'direction.notes', text: `direction: ${plan.directorNotes.value}`, source: planSource(plan, 'directorNotes') }] : []),
    ...(continuityText ? [{ key: 'continuity', text: continuityText.trim(), source: { stage: 'continuity', path: 'creativePlan.continuityContext' } }] : []),
    ...(spokenText ? [{ key: 'voiceover', text: spokenText.trim(), source: { stage: 'voice', path: 'creativePlan.spokenVoiceover' } }] : []),
  ];
  const negativeString = plan.combinedNegativeGuards.join(', ');

  const motionSpeedMap: Record<string, { runwayMotion: number; label: string }> = {
    slow_cinematic: { runwayMotion: 3, label: 'gentle cinematic cadence' },
    normal: { runwayMotion: 5, label: 'natural steady speed' },
    high_energy: { runwayMotion: 8, label: 'dynamic high-energy motion' },
    time_lapse: { runwayMotion: 9, label: 'accelerated time-lapse pacing' },
  };
  const motionInfo = motionSpeedMap[plan.motionSpeed.value] || motionSpeedMap.slow_cinematic;
  const requestedDurationSec = plan.durationSec.value;
  const runwayProviderDurationSec = requestedDurationSec <= 5 ? 5 : 10;
  const runwayDurationLabel = `${runwayProviderDurationSec}s`;
  const durationDiverges = Math.abs(runwayProviderDurationSec - requestedDurationSec) > 0.01;
  const rate = rationalFrameRate(plan.fps.value);

  const allPlatformPrompts: Record<string, PlatformPromptDetail> = {};

  // Generic (exact requested parameters, no provider quantization)
  const genericPrompt = `${assetPromptText}${enrichedConcept}, ${shotTypeLabel}, ${moveDetails.narrative}, ${opticsAndLighting}${directionClause}.${continuityText}`;
  allPlatformPrompts.generic = {
    platform: 'Generic Video / Storyboard',
    prompt: genericPrompt,
    negativePrompt: negativeString,
    fullString: `${genericPrompt}\n[Timing]: ${requestedDurationSec}s (${plan.totalFrames} frames @ ${rate.label}), aspect ${plan.aspectRatio.value}\nNegative: ${negativeString}`,
    notes: `Target duration: ${requestedDurationSec}s at ${rate.label}.`,
    referenceImageUrls: plan.referenceImageUrls,
    parameters: {
      requestedDurationSec,
      providerDurationSec: requestedDurationSec,
      fps: plan.fps.value,
      aspectRatio: plan.aspectRatio.value,
      motionSpeed: plan.motionSpeed.value,
    },
  };

  // Runway Gen-3
  const runwayCore = `${assetPromptText}${enrichedConcept}, ${shotTypeLabel}, ${moveDetails.narrative}, ${opticsAndLighting}${directionClause}.${continuityText}`;
  const runwayParams = `${moveDetails.runwayTag}, motion: ${motionInfo.runwayMotion}, requested_duration: ${requestedDurationSec}s, provider_duration: ${runwayDurationLabel}, fps: ${plan.fps.value}, aspect: ${plan.aspectRatio.value}`;
  allPlatformPrompts.runway = {
    platform: 'Runway Gen-3',
    prompt: `${runwayCore} ${runwayParams}`,
    negativePrompt: negativeString,
    fullString: `${runwayCore} ${runwayParams}`,
    notes: durationDiverges
      ? `Requested ${requestedDurationSec}s; Runway Gen-3 supports ${runwayDurationLabel} generation increments (trim in timeline). Aspect ${plan.aspectRatio.value}.`
      : `Runway Gen-3 (${runwayDurationLabel}, ${plan.aspectRatio.value}).`,
    referenceImageUrls: plan.referenceImageUrls,
    parameters: {
      requestedDurationSec,
      providerDurationSec: runwayProviderDurationSec,
      duration: runwayDurationLabel,
      motion: motionInfo.runwayMotion,
      cameraTag: moveDetails.runwayTag,
    },
  };

  // Kling
  const klingCore = `${assetPromptText}${enrichedConcept}, ${shotTypeLabel}, ${moveDetails.narrative}, ${opticsAndLighting}${directionClause}.${spokenText}${continuityText}`;
  const klingFull = `${klingCore}\n${moveDetails.klingTag}, Quality: Pro Mode, RequestedDuration: ${requestedDurationSec}s, ProviderDuration: ${runwayDurationLabel}\nNegative: ${negativeString}`;
  allPlatformPrompts.kling = {
    platform: 'Kling 1.5 / Pro',
    prompt: klingCore,
    negativePrompt: negativeString,
    fullString: klingFull,
    notes: durationDiverges
      ? `Requested ${requestedDurationSec}s; Kling supports ${runwayDurationLabel} clip length. Camera movement "${moveDetails.label}".`
      : `Kling (${runwayDurationLabel}), camera movement "${moveDetails.label}".`,
    referenceImageUrls: plan.referenceImageUrls,
    parameters: {
      requestedDurationSec,
      providerDurationSec: runwayProviderDurationSec,
      duration: runwayDurationLabel,
      mode: 'pro',
      camera: moveDetails.klingTag,
    },
  };

  // Luma
  const lumaCore = `${assetPromptText}${enrichedConcept}, ${shotTypeLabel}, ${moveDetails.narrative}, ${opticsAndLighting}${directionClause}, seamless temporal continuity.${continuityText}`;
  allPlatformPrompts.luma = {
    platform: 'Luma Dream Machine',
    prompt: lumaCore,
    negativePrompt: negativeString,
    fullString: `${lumaCore} --trajectory "${moveDetails.label}" --duration ${requestedDurationSec}s`,
    notes: `Paste into Luma Dream Machine (${requestedDurationSec}s requested). Attach reference image if anchoring subject/frame.`,
    referenceImageUrls: plan.referenceImageUrls,
    parameters: {
      requestedDurationSec,
      providerDurationSec: requestedDurationSec,
      durationSec: requestedDurationSec,
      loopable: false,
    },
  };

  // Minimax
  const minimaxPrompt = `${assetPromptText}${enrichedConcept}. Framed as a ${shotTypeLabel} on ${plan.lensFocalLength.value} at ${plan.aperture.value} (${depthText}). ${moveDetails.narrative} with ${motionInfo.label}. ${opticsAndLighting}${directionClause}.${continuityText}`;
  allPlatformPrompts.minimax = {
    platform: 'Minimax / Hailuo',
    prompt: minimaxPrompt,
    negativePrompt: negativeString,
    fullString: minimaxPrompt,
    notes: `Minimax natural-language prompt (${requestedDurationSec}s requested).`,
    referenceImageUrls: plan.referenceImageUrls,
    parameters: {
      requestedDurationSec,
      providerDurationSec: requestedDurationSec,
    },
  };

  // Local ComfyUI
  const comfyPositive = `${assetPromptText}${enrichedConcept}, ${shotTypeLabel}, ${moveDetails.label}, ${opticsAndLighting}${directionClause}${continuityText ? `, ${continuityText}` : ''}`;
  const comfyFull = `Prompt: ${comfyPositive}\nNegative: ${negativeString}\n[ComfyUI Settings]: Width=${plan.dimensions.width}, Height=${plan.dimensions.height}, Frames=${plan.totalFrames}, FPS=${plan.fps.value}, RequestedDuration=${requestedDurationSec}s`;
  allPlatformPrompts.comfyui = {
    platform: 'Local ComfyUI',
    prompt: comfyPositive,
    negativePrompt: negativeString,
    fullString: comfyFull,
    notes: `Local ComfyUI settings: ${plan.dimensions.width}×${plan.dimensions.height}, ${plan.totalFrames} frames at ${rate.label}. Only bound workflow parameters are injected automatically.`,
    parameters: {
      width: plan.dimensions.width,
      height: plan.dimensions.height,
      frames: plan.totalFrames,
      fps: plan.fps.value,
      requestedDurationSec,
      providerDurationSec: requestedDurationSec,
    },
    referenceImageUrls: plan.referenceImageUrls,
  };

  // Flux (Still Keyframe)
  const fluxPrompt = `${assetPromptText}${enrichedConcept}, ${shotTypeLabel}, ${opticsAndLighting}${directionClause}`;
  allPlatformPrompts.flux = {
    platform: 'Flux (Still Keyframe)',
    prompt: fluxPrompt,
    negativePrompt: negativeString,
    fullString: `${fluxPrompt}\nAvoid: ${negativeString}`,
    notes: `Flux keyframe still prompt (natural language, no Midjourney CLI flags).`,
    referenceImageUrls: plan.referenceImageUrls,
    parameters: { width: plan.dimensions.width, height: plan.dimensions.height },
  };

  // Midjourney (Still Keyframe)
  const mjPrompt = `${assetPromptText}${enrichedConcept}, ${shotTypeLabel}, ${opticsAndLighting}${directionClause} ${plan.dimensions.arFlag} --style raw --v 6.1`;
  allPlatformPrompts.midjourney = {
    platform: 'Midjourney v6.1',
    prompt: mjPrompt,
    negativePrompt: `--no ${negativeString}`,
    fullString: `${mjPrompt} --no ${negativeString}`,
    notes: `Midjourney v6.1 still keyframe prompt.`,
    referenceImageUrls: plan.referenceImageUrls,
  };

  // ElevenLabs (Voice)
  const voiceText = plan.spokenVoiceover || plan.shotConcept;
  const voiceDirection = [
    plan.mood.value ? `Mood: ${plan.mood.value}.` : '',
    plan.directorNotes.value ? `Direction: ${plan.directorNotes.value}.` : '',
  ]
    .filter(Boolean)
    .join(' ');
  const elevenLabsFull = `${voiceDirection ? `Voice direction: ${voiceDirection} ` : ''}Spoken line: "${voiceText}"`;
  allPlatformPrompts.elevenlabs = {
    platform: 'ElevenLabs Voice',
    prompt: voiceText,
    fullString: elevenLabsFull,
    notes: `Spoken dialogue / voiceover text (${plan.projectIntent.language}).`,
  };

  const active = allPlatformPrompts[plan.targetPlatform] || allPlatformPrompts.generic;
  return { allPlatformPrompts, active, sections };
}
