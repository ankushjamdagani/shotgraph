import { lensProjection } from './cameraPackage.js';
// Panel spec: the typed, normalised form of a shot plan's camera intent, plus the pure diagram drawn from it.
// Pure and dependency-free (the client imports this file): no node APIs, no AI.
import { z } from 'zod';
import { SHOT_SIZES, SHOT_TYPES, shotFraming, type SeenFrom, type ShotType, type StoryboardShotSize, type ShotPlan } from './storyboard.js';
import { isHandheldMovement, parseRehearsalMove } from './rehearsalIntent.js';

export const SPEC_SHOT_SIZES = SHOT_SIZES;
export type SpecShotSize = StoryboardShotSize;

export const SPEC_MOVES = [
  'static', 'push_in', 'pull_out', 'pan_left', 'pan_right', 'tilt_up', 'tilt_down', 'tracking',
  'crane_up', 'crane_down', 'handheld', 'whip_pan', 'crash_zoom',
  'chase', 'orbit', 'dolly_zoom',
] as const;
export type SpecMove = (typeof SPEC_MOVES)[number];

/**
 * Look in screen terms. "L->R" is a gaze travelling from screen-left to screen-right: the subject looks toward
 * screen-right. "R->L": the subject looks toward screen-left.
 */
export const SPEC_TRAVELS = ['L->R', 'R->L', 'toward_camera', 'away_from_camera'] as const;
export type SpecTravel = (typeof SPEC_TRAVELS)[number];
export const SPEC_LOOKS = ['L->R', 'R->L', 'to_camera', 'up', 'down'] as const;
export type SpecLook = (typeof SPEC_LOOKS)[number];

export const SPEC_TRANSITIONS = ['cut', 'match_cut', 'j_cut', 'l_cut', 'dissolve', 'whip_pan'] as const;
export type SpecTransition = (typeof SPEC_TRANSITIONS)[number];

export const shotSpecSchema = z.object({
  projection: z.enum(['rectilinear', 'fisheye']),
  viewpoint: z.enum(['standard', 'pov', 'ots']).optional(),
  viewpointSubject: z.string().optional(),
  shotSize: z.enum(SPEC_SHOT_SIZES).optional(),
  lensMm: z.number().positive().optional(),
  /** Explicit f-stop from the panel, e.g. "f/2.8". Absent when the panel does not name one. */
  aperture: z.string().optional(),
  movement: z.enum(SPEC_MOVES),
  travel: z.enum(SPEC_TRAVELS).optional(),
  lookTarget: z.string().trim().max(160).optional(),
  look: z.enum(SPEC_LOOKS).optional(),
  durationSec: z.number().positive().optional(),
  transition: z.enum(SPEC_TRANSITIONS).optional(),
  action: z.string(),
  notes: z.string(),
  /** Panel fields that were present but could not be understood. */
  unparsed: z.array(z.string()),
}).strict();
export type ShotSpec = z.infer<typeof shotSpecSchema>;

const sizePatterns: [RegExp, SpecShotSize][] = [
  [/^(ews|extreme[ _-]?wide|extreme[ _-]?long|establishing|ls ?x)/, 'EWS'],
  [/^(ecu|xcu|extreme[ _-]?close|big[ _-]?close)/, 'ECU'],
  [/^(mcu|medium[ _-]?close)/, 'MCU'],
  [/^(insert|detail|macro|cutaway)/, 'Insert'],
  [/^(ws|wide|long|full)/, 'WS'],
  [/^(cu|close)/, 'CU'],
  [/^(ms|medium|mid|two[ _-]?shot)/, 'MS'],
];

export function parseShotSize(value: string | undefined | null): SpecShotSize | undefined {
  const key = value?.toLowerCase().replace(/^(?:\s*)(ots|pov|over[ _-]?the[ _-]?shoulder|point[ _-]?of[ _-]?view)\b[\s,:-]*/, '').trim();
  if (!key) return undefined;
  return sizePatterns.find(([pattern]) => pattern.test(key))?.[1];
}

