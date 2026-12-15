import { z } from 'zod';

export interface ProjectHandles {
  headSec: number;
  tailSec: number;
}

export const projectHandlesSchema = z.object({
  headSec: z.number().finite().min(0),
  tailSec: z.number().finite().min(0),
}).strict();

export const DEFAULT_PROJECT_HANDLES: ProjectHandles = {
  headSec: 0.5,
  tailSec: 0.5,
};

export function resolveProjectHandles(handles?: Partial<ProjectHandles>): ProjectHandles {
  return {
    headSec: typeof handles?.headSec === 'number' && Number.isFinite(handles.headSec) && handles.headSec >= 0
      ? handles.headSec
      : DEFAULT_PROJECT_HANDLES.headSec,
    tailSec: typeof handles?.tailSec === 'number' && Number.isFinite(handles.tailSec) && handles.tailSec >= 0
      ? handles.tailSec
      : DEFAULT_PROJECT_HANDLES.tailSec,
  };
}

export type DurationRule =
  | { kind: 'list'; values: readonly number[] }
  | { kind: 'range'; min: number; max: number; step?: number };

export interface PlanGenerationTimingInput {
  cutSec: number;
  handles: ProjectHandles;
  rule: DurationRule;
  fps?: number;
}

export type PlanGenerationTimingResult =
  | {
      ok: true;
      generateSec: number;
      headSec: number;
      tailSec: number;
      trim: { inSec: number; outSec: number };
      warnings: string[];
    }
  | {
      ok: false;
      error: string;
      warnings: string[];
    };

export const actionMarkSchema = z.object({
  id: z.string().min(1),
  label: z.string().trim().min(1).max(200),
  atSec: z.number().finite().min(0),
}).strict();
export type ActionMark = z.infer<typeof actionMarkSchema>;

export const generatedActionMarkSchema = z.object({
  id: z.string().min(1),
  label: z.string().trim().min(1).max(200),
  atSec: z.number().finite().min(0),
  atGeneratedSec: z.number().finite().min(0),
}).strict();
export type GeneratedActionMark = z.infer<typeof generatedActionMarkSchema>;

export const actionAlignmentSchema = z.object({
  markId: z.string().min(1),
  takeSec: z.number().finite().min(0),
}).strict();
export type ActionAlignment = z.infer<typeof actionAlignmentSchema>;

/** Longest clip the duration rule can produce. */
export function maxRuleDuration(rule: DurationRule): number {
  return rule.kind === 'list' ? Math.max(...rule.values) : rule.max;
}

/** Shortest clip the duration rule can produce. */
export function minRuleDuration(rule: DurationRule): number {
  return rule.kind === 'list' ? Math.min(...rule.values) : rule.min;
}

/** Smallest allowed duration that covers `neededSec`; the largest allowed one when none does. */
export function pickRuleDuration(rule: DurationRule, neededSec: number): { value: number; clamped: 'max' | 'min' | undefined } {
  if (rule.kind === 'list') {
    const sorted = [...rule.values].sort((a, b) => a - b);
    const fit = sorted.find(value => value >= neededSec - 1e-9);
    return fit !== undefined ? { value: fit, clamped: undefined } : { value: sorted[sorted.length - 1]!, clamped: 'max' };
  }
  const step = rule.step ?? 1;
  const stepped = rule.min + Math.ceil((Math.max(neededSec, rule.min) - rule.min) / step - 1e-9) * step;
  if (stepped > rule.max + 1e-9) return { value: rule.max, clamped: 'max' };
  return { value: Number(stepped.toFixed(3)), clamped: undefined };
}

function quantiseSec(sec: number, fps?: number, mode: 'round' | 'floor' = 'round'): number {
  const clamped = Math.max(0, sec);
  if (!fps || !Number.isFinite(fps) || fps <= 0) return Number(clamped.toFixed(3));
  const rawFrames = clamped * fps;
  const frames = mode === 'floor' ? Math.floor(rawFrames + 1e-9) : Math.round(rawFrames);
  return Number((frames / fps).toFixed(3));
}

/**
 * Single timing authority for video generation:
 * - Frame-quantises cut and handles when `fps` is available.
 * - Fails if provider max < cut (never shortens the cut).
 * - Shrinks tail handle first, then head handle, with a warning if provider max cannot fit handles.
 * - Sends any provider rounding or minimum-duration surplus to the tail.
 */
