import { asksFor } from './proseIntent.js';

export const RENDER_STYLES = [
  'photographic',
  'stylized_3d',
  '2d_illustrated',
  'stop_motion',
  'mixed',
] as const;

export type RenderStyle = (typeof RENDER_STYLES)[number];

export interface DerivedTreatment {
  renderStyle: RenderStyle;
  lightingMood?: string;
}

export interface StyleAllowsIntent {
  mode?: string;
  styleText?: string;
  guardOverrides?: {
    allowStylizedAnimation?: boolean;
    allowTextOverlays?: boolean;
    allowSurrealFloating?: boolean;
    allowNonStandardAnatomy?: boolean;
  };
}

export interface StylePermissions {
  stylizedAnimation: boolean;
  textOverlays: boolean;
  surrealFloating: boolean;
  nonStandardAnatomy: boolean;
}

const STOP_MOTION_RE = /\b(?:stop[-\s]?motion|claymation)\b/i;
const STYLIZED_3D_RE = /\b(?:3d\s+animat\w*|pixar|stylised\s+3d|stylized\s+3d|cg\s+animated)\b/i;
const ILLUSTRATED_2D_RE = /\b(?:anime|cel[-\s]?shad\w*|2d|illustrat\w*|hand[-\s]?drawn|cartoon)\b/i;
const PHOTOGRAPHIC_RE = /\b(?:live[-\s]?action|photo[-\s]?real(?:istic|ism)?|photograph(?:ic|y)|documentary|(?:35|16)\s?mm|naturalistic|chiaroscuro|neon\s*&\s*haze|studio\s+digital|monochrome\s+silver)\b/i;
const GENERIC_ANIMATION_RE = /\b(?:animated|animation)\b/i;
const MIXED_MEDIA_RE = /\bmixed[-\s]?media\b/i;

const TEXT_OVERLAY_RE = /\b(?:title\s+card|subtitle|caption|kinetic\s+text|on[-\s]?screen\s+text|text\s+overlay)\b/i;
const SURREAL_RE = /\b(?:floating|levitat\w*|zero[-\s]?gravity|surreal|dream)\b/i;
const NON_STANDARD_ANATOMY_RE = /\b(?:prosthetic|amputee|missing\s+limb|nonhuman|alien|creature|robot)\b/i;

function deriveLightingMood(text: string): string | undefined {
  if (!text.trim()) return undefined;
  if (asksFor(text, /\b(?:noir|chiaroscuro|hard\s+shadow|low[-\s]?key)\b/i)) {
    return 'High-Contrast Noir';
  }
  if (asksFor(text, /\b(?:golden\s+hour|sunset|sunrise|warm\s+dawn|amber\s+light)\b/i)) {
    return 'Warm Morning Dawn';
  }
  if (asksFor(text, /\b(?:neon|cyberpunk|nocturnal|moonlight|nighttime)\b/i)) {
    return 'Moody Nocturnal Neon';
  }
  if (asksFor(text, /\b(?:overcast|nordic|diffused\s+daylight|soft\s+daylight)\b/i)) {
    return 'Overcast Nordic Daylight';
  }
  if (asksFor(text, /\b(?:bright\s+studio|high[-\s]?key|vibrant\s+studio|clean\s+studio)\b/i)) {
    return 'Bright Studio Key';
  }
  if (asksFor(text, /\b(?:candlelight|tungsten|warm\s+interior|intimate)\b/i)) {
    return 'Warm Tungsten Practical';
  }
  return undefined;
}

export function treatmentText(look?: string, mood?: string, customMood?: string): string {
  return [look, mood, customMood].filter((text): text is string => Boolean(text?.trim())).join('\n');
}

function explicitRenderStyle(source: string): RenderStyle | undefined {
  const hasStopMotion = asksFor(source, STOP_MOTION_RE);
  const has3d = asksFor(source, STYLIZED_3D_RE);
  const has2d = asksFor(source, ILLUSTRATED_2D_RE);
  const hasMixed = asksFor(source, MIXED_MEDIA_RE);

  const matchCount = [hasStopMotion, has3d, has2d].filter(Boolean).length;

  if (hasMixed || matchCount > 1) return 'mixed';
  if (hasStopMotion) return 'stop_motion';
  if (has3d) return 'stylized_3d';
  if (has2d) return '2d_illustrated';
  if (asksFor(source, PHOTOGRAPHIC_RE)) return 'photographic';
  return undefined;
}

/** Classify Look and mood text, using the project mode when the text leaves the medium open. */
export function deriveTreatment(text: string, intent?: { mode?: string }): DerivedTreatment {
  const source = text?.trim() || '';
  const look = source.split('\n', 1)[0];
  const renderStyle = explicitRenderStyle(look) ?? explicitRenderStyle(source) ??
    (asksFor(source, GENERIC_ANIMATION_RE) || intent?.mode === 'animation' ? 'stylized_3d' : 'photographic');

  const lightingMood = deriveLightingMood(source);
  return lightingMood ? { renderStyle, lightingMood } : { renderStyle };
}