/** Where the shot is seen from in loose film terms ("over the shoulder", "POV", "through their eyes"). */
export function parseSeenFrom(...texts: (string | undefined | null)[]): SeenFrom | undefined {
  const text = texts.filter(Boolean).join(' ');
  if (/\b(shoulder|ots|over[ _-]?the[ _-]?shoulder)\b/i.test(text)) return 'shoulder';
  if (/\b(eyes|pov|point[ _-]?of[ _-]?view|through (?:their|his|her) eyes)\b/i.test(text)) return 'eyes';
  return undefined;
}

/** A shot size from loose film terms ("two shot", "medium close-up", "EWS"). */
export function parseShotType(...texts: (string | undefined | null)[]): ShotType | undefined {
  const exact = texts.find((text) => (SHOT_TYPES as readonly string[]).includes(text?.trim() ?? '')) as ShotType | undefined;
  if (exact) return exact;
  for (const value of texts) {
    const size = parseShotSize(value);
    if (size) return size;
  }
  return undefined;
}

/** Size and viewpoint parsed apart from free text ("over the shoulder close-up" -> CU + shoulder). */
export function parseShotFraming(...texts: (string | undefined | null)[]): { shotType?: ShotType; seenFrom?: SeenFrom } {
  const shotType = parseShotType(...texts);
  const seenFrom = parseSeenFrom(...texts);
  return { ...(shotType ? { shotType } : {}), ...(seenFrom ? { seenFrom } : {}) };
}

export function parseLensMm(value: string | undefined | null): number | undefined {
  const mm = Number(value?.match(/(\d+(?:\.\d+)?)\s*mm/i)?.[1]);
  return Number.isFinite(mm) && mm > 0 ? mm : undefined;
}

export function parseAperture(...texts: (string | undefined | null)[]): string | undefined {
  for (const text of texts) {
    const stop = text?.match(/\bf\s*\/?\s*(\d+(?:\.\d+)?)\b/i)?.[1];
    if (stop && Number(stop) > 0) return `f/${Number(stop)}`;
  }
  return undefined;
}

/** Lens-appropriate aperture when the spec does not name one: wide (<=24mm) f/5.6, normal f/2.8, tele (>=85mm) f/2. */
export function defaultApertureForLens(lensMm: number | undefined): string {
  if (lensMm !== undefined && lensMm <= 24) return 'f/5.6';
  if (lensMm !== undefined && lensMm >= 85) return 'f/2';
  return 'f/2.8';
}

export function isStillTravel(value?: string) {
  return /^(still|stationary|static|none)$/i.test(value?.trim() ?? '');
}

export function parseTravel(value?: string | null): SpecTravel | undefined {
  const text = value?.toLowerCase().replace(/_/g, ' ');
  if (!text) return undefined;
  if (/\baway\b/.test(text)) return 'away_from_camera';
  if (/\b(towards?|to|at) (the )?(camera|lens)\b/.test(text)) return 'toward_camera';
  const direction = parseLook(text);
  if (direction === 'L->R' || direction === 'R->L') return direction;
  if (/\bright\b/.test(text)) return 'L->R';
  if (/\bleft\b/.test(text)) return 'R->L';
  return undefined;
}

export function travelMeaning(travel: SpecTravel): string {
  return { 'L->R': 'moves screen-right', 'R->L': 'moves screen-left',
    toward_camera: 'moves toward the camera', away_from_camera: 'moves away from the camera' }[travel];
}

export function parseLook(value: string | undefined | null): SpecLook | undefined {
  const text = value?.trim().toLowerCase().replace(/_/g, ' ').replace(/screen-/g, 'screen ').replace(/[→➔➜⟶]/g, '->').replace(/\s+/g, ' ');
  if (!text) return undefined;
  if (/\b(l|left)\s*(->|-|to)\s*(r|right)\b/.test(text)) return 'L->R';
  if (/\b(r|right)\s*(->|-|to)\s*(l|left)\b/.test(text)) return 'R->L';
  if (text === 'right') return 'L->R';
  if (text === 'left') return 'R->L';
  if (/\b(to|at|into|toward|towards)\s+(the\s+)?(camera|lens)\b|\bdirect\b|\bfourth wall\b|\bcamera\b/.test(text)) return 'to_camera';
  if (/\b(screen|frame|looks?|looking|gazes?|glances?)\s+(to the |toward |towards )?right\b/.test(text)) return 'L->R';
  if (/\b(screen|frame|looks?|looking|gazes?|glances?)\s+(to the |toward |towards )?left\b/.test(text)) return 'R->L';
  if (/\b(up|upward|upwards|skyward|above)\b/.test(text)) return 'up';
  if (/\b(down|downward|downwards|below)\b/.test(text)) return 'down';
  return undefined;
}

