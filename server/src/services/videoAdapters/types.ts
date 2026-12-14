// Video provider adapters: pure request builders. Nothing here touches the network.
//
// IMPORTANT: parameter names and limits below are best-known values and are UNVERIFIED. Check each against the
// provider's official API documentation (not third-party wrappers) before the first live call. Every adapter file
// repeats this warning next to the names it uses.
import type { ShotBundle } from '../../domain/shotBundle.js';
import type { SpecMove } from '../../domain/shotSpec.js';

export type AdapterId = 'higgsfield' | 'kling' | 'veo' | 'comfyui';

export type DurationRule =
  | { kind: 'list'; values: readonly number[] }
  | { kind: 'range'; min: number; max: number; step?: number };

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
}

export interface VideoAdapter {
  id: AdapterId;
  label: string;
  capabilities: AdapterCapabilities;
  render(bundle: ShotBundle, options?: Record<string, unknown>): AdapterRendering;
}

/** Smallest allowed duration that covers `neededSec`; the largest allowed one (with a note) when none does. */
export function pickDuration(rule: DurationRule, neededSec: number): { value: number; clamped: 'max' | 'min' | undefined } {
  if (rule.kind === 'list') {
    const sorted = [...rule.values].sort((a, b) => a - b);
    const fit = sorted.find(value => value >= neededSec - 1e-9);
    return fit !== undefined ? { value: fit, clamped: undefined } : { value: sorted[sorted.length - 1]!, clamped: 'max' };
  }
  const step = rule.step ?? 1;
  const stepped = rule.min + Math.ceil((Math.max(neededSec, rule.min) - rule.min) / step - 1e-9) * step;
  if (stepped > rule.max) return { value: rule.max, clamped: 'max' };
  return { value: Number(stepped.toFixed(3)), clamped: undefined };
}

export function describeDurations(rule: DurationRule): string {
  return rule.kind === 'list' ? rule.values.join('/') + 's' : `${rule.min}-${rule.max}s`;
}

/** Longest clip the adapter can produce. */
export function maxDuration(rule: DurationRule): number {
  return rule.kind === 'list' ? Math.max(...rule.values) : rule.max;
}

export function minDuration(rule: DurationRule): number {
  return rule.kind === 'list' ? Math.min(...rule.values) : rule.min;
}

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

/** Shared handling for the parts every adapter treats the same: the duration pick and the trim window. */
export function planDuration(capabilities: AdapterCapabilities, bundle: ShotBundle) {
  const cut = bundle.motion.trim.outSec - bundle.motion.trim.inSec;
  const { value, clamped } = pickDuration(capabilities.durations, cut);
  const degraded: AdapterNote[] = [];
  let trim = { ...bundle.motion.trim };
  if (clamped === 'max') {
    trim = { inSec: Math.min(trim.inSec, Math.max(0, value - 0.04)), outSec: value };
    degraded.push({ field: 'motion.trim', reason: `${capabilities.label} generates at most ${value}s but the cut needs ${Number(cut.toFixed(3))}s; the cut is shortened to ${value}s` });
  } else if (value > cut + 1e-6) {
    // Spare generated time becomes handles on both sides, not only a tail: editorial needs lead-in
    // frames to cut on action. Head handle is half the slack, at most 0.5s; an explicit trim is kept.
    if (trim.inSec === 0) {
      const head = Math.min(0.5, (value - cut) / 2);
      trim = { inSec: Number(head.toFixed(3)), outSec: Number((head + cut).toFixed(3)) };
    }
    degraded.push({ field: 'motion.generateDurationSec', reason: `${capabilities.label} allows ${describeDurations(capabilities.durations)}; it generates ${value}s and the cut keeps ${Number(trim.inSec.toFixed(3))}s to ${Number(trim.outSec.toFixed(3))}s` });
  }
  return { generateDurationSec: value, trim, degraded };
}

export function dropReferences(capabilities: AdapterCapabilities, bundle: ShotBundle) {
  const dropped: AdapterNote[] = [];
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