export function planGenerationTiming(input: PlanGenerationTimingInput): PlanGenerationTimingResult {
  const warnings: string[] = [];
  if (!Number.isFinite(input.cutSec) || input.cutSec <= 0) {
    return { ok: false, error: 'Cut duration must be greater than 0s.', warnings };
  }
  const fps = input.fps && Number.isFinite(input.fps) && input.fps > 0 ? input.fps : undefined;
  const cutSec = Math.max(0.001, quantiseSec(input.cutSec, fps));
  const reqHead = quantiseSec(Math.max(0, input.handles.headSec), fps);
  const reqTail = quantiseSec(Math.max(0, input.handles.tailSec), fps);

  const providerMax = maxRuleDuration(input.rule);
  if (providerMax < cutSec - 1e-9) {
    return {
      ok: false,
      error: `Provider maximum (${providerMax}s) is shorter than the cut (${cutSec}s).`,
      warnings,
    };
  }

  const availableHandles = Math.max(0, Number((providerMax - cutSec).toFixed(3)));
  let headSec = reqHead;
  let tailSec = reqTail;

  if (reqHead + reqTail > availableHandles + 1e-9) {
    // Shrink tail first, then head.
    headSec = quantiseSec(Math.min(reqHead, availableHandles), fps, 'floor');
    tailSec = quantiseSec(Math.max(0, availableHandles - headSec), fps, 'floor');
    warnings.push(
      `Handles shrunk from ${reqHead}s/${reqTail}s to ${headSec}s/${tailSec}s to fit the ${providerMax}s provider maximum.`,
    );
  }

  const needed = Number((cutSec + headSec + tailSec).toFixed(3));
  const picked = pickRuleDuration(input.rule, needed);
  const generateSec = picked.value;
  const trimIn = headSec;
  const trimOut = Number((headSec + cutSec).toFixed(3));
  const finalTail = Math.max(0, Number((generateSec - trimOut).toFixed(3)));

  return {
    ok: true,
    generateSec,
    headSec,
    tailSec: finalTail,
    trim: { inSec: trimIn, outSec: trimOut },
    warnings,
  };
}

export function sortActionMarks<T extends { atSec: number; id: string }>(marks: readonly T[]): T[] {
  return [...marks].sort((a, b) => (a.atSec - b.atSec) || a.id.localeCompare(b.id));
}

export function invalidActionMarks(marks: readonly ActionMark[] | undefined, durationSec: number): ActionMark[] {
  if (!marks?.length) return [];
  return marks.filter(mark => !Number.isFinite(mark.atSec) || mark.atSec < 0 || mark.atSec > durationSec + 1e-9);
}

export function resolveGeneratedActionMarks(
  marks: readonly ActionMark[] | undefined,
  headSec: number,
): GeneratedActionMark[] {
  if (!marks?.length) return [];
  return sortActionMarks(marks).map(mark => ({
    id: mark.id,
    label: mark.label,
    atSec: Number(mark.atSec.toFixed(3)),
    atGeneratedSec: Number((mark.atSec + headSec).toFixed(3)),
  }));
}

export function formatActionMarkPromptLine(mark: { label: string; atSec: number }): string {
  const clean = mark.label.trim().replace(/[.!?]+$/, '');
  return `At ${mark.atSec.toFixed(2)} s: ${clean}.`;
}

export interface AlignedSourceStartInput {
  actionAlignment?: ActionAlignment;
  actionMarks?: ReadonlyArray<{ id: string; atSec?: number; atGeneratedSec?: number }>;
}

export interface AlignedSourceStartResult {
  sourceStartSec: number;
  residualSec: number;
  aligned: boolean;
}

/**
 * Computes the placement's `sourceStartSec` when a take has an `actionAlignment` ({ markId, takeSec }).
 * Since the cut starts at generated time `head`, `sourceStartSec = takeSec - mark.atSec`,
 * clamped to `[0, max(0, mediaSec - placementSec)]`. `residualSec = unclamped - sourceStartSec`.
 */
export function alignedSourceStart(
  take: AlignedSourceStartInput | undefined,
  placementFrames: number,
  fps: number,
  mediaSec: number,
): AlignedSourceStartResult {
  const alignment = take?.actionAlignment;
  if (!alignment || !take?.actionMarks?.length) {
    return { sourceStartSec: 0, residualSec: 0, aligned: false };
  }
  const mark = take.actionMarks.find(entry => entry.id === alignment.markId);
  if (!mark) {
    return { sourceStartSec: 0, residualSec: 0, aligned: false };
  }
  const markAtSec = typeof mark.atSec === 'number' && Number.isFinite(mark.atSec)
    ? mark.atSec
    : (typeof mark.atGeneratedSec === 'number' && Number.isFinite(mark.atGeneratedSec) ? mark.atGeneratedSec : 0);
  const placementSec = fps > 0 && placementFrames > 0 ? placementFrames / fps : 0;
  const maxStart = Math.max(0, mediaSec - placementSec);
  const unclamped = alignment.takeSec - markAtSec;
  const clamped = Math.max(0, Math.min(maxStart, unclamped));
  const sourceStartSec = Number(clamped.toFixed(4));
  const residualSec = Number((unclamped - sourceStartSec).toFixed(4));
  return { sourceStartSec, residualSec, aligned: true };
}
