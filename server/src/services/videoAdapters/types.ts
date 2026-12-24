// Video provider adapters: pure request builders. Nothing here touches the network.
//
// IMPORTANT: parameter names and limits below are best-known values and are UNVERIFIED. Check each against the
// provider's official API documentation (not third-party wrappers) before the first live call. Every adapter file
// repeats this warning next to the names it uses.
import type { ShotBundle } from '../../domain/shotBundle.js';
import type { SpecMove } from '../../domain/shotSpec.js';
import {
  maxRuleDuration, pickRuleDuration, planGenerationTiming, resolveGeneratedActionMarks,
  type DurationRule, type GeneratedActionMark,
} from '../../domain/generationTiming.js';

export type { DurationRule };

export type AdapterId = 'higgsfield' | 'kling' | 'veo' | 'comfyui';

export interface AdapterExclusion {
  /** The bundle feature that is in use... */
  when: 'startFrame' | 'endFrame' | 'references';
  /** ...and the feature the provider then refuses. */
  drops: 'cameraPreset' | 'references' | 'endFrame';
  reason: string;
}

export interface AdapterCapabilities {
  id: AdapterId;
  label: string;
  startFrame: boolean;
  endFrame: boolean;
  motionReference: boolean;
  maxReferences: number;
  /** Camera move to the provider's preset name. A move without an entry is described in the prompt instead. */
  cameraPresets: Partial<Record<SpecMove, string>>;
  durations: DurationRule;
  /** Prompt budget in characters. */
  promptCharBudget: number;
  negativePrompt: boolean;
  seed: boolean;
  /** Models that voice dialogue from the prompt (Veo 3). */
  audio: boolean;
  exclusions: readonly AdapterExclusion[];
}

export interface AdapterNote {
  field: string;
  reason: string;
}

export interface AdapterRendering {
  adapterId: AdapterId;
  /** The exact request body, with project-relative media paths where the provider takes uploads or URLs. */
  request: Record<string, unknown>;
  /** The final prompt text as sent. */
  prompt: string;
  negativePrompt?: string;
  /** Bundle fields that did not make it into the request at all. */
  dropped: AdapterNote[];
  /** Fields that were sent, but weakened (truncated prompt, clamped duration, move left to the prompt). */
  degraded: AdapterNote[];
  /** Length the request asks the model for: the smallest allowed length that covers the cut. */
  generateDurationSec: number;
  /** The kept window of the generated clip. */
  trim: { inSec: number; outSec: number };
  /** Action marks resolved to generated clip time (atSec + effective head). */
  actionMarks?: GeneratedActionMark[];
  /** Present when the provider cannot satisfy the bundle (e.g. provider max < cut). */
  error?: string;
}

export interface VideoAdapter {
  id: AdapterId;
  label: string;
  capabilities: AdapterCapabilities;
  render(bundle: ShotBundle, options?: Record<string, unknown>): AdapterRendering;
}

export const pickDuration = pickRuleDuration;

export function describeDurations(rule: DurationRule): string {
  return rule.kind === 'list' ? rule.values.join('/') + 's' : `${rule.min}-${rule.max}s`;
}

/** Longest clip the adapter can produce. */
export const maxDuration = maxRuleDuration;

const SECTION_ORDER = ['subject', 'action', 'camera', 'environment', 'style'] as const;
/** Cut from the back first: style and environment go before the action and camera that the model must follow. */
const SECTION_DROP_ORDER = ['style', 'environment', 'subject', 'camera', 'action'] as const;