/**
 * Maps a derived renderStyle and look text to an existing preset id in DEFAULT_STYLE_PRESETS.
 */
export function presetForTreatment(renderStyle: RenderStyle, text: string): string {
  const source = text || '';
  if (renderStyle === 'stylized_3d') {
    return 'hyper_clean';
  }
  if (renderStyle === '2d_illustrated') {
    if (asksFor(source, /\b(?:editorial|ink|watercolor|paper|sketch)\b/i)) {
      return 'editorial_grain';
    }
    return 'pop_bold';
  }
  if (renderStyle === 'stop_motion') {
    return 'analog_16mm';
  }
  if (renderStyle === 'mixed') {
    return 'kinetic_type';
  }

  // photographic
  if (asksFor(source, /\b(?:noir|chiaroscuro|monochrome|black\s+and\s+white)\b/i)) {
    return 'cinema_noir';
  }
  if (asksFor(source, /\b(?:16mm|celluloid|analog|kodak|film\s+stock|halation)\b/i)) {
    return 'analog_16mm';
  }
  if (asksFor(source, /\b(?:editorial|grain|magazine|paper|serif)\b/i)) {
    return 'editorial_grain';
  }
  if (asksFor(source, /\b(?:clean|minimal|tech|clinical|nordic|studio)\b/i)) {
    return 'hyper_clean';
  }
  if (asksFor(source, /\b(?:kinetic|bold|creator|punch|typography)\b/i)) {
    return 'kinetic_type';
  }
  if (asksFor(source, /\b(?:pop|vibrant|neon)\b/i)) {
    return 'pop_bold';
  }
  return 'naturalist_doc';
}

/**
 * Single source of truth for style permissions used by both creativePlan and skillAssetGenerator.
 * Checks explicit guardOverrides and tokens.imageTreatment.renderStyle first, then prose rules.
 */
export function styleAllows(
  tokens: Record<string, any> | undefined,
  intent?: StyleAllowsIntent,
): StylePermissions {
  const mode = intent?.mode ?? 'narrative_film';
  const styleText = intent?.styleText ?? '';
  const overrides = intent?.guardOverrides;
  const renderStyle = tokens?.imageTreatment?.renderStyle as RenderStyle | undefined;

  let stylizedAnimation: boolean;
  if (typeof overrides?.allowStylizedAnimation === 'boolean') {
    stylizedAnimation = overrides.allowStylizedAnimation;
  } else if (
    renderStyle === 'stylized_3d' ||
    renderStyle === '2d_illustrated' ||
    renderStyle === 'stop_motion' ||
    renderStyle === 'mixed'
  ) {
    stylizedAnimation = true;
  } else if (renderStyle === 'photographic') {
    stylizedAnimation = false;
  } else {
    stylizedAnimation =
      mode === 'animation' ||
      asksFor(styleText, STOP_MOTION_RE) ||
      asksFor(styleText, STYLIZED_3D_RE) ||
      asksFor(styleText, ILLUSTRATED_2D_RE) ||
      asksFor(styleText, GENERIC_ANIMATION_RE);
  }

  const textOverlays = Boolean(
    overrides?.allowTextOverlays ||
      mode === 'motion_graphics' ||
      mode === 'commercial' ||
      asksFor(styleText, TEXT_OVERLAY_RE),
  );

  const surrealFloating = Boolean(
    overrides?.allowSurrealFloating ||
      mode === 'experimental' ||
      asksFor(styleText, SURREAL_RE),
  );

  const nonStandardAnatomy = Boolean(
    overrides?.allowNonStandardAnatomy ||
      mode === 'animation' ||
      asksFor(styleText, NON_STANDARD_ANATOMY_RE),
  );

  return {
    stylizedAnimation,
    textOverlays,
    surrealFloating,
    nonStandardAnatomy,
  };
}

/**
 * Computes a stable short hash of resolved style tokens for staleness detection.
 */
export function computeStyleHash(tokens: Record<string, any> | undefined): string {
  if (!tokens) return '';
  const payload = JSON.stringify({
    archetype: tokens.archetype ?? '',
    palette: tokens.palette ?? null,
    imageTreatment: tokens.imageTreatment ?? null,
    cinematography: tokens.cinematography ?? null,
    negativeConstraints: Array.isArray(tokens.negativeConstraints)
      ? [...tokens.negativeConstraints].sort()
      : [],
  });
  let hash = 0xcbf29ce484222325n;
  for (const byte of new TextEncoder().encode(payload)) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n);
  }
  return `st_${hash.toString(16).padStart(16, '0')}`;
}
