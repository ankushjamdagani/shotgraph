import { asksFor } from './proseIntent.js';

export const RENDER_STYLES = [
  'photographic',
  'stylized_3d',
  '2d_illustrated',
  'stop_motion',
  'mixed',
] as const;

export type RenderStyle = (typeof RENDER_STYLES)[number];

export const STOP_MOTION_RE = /\b(?:stop[-\s]?motion|claymation)\b/i;
export const STYLIZED_3D_RE = /\b(?:3d\s+animat\w*|pixar|stylised\s+3d|stylized\s+3d|cg\s+animated)\b/i;
export const ILLUSTRATED_2D_RE = /\b(?:anime|cel[-\s]?shad\w*|2d|illustrat\w*|hand[-\s]?drawn|cartoon)\b/i;
const PHOTOGRAPHIC_RE = /\b(?:live[-\s]?action|photo[-\s]?real(?:istic|ism)?|photograph(?:ic|y)|documentary|(?:35|16)\s?mm|naturalistic|chiaroscuro|neon\s*&\s*haze|studio\s+digital|monochrome\s+silver)\b/i;
const MIXED_MEDIA_RE = /\bmixed[-\s]?media\b/i;

/** The render style the words name outright. */
export function explicitRenderStyle(source: string): RenderStyle | undefined {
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