const transitionPatterns: [RegExp, SpecTransition][] = [
  [/match/, 'match_cut'],
  [/\bj[- ]?cut\b/, 'j_cut'],
  [/\bl[- ]?cut\b/, 'l_cut'],
  [/dissolve|cross[- ]?fade/, 'dissolve'],
  [/whip/, 'whip_pan'],
  [/^cut$|hard cut/, 'cut'],
];

export function parseTransition(value: string | undefined | null): SpecTransition | undefined {
  const text = value?.trim().toLowerCase();
  if (!text) return undefined;
  return transitionPatterns.find(([pattern]) => pattern.test(text))?.[1];
}

function specMove(movement: string | undefined | null): SpecMove {
  if (isHandheldMovement(movement ?? undefined)) return 'handheld';
  const move = parseRehearsalMove(movement ?? undefined);
  return move === 'drone_dive' ? 'crane_down' : move;
}

type PanelSpecInput = Pick<ShotPlan, 'action' | 'notes' | 'shotType' | 'seenFrom' | 'lens' | 'movement' | 'look' | 'lookTarget' | 'travel' | 'duration' | 'transition'>;

/**
 * Normalises a panel into a ShotSpec. `fallback` fills fields the panel leaves empty (a Previs card's own lens or
 * aperture); a panel value always wins.
 */
export function shotSpecFromPanel(
  panel: Partial<PanelSpecInput>,
  fallback: { lens?: string; aperture?: string; viewpointSubject?: string } = {},
): ShotSpec {
  const unparsed: string[] = [];
  const { shotSize, viewpoint } = shotFraming(panel.shotType, panel.seenFrom);
  const lensText = panel.lens?.trim() || fallback.lens;
  const lensMm = parseLensMm(lensText);
  if (panel.lens?.trim() && lensMm === undefined && lensProjection(lensText) !== 'fisheye') unparsed.push('lens');
  const travel = parseTravel(panel.travel);
  const look = parseLook(panel.look);
  if (panel.look?.trim() && !look) unparsed.push('look');
  if (panel.travel?.trim() && !isStillTravel(panel.travel) && !travel) unparsed.push('travel');
  const transition = parseTransition(panel.transition);
  if (panel.transition?.trim() && !transition) unparsed.push('transition');
  const aperture = parseAperture(panel.lens, panel.notes) ?? parseAperture(fallback.aperture, fallback.lens);
  return {
    projection: lensProjection(lensText),
    viewpoint,
    ...(fallback.viewpointSubject ? { viewpointSubject: fallback.viewpointSubject } : {}),
    ...(shotSize ? { shotSize } : {}),
    ...(lensMm !== undefined ? { lensMm } : {}),
    ...(aperture ? { aperture } : {}),
    movement: specMove(panel.movement),
    ...(travel ? { travel } : {}),
    ...(panel.lookTarget?.trim() ? { lookTarget: panel.lookTarget.trim() } : {}),
    ...(look ? { look } : {}),
    ...(panel.duration ? { durationSec: panel.duration } : {}),
    ...(transition ? { transition } : {}),
    action: panel.action ?? '',
    notes: panel.notes ?? '',
    unparsed,
  };
}

/** The aperture a camera should use: the spec's own, else the lens-appropriate default. */
export function specAperture(spec: Pick<ShotSpec, 'aperture' | 'lensMm'>): string {
  return spec.aperture ?? defaultApertureForLens(spec.lensMm);
}

/** Insert and ECU frame one thing; a static one has no need of a rehearsal (keyframe can come from spec + assets). */
export function singleSubjectSize(size: SpecShotSize | undefined): boolean {
  return size === 'Insert' || size === 'ECU';
}
export function canSkipPrevis(spec: Pick<ShotSpec, 'shotSize' | 'movement'>): boolean {
  return singleSubjectSize(spec.shotSize) && spec.movement === 'static';
}