/** Joins the prompt sections within `budget` characters, dropping or shortening the least important first. */
export function composePrompt(
  bundle: ShotBundle,
  budget: number,
  options: { omit?: readonly (typeof SECTION_ORDER[number])[]; dialogue?: string } = {},
): { prompt: string; degraded: AdapterNote[] } {
  const degraded: AdapterNote[] = [];
  const sections = { ...bundle.text.sections } as Record<typeof SECTION_ORDER[number], string>;
  for (const key of options.omit ?? []) sections[key] = '';
  const sentence = (text: string) => (/[.!?…"]$/.test(text) ? text : `${text}.`);
  const join = () => [...SECTION_ORDER.map(key => sections[key]).filter(Boolean), options.dialogue].filter((text): text is string => Boolean(text)).map(sentence).join(' ');
  for (const key of SECTION_DROP_ORDER) {
    const total = join().length;
    if (total <= budget) break;
    const over = total - budget;
    const text = sections[key];
    if (!text) continue;
    if (text.length > over + 24) {
      sections[key] = `${text.slice(0, text.length - over - 1).trimEnd()}…`;
      degraded.push({ field: `text.sections.${key}`, reason: `shortened to fit the ${budget}-character prompt budget` });
    } else {
      sections[key] = '';
      degraded.push({ field: `text.sections.${key}`, reason: `dropped to fit the ${budget}-character prompt budget` });
    }
  }
  return { prompt: join(), degraded };
}

/** Which features the bundle is using, for exclusion checks. */
export function bundleFeatures(bundle: ShotBundle, referencesKept: number) {
  return { startFrame: true, endFrame: Boolean(bundle.images.endFrame), references: referencesKept > 0 };
}

export function exclusionsHit(capabilities: AdapterCapabilities, bundle: ShotBundle, referencesKept: number) {
  const used = bundleFeatures(bundle, referencesKept);
  return capabilities.exclusions.filter(exclusion => used[exclusion.when]);
}

/** Shared handling for the parts every adapter treats the same: the duration pick, handles, and the trim window. */
export function planDuration(capabilities: AdapterCapabilities, bundle: ShotBundle) {
  const cutSec = bundle.motion.cutDurationSec;
  const planned = planGenerationTiming({
    cutSec,
    handles: bundle.motion.handles.requested,
    rule: capabilities.durations,
    fps: bundle.motion.fps,
  });
  if (!planned.ok) {
    return {
      generateDurationSec: maxDuration(capabilities.durations),
      trim: { ...bundle.motion.trim },
      headSec: bundle.motion.handles.effective.headSec,
      tailSec: bundle.motion.handles.effective.tailSec,
      actionMarks: bundle.motion.actionMarks,
      degraded: [] as AdapterNote[],
      error: planned.error,
    };
  }
  const degraded: AdapterNote[] = planned.warnings.map(reason => ({ field: 'motion.handles', reason }));
  if (
    Math.abs(planned.generateSec - bundle.motion.generateDurationSec) > 1e-6 ||
    Math.abs(planned.trim.inSec - bundle.motion.trim.inSec) > 1e-6 ||
    Math.abs(planned.trim.outSec - bundle.motion.trim.outSec) > 1e-6
  ) {
    degraded.push({
      field: 'motion.generateDurationSec',
      reason: `${capabilities.label} allows ${describeDurations(capabilities.durations)}; it generates ${planned.generateSec}s and the cut keeps ${planned.trim.inSec}s to ${planned.trim.outSec}s`,
    });
  }
  const actionMarks = bundle.motion.actionMarks?.length
    ? resolveGeneratedActionMarks(bundle.motion.actionMarks, planned.headSec)
    : undefined;
  return {
    generateDurationSec: planned.generateSec,
    trim: planned.trim,
    headSec: planned.headSec,
    tailSec: planned.tailSec,
    actionMarks,
    degraded,
    error: undefined as string | undefined,
  };
}

export function dropReferences(capabilities: AdapterCapabilities, bundle: ShotBundle) {
  const dropped: AdapterNote[] = [];
  if (bundle.motion.reference && !capabilities.motionReference) {
    dropped.push({
      field: 'motion.reference',
      reason: `${capabilities.label} cannot follow a move clip in this request; the move is described in words only`,
    });
  }
  const kept = bundle.images.references.slice(0, capabilities.maxReferences);
  for (const [index, reference] of bundle.images.references.entries()) {
    if (index >= capabilities.maxReferences) {
      dropped.push({
        field: `images.references[${index}]`,
        reason: capabilities.maxReferences === 0
          ? `${capabilities.label} takes no reference images beyond the start and end frames (${reference.name})`
          : `${capabilities.label} accepts ${capabilities.maxReferences} reference image${capabilities.maxReferences === 1 ? '' : 's'}; ${reference.name} is over the limit`,
      });
    }
  }
  return { kept, dropped };
}
