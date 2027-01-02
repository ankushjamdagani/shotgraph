import type { CameraBody } from './cameraPackage.js';
import { moveDirection, parseRehearsalMove } from './rehearsalIntent.js';
import { z } from 'zod';
import { ASPECT_RATIOS, type AspectRatio } from './aspectRatio.js';
import { rationalFrameRate } from './timebase.js';
import { summarizeContinuityForPrompt, type ShotContinuitySnapshot } from './continuity.js';
import type { CreativeBrief } from './creativeBrief.js';
import type { PromptSection, PromptSource } from './promptProvenance.js';
import { monochromeInProse } from './monochrome.js';
import { asksFor } from './proseIntent.js';
import { styleAllows } from './styleTreatment.js';
import { BLACK_AND_WHITE, type TreatmentFields } from './treatment.js';
import { lookPreset, withLookPreset } from './lookPresets.js';
import { isBlackAndWhite, treatmentPhrases } from './treatmentPrompt.js';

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
  viewpoint?: string;
  lensFocalLength?: string;
  cameraBody?: CameraBody;
  aperture?: string;
  shutterAngle?: string;
  cameraElevation?: string;
  cameraMovement?: string;
  cameraMoveWords?: string;
  motionSpeed?: 'slow_cinematic' | 'normal' | 'high_energy' | 'time_lapse';
  lightingStyle?: string;
  haze?: TreatmentFields['haze'];
  grain?: TreatmentFields['grain'];
  creativeSkills?: string[];
  spokenVoiceover?: string;
  continuityContext?: string;
  continuitySnapshot?: ShotContinuitySnapshot;
  assets?: CreativePlanAsset[];
  referenceImageUrls?: string[];
  direction?: TreatmentFields;
  styleTokens?: Record<string, any>;
  styleGuideMd?: string;
  brief?: CreativeBrief;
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
  viewpoint?: string;
  lensFocalLength: ResolvedField<string>;
  cameraBody: ResolvedField<CameraBody | undefined>;
  aperture: ResolvedField<string>;
  deepFocus: boolean;
  shutterAngle: ResolvedField<string>;
  cameraElevation: ResolvedField<string>;
  cameraMovement: ResolvedField<string>;
  cameraMoveWords?: string;
  motionSpeed: ResolvedField<'slow_cinematic' | 'normal' | 'high_energy' | 'time_lapse'>;
  lighting: ResolvedField<string | undefined>;
  allowRimLight: boolean;
  treatment: TreatmentFields;
  monochrome: boolean;
  archetype: string;
  soundIntent: {
    pointOfAudition?: string;
    dialogueIntent?: string;
    ambienceIntent?: string;
    silenceAllowed: boolean;
    targetLufs?: number;
    musicDuckingDb?: number;
  };
  projectIntent: {
    kind?: string;
    style?: string;
    genre?: string;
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
  pan_left: {
    key: 'pan_left',
    label: 'Pan Left',
    runwayTag: 'camera: pan left from a fixed position',
    klingTag: 'Camera Movement: Pan Left',
    narrative: 'the camera rotates smoothly to the left from a fixed position',
  },
  pan_right: {
    key: 'pan_right',
    label: 'Pan Right',
    runwayTag: 'camera: pan right from a fixed position',
    klingTag: 'Camera Movement: Pan Right',
    narrative: 'the camera rotates smoothly to the right from a fixed position',
  },
  tilt_down: {
    key: 'tilt_down',
    label: 'Tilt Down',
    runwayTag: 'camera: tilt down from a fixed position',
    klingTag: 'Camera Movement: Tilt Down',
    narrative: 'the camera tilts downward from a fixed position',
  },
  tilt_up: {
    key: 'tilt_up',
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
  crane_down: {
    key: 'crane_down',
    label: 'Crane Down',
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
    label: 'Crane Up',
    runwayTag: 'camera: crane up',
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
  if (lower.includes('static') || lower.includes('locked') || lower === 'still') return 'static_lock';
  if (lower.includes('handheld')) return 'handheld_kinetic';
  const move = parseRehearsalMove(lower);
  if (moveDirection(move)) return move;
  if (move === 'orbit') return 'orbit';
  if (lower.includes('pull')) return 'pull_out';
  if (lower.includes('truck') || lower.includes('track') || lower === 'follow') return 'smooth_tracking_pan';
  if (lower.includes('push') || lower.includes('dolly')) return 'slow_dolly_in';
  return 'slow_dolly_in';
}

export function resolveCreativePlan(input: CreativePlanInput): ResolvedCreativePlan {
  const tokens = input.styleTokens ?? {};
  const src = input.sources ?? {};
  const direction = input.direction ?? {};
  const treatment: TreatmentFields = {
    ...withLookPreset(direction),
    ...(input.haze ? { haze: input.haze } : {}),
    ...(input.grain ? { grain: input.grain } : {}),
    ...(input.lightingStyle?.trim() ? { lighting: input.lightingStyle.trim() } : {}),
  };
  const monochrome = treatment.palette
    ? treatment.palette === BLACK_AND_WHITE
    : isBlackAndWhite(treatment) || (monochromeInProse(input.shotConcept ?? '') ?? false);
  const styleText = [
    input.styleGuideMd ?? '',
    treatment.feel ?? '',
    lookPreset(treatment.lookPresetId)?.name ?? '',
    treatment.lookWords ?? '',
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
  const explicitDeepFocus = asksFor(styleText, /\bdeep\s+focus\b/i);
  const deepFocus = explicitDeepFocus || (apertureNum !== undefined && apertureNum >= 5.6);

  const cameraMoveWords = input.cameraMoveWords?.trim();
  const cameraMoveKey = cameraMoveWords ? 'path' : normalizeCameraMovementKey(input.cameraMovement);
  const shutterAngle = input.shutterAngle?.trim() || '180° Cinema Standard';
  const cameraElevation = input.cameraElevation?.trim() || 'Eye Level';
  const shotType: ShotType = input.shotType ?? 'medium_shot';
  const motionSpeed = input.motionSpeed ?? 'slow_cinematic';

  const allowRimLight = !/\bno\s+rim(?:\s+light)?\b/i.test(styleText);

  const archetype = String(tokens.archetype || '');
  const lightingSource: ProvenanceSource = input.lightingStyle?.trim()
    ? src.lightingStyle ?? 'shot'
    : treatment.lighting ? 'direction_node' : 'default';

  // Technical vs Creative Negative Guards (F18)
  const technicalGuards = [
    'compression artifacts',
    'low-resolution blockiness',
    'watermarks',
    'temporal jitter',
    'flickering frames',
  ];

  const disabled = new Set((input.guardOverrides?.disabledExclusions ?? []).map((s) => s.toLowerCase()));
  const { kind, style } = input.brief ?? {};
  const allowed = styleAllows(tokens, {
    kind,
    style,
    styleText,
    guardOverrides: input.guardOverrides,
  });
  const allowAnimation = allowed.stylizedAnimation;
  const allowText = allowed.textOverlays;
  const allowSurreal = allowed.surrealFloating;
  const allowNonStandardAnatomy = allowed.nonStandardAnatomy;

  const projectNegativeConstraints: string[] = Array.isArray(tokens.negativeConstraints)
    ? tokens.negativeConstraints.filter((item: unknown): item is string => typeof item === 'string' && Boolean(item.trim()))
    : [];
  const directionNegativeConstraints: string[] = Array.isArray(treatment.avoid)
    ? treatment.avoid.filter((item: unknown): item is string => typeof item === 'string' && Boolean(item.trim()))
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
    ...(input.viewpoint ? { viewpoint: input.viewpoint } : {}),
    lensFocalLength: {
      value: lensFocalLength,
      source: src.lensFocalLength ?? (input.lensFocalLength ? 'shot' : 'default'),
    },
    cameraBody: {
      value: input.cameraBody,
      source: input.cameraBody ? 'shot' : 'default',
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
    ...(cameraMoveWords ? { cameraMoveWords } : {}),
    cameraMovement: {
      value: cameraMoveKey,
      source: src.cameraMovement ?? (cameraMoveWords || input.cameraMovement ? 'shot' : 'default'),
    },
    motionSpeed: {
      value: motionSpeed,
      source: src.motionSpeed ?? (input.motionSpeed ? 'shot' : 'default'),
    },
    lighting: { value: treatment.lighting, source: lightingSource },
    allowRimLight,
    treatment,
    monochrome,
    archetype,
    soundIntent: {
      silenceAllowed: true,
      targetLufs: typeof tokens.audioRules?.targetLufs === 'number' ? tokens.audioRules.targetLufs : undefined,
      musicDuckingDb:
        typeof tokens.audioRules?.musicDuckingDb === 'number' ? tokens.audioRules.musicDuckingDb : undefined,
    },
    projectIntent: {
      kind,
      style,
      genre: input.brief?.genre,
      language: input.brief?.language ?? 'en',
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
  for (const [field, value] of Object.entries(plan.treatment)) {
    out[`treatment.${field}`] = { value, source: 'direction_node' };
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
  const path = plan.cameraMoveWords;
  const narrative = path ?? moveDetails.narrative;
  const shotTypeLabel = [SHOT_TYPE_LABELS[plan.shotType.value] || 'cinematic shot', plan.viewpoint].filter(Boolean).join(', ');
  const depthText = plan.deepFocus ? 'deep focus' : 'selective focus';
  // Pace guides cutting and avoid goes to the negative prompt.
  const lookPhrases = treatmentPhrases(plan.treatment).filter(({ field }) => field !== 'pace' && field !== 'avoid');
  const directionClause = lookPhrases.map(({ text }) => `, ${text}`).join('');

  const assetDescriptions = plan.assets.map((anchor) => {
    let desc = anchor.coreDescription ? `${anchor.name} (${anchor.coreDescription})` : anchor.name;
    if (anchor.variantDescription) desc += `, featuring ${anchor.variantDescription}`;
    return desc;
  });
  const assetPromptText = assetDescriptions.length ? `featuring ${assetDescriptions.join('; ')}. ` : '';

  const elevation = plan.cameraElevation.value.toLowerCase();
  const opticsAndLighting = [
    `shot on ${plan.lensFocalLength.value} lens at ${plan.aperture.value} (${depthText})`,
    `${plan.shutterAngle.value} shutter`,
    elevation.endsWith(' angle') ? elevation : `${elevation} angle`,
    plan.allowRimLight ? '' : 'no rim light',
  ]
    .filter(Boolean)
    .join(', ');

  const continuityText = plan.continuityContext ? ` Continuity: ${plan.continuityContext}.` : '';
  const spokenText = plan.spokenVoiceover ? ` Spoken line aligned: "${plan.spokenVoiceover}".` : '';
  const sections: PromptSection[] = [
    ...plan.assets.map((anchor, index) => ({ key: `asset.${anchor.name}`, text: assetDescriptions[index], source: { stage: 'asset', path: 'creativePlan.assets', assetIds: [anchor.id] } })),
    { key: 'concept', text: enrichedConcept, source: { stage: enrichedConcept === plan.shotConcept ? 'shot' : 'mixed', path: 'creativePlan.shotConcept', ...(enrichedConcept !== plan.shotConcept ? { note: 'shot concept enriched by creative skills' } : {}) } },
    { key: 'shotType', text: shotTypeLabel, source: planSource(plan, 'shotType') },
    // ComfyUI is given the move's name, the others a sentence.
    { key: 'cameraMovement', text: plan.targetPlatform === 'comfyui' ? path ?? moveDetails.label : narrative, source: planSource(plan, 'cameraMovement') },
    { key: 'opticsAndLighting', text: opticsAndLighting, source: planSource(plan, 'lensFocalLength', 'aperture', 'shutterAngle', 'cameraElevation') },
    ...lookPhrases.map(({ field, text }) => ({
      key: `treatment.${field}`, text, source: { stage: 'treatment' as const, path: `treatment.${field}` },
    })),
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
  const genericPrompt = `${assetPromptText}${enrichedConcept}, ${shotTypeLabel}, ${narrative}, ${opticsAndLighting}${directionClause}.${continuityText}`;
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
  const runwayCore = `${assetPromptText}${enrichedConcept}, ${shotTypeLabel}, ${narrative}, ${opticsAndLighting}${directionClause}.${continuityText}`;
  const runwayParams = `${path ? '' : moveDetails.runwayTag + ', '}motion: ${motionInfo.runwayMotion}, requested_duration: ${requestedDurationSec}s, provider_duration: ${runwayDurationLabel}, fps: ${plan.fps.value}, aspect: ${plan.aspectRatio.value}`;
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
      ...(path ? {} : { cameraTag: moveDetails.runwayTag }),
    },
  };

  // Kling
  const klingCore = `${assetPromptText}${enrichedConcept}, ${shotTypeLabel}, ${narrative}, ${opticsAndLighting}${directionClause}.${spokenText}${continuityText}`;
  const klingFull = `${klingCore}\n${path ? '' : moveDetails.klingTag + ', '}Quality: Pro Mode, RequestedDuration: ${requestedDurationSec}s, ProviderDuration: ${runwayDurationLabel}\nNegative: ${negativeString}`;
  allPlatformPrompts.kling = {
    platform: 'Kling 1.5 / Pro',
    prompt: klingCore,
    negativePrompt: negativeString,
    fullString: klingFull,
    notes: path ? `Kling (${runwayDurationLabel}), camera path described in the prompt.` : durationDiverges
      ? `Requested ${requestedDurationSec}s; Kling supports ${runwayDurationLabel} clip length. Camera movement "${moveDetails.label}".`
      : `Kling (${runwayDurationLabel}), camera movement "${moveDetails.label}".`,
    referenceImageUrls: plan.referenceImageUrls,
    parameters: {
      requestedDurationSec,
      providerDurationSec: runwayProviderDurationSec,
      duration: runwayDurationLabel,
      mode: 'pro',
      ...(path ? {} : { camera: moveDetails.klingTag }),
    },
  };

  // Luma
  const lumaCore = `${assetPromptText}${enrichedConcept}, ${shotTypeLabel}, ${narrative}, ${opticsAndLighting}${directionClause}, seamless temporal continuity.${continuityText}`;
  allPlatformPrompts.luma = {
    platform: 'Luma Dream Machine',
    prompt: lumaCore,
    negativePrompt: negativeString,
    fullString: `${lumaCore}${path ? '' : ` --trajectory "${moveDetails.label}"`} --duration ${requestedDurationSec}s`,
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
  const minimaxPrompt = `${assetPromptText}${enrichedConcept}. Framed as a ${shotTypeLabel} on ${plan.lensFocalLength.value} at ${plan.aperture.value} (${depthText}). ${path ?? `${narrative} with ${motionInfo.label}`}. ${opticsAndLighting}${directionClause}.${continuityText}`;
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
  const comfyPositive = `${assetPromptText}${enrichedConcept}, ${shotTypeLabel}, ${path ?? moveDetails.label}, ${opticsAndLighting}${directionClause}${continuityText ? `, ${continuityText}` : ''}`;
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
  const voiceDirection = plan.treatment.feel ? `Feel: ${plan.treatment.feel}.` : '';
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