/** Follow the shot spec until someone explicitly requests or skips the camera. */
export const needsNoCamera = (plan: ShotPlan) => plan.noCamera ?? canSkipPrevis(shotSpecFromPanel(plan));

// ---- Camera side / look convention --------------------------------------------------------------------------
//
// The previs camera orbits its first subject at `side`, measured from the subject's own facing (facingDeg 0 faces +Z,
// 90 faces +X; see PREVIS_SIDE_ANGLES). Working the camera basis through (camera at yaw θ from the subject, camera
// right vector (cosθ, 0, -sinθ)) gives, for a subject looking along its own facing:
//   side 'left' | 'front_three_quarter_left' | 'rear_three_quarter_left' -> the subject looks toward SCREEN-RIGHT
//   side 'right' | 'front_three_quarter' | 'rear_three_quarter'     -> the subject looks toward SCREEN-LEFT
//   side 'front'                                  -> the subject looks into the lens
//   side 'rear'                                   -> the subject looks away from the lens
// Look therefore maps: L->R => 'left' (or a left three-quarter); R->L => 'right' (or a right three-quarter); to_camera => 'front'.
// up/down constrain the camera angle, not the side.

export type PrevisSideName = 'front' | 'rear' | 'left' | 'right' | 'front_three_quarter' | 'rear_three_quarter' | 'front_three_quarter_left' | 'rear_three_quarter_left';

export const LOOK_SIDES: Record<'L->R' | 'R->L' | 'to_camera', readonly PrevisSideName[]> = {
  'L->R': ['left', 'front_three_quarter_left', 'rear_three_quarter_left'],
  'R->L': ['right', 'front_three_quarter', 'rear_three_quarter'],
  to_camera: ['front', 'front_three_quarter', 'front_three_quarter_left'],
};

/** Keeps `current` when it already satisfies the look; otherwise the nearest side that does. */
export function sideForLook(look: SpecLook | undefined, current: PrevisSideName): PrevisSideName {
  if (!look || look === 'up' || look === 'down') return current;
  const allowed = LOOK_SIDES[look];
  if (allowed.includes(current)) return current;
  if (look === 'L->R') {
    return current === 'front' || current === 'front_three_quarter' ? 'front_three_quarter_left'
      : current === 'rear' || current === 'rear_three_quarter' ? 'rear_three_quarter_left'
      : 'left';
  }
  if (look === 'to_camera') return 'front';
  return current === 'front' || current === 'front_three_quarter_left' ? 'front_three_quarter'
    : current === 'rear' || current === 'rear_three_quarter_left' ? 'rear_three_quarter'
    : 'right';
}

export function lookMeaning(look: SpecLook): string {
  switch (look) {
    case 'L->R': return 'the subject looks toward screen-right';
    case 'R->L': return 'the subject looks toward screen-left';
    case 'to_camera': return 'the subject looks into the lens';
    case 'up': return 'the subject looks up';
    case 'down': return 'the subject looks down';
  }
}

// ---- Framing by shot size --------------------------------------------------------------------------------------

/**
 * Fraction of the frame height the framed subject's full height spans (above 1 means cropped). People and animals
 * are framed by body part, so close sizes crop them hard; other subjects (props, vehicles, buildings) stay whole
 * until the very tight sizes.
 */
const PERSON_FILL: Partial<Record<SpecShotSize, number>> = {
  EWS: 0.1, WS: 0.4, MS: 1.8, MCU: 2.6, CU: 4.2, ECU: 9, Insert: 0.8,
};
const OBJECT_FILL: Partial<Record<SpecShotSize, number>> = {
  EWS: 0.1, WS: 0.35, MS: 0.8, MCU: 1.2, CU: 1.8, ECU: 3.5, Insert: 0.8,
};

export function expectedFill(size: SpecShotSize | undefined, kind: string | undefined): number | undefined {
  if (!size) return undefined;
  const person = kind === 'actor' || kind === 'bird';
  return (person ? PERSON_FILL : OBJECT_FILL)[size];
}

/** What a shot size is called on screen. */
export const SIZE_WORDS: Record<ShotType, string> = {
  EWS: 'Very wide', WS: 'Wide', MS: 'Medium', MCU: 'Chest up', CU: 'Close-up', ECU: 'Very close', Insert: 'Detail',
};

/** What a viewpoint is called on screen. */
export const SEEN_FROM_WORDS: Record<'straight' | SeenFrom, string> = {
  straight: 'Straight on', shoulder: 'Over the shoulder', eyes: 'Through their eyes',
};

// ---- Diagram -------------------------------------------------------------------------------------------------

export interface DiagramSubject {
  name: string;
  kind?: string;
}

const INK = '#e8e8ea';
const FIGURE = '#7d8491';
const FRAME_FILL = '#1c1d22';
const ACCENT = '#ffb020';
/** Told apart by order: the lead first. */
const FIGURES = ['#a8462f', '#31608f', '#80702f', '#5f4d91'];

function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[character]!);
}

export function diagramRatio(aspectRatio: string | undefined): number {
  const match = aspectRatio?.trim().match(/^(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)/);
  const ratio = match ? Number(match[1]) / Number(match[2]) : 16 / 9;
  return Number.isFinite(ratio) && ratio > 0.2 && ratio < 6 ? ratio : 16 / 9;
}

/** Full-height figure as a multiple of frame height, per shot size (people framing). */
const FIGURE_HEIGHT: Record<SpecShotSize, number> = {
  EWS: 0.1, WS: 0.4, MS: 1.8, MCU: 2.6, CU: 4.2, ECU: 9, Insert: 0.5,
};
/** Head-centre height as a fraction of frame height, for sizes that crop the body. */
const HEAD_LINE: Partial<Record<SpecShotSize, number>> = { MS: 0.28, MCU: 0.3, CU: 0.4, ECU: 0.5 };

const n = (value: number) => String(Math.round(value * 100) / 100);

function figure(index: number, cx: number, height: number, frameTop: number, frameHeight: number, size: SpecShotSize | undefined, colour = FIGURE) {
  // Proportions: head radius 7% of figure height, shoulders 28% wide, body down to the feet.
  const headR = height * 0.07;
  const feetY = frameTop + frameHeight * 0.9;
  const headY = size && HEAD_LINE[size] !== undefined
    ? frameTop + frameHeight * HEAD_LINE[size]!
    : feetY - height * 0.93;
  const shoulderY = headY + headR * 1.6;
  const half = height * 0.14;
  const bodyBottom = feetY;
  const body = `M ${n(cx - half)} ${n(shoulderY + half * 0.4)} Q ${n(cx - half)} ${n(shoulderY)} ${n(cx - half * 0.5)} ${n(shoulderY)} L ${n(cx + half * 0.5)} ${n(shoulderY)} Q ${n(cx + half)} ${n(shoulderY)} ${n(cx + half)} ${n(shoulderY + half * 0.4)} L ${n(cx + half * 0.7)} ${n(bodyBottom)} L ${n(cx - half * 0.7)} ${n(bodyBottom)} Z`;
  return `<g data-role="subject" data-index="${index}" data-fig-height="${n(height / frameHeight)}" data-head-radius="${n(headR)}" fill="${colour}">`
    + `<circle cx="${n(cx)}" cy="${n(headY)}" r="${n(headR)}"/><path d="${body}"/></g>`;
}

function insertObject(index: number, cx: number, frameTop: number, frameHeight: number) {
  const side = frameHeight * 0.5;
  return `<g data-role="subject" data-index="${index}" data-kind="insert" data-fig-height="0.5" fill="${FIGURE}">`
    + `<rect x="${n(cx - side / 2)}" y="${n(frameTop + frameHeight * 0.25)}" width="${n(side)}" height="${n(side)}" rx="${n(side * 0.12)}"/></g>`;
}

const arrow = (x1: number, y1: number, x2: number, y2: number, extra = '') =>
  `<line x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}" marker-end="url(#arrowhead)" ${extra}/>`;

function cameraGlyph(move: SpecMove, x: number, y: number, w: number, h: number) {
  const cx = x + w / 2;
  const cy = y + h / 2;
  const stroke = `stroke="${ACCENT}" stroke-width="${n(Math.max(2, h * 0.012))}" fill="none"`;
  const body = (() => {
    switch (move) {
      case 'static':
        return '';
      case 'push_in':
      case 'crash_zoom':
        return [[x, y], [x + w, y], [x, y + h], [x + w, y + h]].map(([px, py]) =>
          arrow(px! + (cx - px!) * 0.1, py! + (cy - py!) * 0.1, px! + (cx - px!) * (move === 'crash_zoom' ? 0.6 : 0.45), py! + (cy - py!) * (move === 'crash_zoom' ? 0.6 : 0.45))).join('');
      case 'pull_out':
        return [[x, y], [x + w, y], [x, y + h], [x + w, y + h]].map(([px, py]) =>
          arrow(px! + (cx - px!) * 0.45, py! + (cy - py!) * 0.45, px! + (cx - px!) * 0.1, py! + (cy - py!) * 0.1)).join('');
      case 'dolly_zoom':
        return [[x, y], [x + w, y], [x, y + h], [x + w, y + h]].map(([px, py]) =>
          arrow(px! + (cx - px!) * 0.1, py! + (cy - py!) * 0.1, px! + (cx - px!) * 0.4, py! + (cy - py!) * 0.4)).join('')
          + arrow(cx - w * 0.05, cy, cx - w * 0.12, cy) + arrow(cx + w * 0.05, cy, cx + w * 0.12, cy);
      case 'pan_left':
        return arrow(cx + w * 0.2, y + h * 0.9, cx - w * 0.2, y + h * 0.9);
      case 'pan_right':
        return arrow(cx - w * 0.2, y + h * 0.9, cx + w * 0.2, y + h * 0.9);
      case 'whip_pan':
        return arrow(cx - w * 0.3, y + h * 0.9, cx + w * 0.3, y + h * 0.9)
          + [0.84, 0.9, 0.96].map(f => `<line x1="${n(cx - w * 0.36)}" y1="${n(y + h * f)}" x2="${n(cx - w * 0.2)}" y2="${n(y + h * f)}"/>`).join('');
      case 'tilt_down':
        return arrow(x + w * 0.94, cy - h * 0.2, x + w * 0.94, cy + h * 0.2);
      case 'tilt_up':
        return arrow(x + w * 0.94, cy + h * 0.2, x + w * 0.94, cy - h * 0.2);
      case 'tracking':
      case 'chase':
        return arrow(cx - w * 0.25, y + h * 0.9, cx + w * 0.25, y + h * 0.9)
          + `<circle cx="${n(cx - w * 0.28)}" cy="${n(y + h * 0.9)}" r="${n(h * 0.02)}" fill="${ACCENT}"/>`
          + (move === 'chase' ? [0.84, 0.96].map(f => `<line x1="${n(cx - w * 0.4)}" y1="${n(y + h * f)}" x2="${n(cx - w * 0.3)}" y2="${n(y + h * f)}"/>`).join('') : '');
      case 'crane_up':
      case 'crane_down':
        return `<path d="M ${n(x + w * 0.9)} ${n(y + h * (move === 'crane_up' ? 0.85 : 0.3))} Q ${n(x + w * 0.96)} ${n(y + h * 0.6)} ${n(x + w * 0.9)} ${n(y + h * (move === 'crane_up' ? 0.3 : 0.85))}" marker-end="url(#arrowhead)" ${stroke}/>`;
      case 'handheld':
        return `<path d="M ${n(cx - w * 0.15)} ${n(y + h * 0.9)} l ${n(w * 0.03)} ${n(-h * 0.04)} l ${n(w * 0.03)} ${n(h * 0.08)} l ${n(w * 0.03)} ${n(-h * 0.08)} l ${n(w * 0.03)} ${n(h * 0.08)} l ${n(w * 0.03)} ${n(-h * 0.04)}" ${stroke}/>`;
      case 'orbit':
        return `<path d="M ${n(cx - w * 0.2)} ${n(y + h * 0.88)} A ${n(w * 0.2)} ${n(h * 0.08)} 0 0 0 ${n(cx + w * 0.2)} ${n(y + h * 0.88)}" marker-end="url(#arrowhead)" ${stroke}/>`;
    }
  })();
  return `<g data-role="camera-move" data-move="${move}" stroke="${ACCENT}" fill="none" stroke-width="${n(Math.max(2, h * 0.012))}">${body}</g>`;
}

/**
 * Deterministic diagram of a panel spec: the frame at its aspect ratio, silhouettes with their names scaled to the
 * shot size, the place, an arrow for the camera move, a look arrow and the duration. Same inputs, same bytes. No AI.
 */
export function renderDiagramSvg(spec: ShotSpec, aspectRatio: string | undefined, subjects: DiagramSubject[] = [], where?: string): string {
  const ratio = diagramRatio(aspectRatio);
  const frameH = 360;
  const frameW = Math.round(frameH * ratio);
  const fx = 1;
  const fy = 1;
  const width = frameW + 2;
  const height = frameH + 2;
  const size = spec.shotSize;
  const figureHeightFraction = size ? FIGURE_HEIGHT[size] : 0.4;
  const single = singleSubjectSize(size) || spec.viewpoint === 'pov';
  const count = size === 'Insert' || size === 'ECU' ? 1 : Math.max(1, Math.min(subjects.length || 1, figureHeightFraction > 2 ? 2 : 4));
  const shown = subjects.slice(0, count);
  const colour = (index: number) => shown[index]?.kind === 'actor' ? FIGURES[index % FIGURES.length] : FIGURE;

  const parts: string[] = [];
  parts.push(`<defs><marker id="arrowhead" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto"><path d="M 0 0 L 8 4 L 0 8 z" fill="${ACCENT}"/></marker>`
    + `<clipPath id="frame-clip"><rect x="${fx}" y="${fy}" width="${frameW}" height="${frameH}"/></clipPath></defs>`);
  parts.push(`<rect data-role="frame" data-aspect="${n(ratio)}" x="${fx}" y="${fy}" width="${frameW}" height="${frameH}" fill="${FRAME_FILL}" stroke="${INK}" stroke-opacity="0.5" stroke-width="2"/>`);
  // The floor, where a shot is wide enough to show one.
  if (!size || size === 'WS' || size === 'EWS') parts.push(`<line x1="${fx}" y1="${n(fy + frameH * 0.82)}" x2="${fx + frameW}" y2="${n(fy + frameH * 0.82)}" stroke="${INK}" stroke-opacity="0.35"/>`);
  // Rule-of-thirds guides.
  parts.push(`<g stroke="${INK}" stroke-opacity="0.15" stroke-width="1">`
    + [1, 2].map(i => `<line x1="${n(fx + (frameW * i) / 3)}" y1="${fy}" x2="${n(fx + (frameW * i) / 3)}" y2="${fy + frameH}"/><line x1="${fx}" y1="${n(fy + (frameH * i) / 3)}" x2="${fx + frameW}" y2="${n(fy + (frameH * i) / 3)}"/>`).join('')
    + '</g>');

  const subjectXs = Array.from({ length: count }, (_, index) => fx + (frameW * (index + 1)) / (count + 1));
  const shapes: string[] = [];
  if (size === 'Insert') shapes.push(insertObject(0, subjectXs[0]!, fy, frameH));
  else if (spec.viewpoint === 'ots') {
    // Foreground shoulder, background subject.
    shapes.push(`<g data-role="subject" data-index="0" data-kind="foreground-shoulder" data-fig-height="1.3" fill="#3a3d45"><ellipse cx="${n(fx + frameW * 0.18)}" cy="${n(fy + frameH * 0.95)}" rx="${n(frameW * 0.2)}" ry="${n(frameH * 0.5)}"/><circle cx="${n(fx + frameW * 0.1)}" cy="${n(fy + frameH * 0.38)}" r="${n(frameH * 0.12)}"/></g>`);
    shapes.push(figure(1, fx + frameW * 0.68, frameH * figureHeightFraction, fy, frameH, size, colour(1)));
  } else if (spec.viewpoint === 'pov') {
    shapes.push(figure(0, subjectXs[0]!, frameH * figureHeightFraction, fy, frameH, size, colour(0)));
    shapes.push(`<g data-role="pov-marker" stroke="${INK}" stroke-opacity="0.5" fill="none"><circle cx="${n(fx + frameW / 2)}" cy="${n(fy + frameH / 2)}" r="${n(frameH * 0.06)}"/><line x1="${n(fx + frameW / 2 - frameH * 0.1)}" y1="${n(fy + frameH / 2)}" x2="${n(fx + frameW / 2 + frameH * 0.1)}" y2="${n(fy + frameH / 2)}"/></g>`);
  } else {
    subjectXs.forEach((x, index) => shapes.push(figure(index, x, frameH * figureHeightFraction, fy, frameH, size, colour(index))));
  }
  parts.push(`<g data-role="subjects" clip-path="url(#frame-clip)">${shapes.join('')}</g>`);

  // Look: from the first head, in the direction the subject looks.
  if (spec.look && !(single && size === 'Insert')) {
    const headX = subjectXs[0]!;
    const headY = size && HEAD_LINE[size] !== undefined ? fy + frameH * HEAD_LINE[size]! : fy + frameH * 0.9 - frameH * figureHeightFraction * 0.93;
    const y = Math.min(fy + frameH * 0.85, Math.max(fy + frameH * 0.1, headY));
    const reach = frameW * 0.16;
    const look = (() => {
      switch (spec.look) {
        case 'L->R': return arrow(headX + 12, y, headX + 12 + reach, y);
        case 'R->L': return arrow(headX - 12, y, headX - 12 - reach, y);
        case 'up': return arrow(headX, y - 12, headX, y - 12 - reach * 0.7);
        case 'down': return arrow(headX, y + 12, headX, y + 12 + reach * 0.7);
        case 'to_camera': return `<circle cx="${n(headX)}" cy="${n(y)}" r="14" fill="none"/><circle cx="${n(headX)}" cy="${n(y)}" r="5" fill="${ACCENT}"/>`;
        default: return '';
      }
    })();
    parts.push(`<g data-role="look" data-direction="${spec.look}" stroke="${ACCENT}" stroke-dasharray="6 4" stroke-width="2.5">${look}</g>`);
  }

  parts.push(cameraGlyph(spec.movement, fx, fy, frameW, frameH));

  const label = [size ? SIZE_WORDS[size] : 'No size yet', spec.viewpoint === 'pov' ? SEEN_FROM_WORDS.eyes : spec.viewpoint === 'ots' ? SEEN_FROM_WORDS.shoulder : undefined, spec.viewpointSubject, spec.lensMm ? `${spec.lensMm}mm` : undefined, spec.aperture].filter(Boolean).join(' · ');
  const text = (role: string, x: number, y: number, words: string, extra = '') =>
    `<text data-role="${role}" x="${n(x)}" y="${n(y)}" font-family="ui-sans-serif, system-ui, sans-serif" font-size="15" fill="${INK}" ${extra}>${escapeXml(words)}</text>`;
  parts.push(text('shot-size', fx + 14, fy + 26, label, 'font-weight="600"'));
  const move = `${spec.movement === 'static' ? 'still' : spec.movement.replace(/_/g, ' ')}${spec.transition ? ` → ${spec.transition.replace(/_/g, ' ')}` : ''}`;
  parts.push(text('move-label', fx + 14, fy + 47, move, 'fill-opacity="0.7"'));
  parts.push(text('duration', fx + frameW - 14, fy + 47, spec.durationSec ? `${n(spec.durationSec)}s` : '—', 'text-anchor="end" fill-opacity="0.7"'));
  // A portrait frame has no room for two texts on one line.
  if (where) parts.push(frameW < 480 ? text('where', fx + 14, fy + 68, where, 'fill-opacity="0.7"') : text('where', fx + frameW - 14, fy + 26, where, 'text-anchor="end" fill-opacity="0.7"'));
  const nameXs = spec.viewpoint === 'ots' ? [fx + frameW * 0.18, fx + frameW * 0.68] : subjectXs;
  shown.forEach(({ name }, index) => {
    if (nameXs[index] !== undefined) parts.push(text('subject-name', nameXs[index], fy + frameH - 12, name, `text-anchor="middle" font-weight="600" stroke="${FRAME_FILL}" stroke-width="4" paint-order="stroke"`));
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" data-shot-size="${size ?? ''}" data-subject-count="${count}">${parts.join('')}</svg>`;
}
