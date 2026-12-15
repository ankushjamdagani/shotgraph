import { rationalFrameRate } from '../../domain/timebase.js';
import { imageDimensionsForAspect } from '../comfyWorkflows.js';
import type { ShotBundle } from '../../domain/shotBundle.js';
import {
  composePrompt, planDuration,
  type AdapterNote, type AdapterRendering, type VideoAdapter,
} from './types.js';
import { COMFYUI_CAPABILITIES } from './capabilities.js';

/** The workflow parameter bindings that exist today (see `parameterBindings` in comfyWorkflows.ts). */
export const COMFY_BINDINGS = ['prompt', 'negativePrompt', 'reference', 'seed', 'width', 'height', 'frames', 'fps', 'durationSec'] as const;
export type ComfyBinding = (typeof COMFY_BINDINGS)[number];


// Binding names are the workflow bindings in comfyWorkflows.ts (workflowSchema), not a provider API.
export function renderComfyUI(bundle: ShotBundle, options: { bound?: readonly ComfyBinding[]; workflowId?: string } = {}): AdapterRendering {
  const capabilities = COMFYUI_CAPABILITIES;
  const bound = new Set<ComfyBinding>(options.bound ?? COMFY_BINDINGS);
  const dropped: AdapterNote[] = [];
  const degraded: AdapterNote[] = [];

  if (bundle.images.endFrame) dropped.push({ field: 'images.endFrame', reason: 'ComfyUI workflows bind a single reference image; the end frame is not sent' });
  for (const [index, reference] of bundle.images.references.entries()) {
    dropped.push({ field: `images.references[${index}]`, reason: `ComfyUI workflows take one reference image (the start frame); ${reference.name} is not sent` });
  }
  if (!bundle.motion.camera.locked && bundle.motion.camera.move !== 'static') {
    degraded.push({ field: 'motion.camera', reason: `ComfyUI has no camera presets; the ${bundle.motion.camera.move.replace(/_/g, ' ')} is described in the prompt only` });
  }
  if (bundle.audio) dropped.push({ field: 'audio', reason: 'ComfyUI video workflows render silent video; dialogue is not sent' });
  if (bundle.controls.variations > 1) dropped.push({ field: 'controls.variations', reason: 'one workflow run produces one video; run it again for more variations' });

  const duration = planDuration(capabilities, bundle);
  if (duration.error) dropped.push({ field: 'motion.cutDurationSec', reason: duration.error });
  degraded.push(...duration.degraded);
  const composed = composePrompt(bundle, capabilities.promptCharBudget);
  degraded.push(...composed.degraded);

  const dimensions = imageDimensionsForAspect(bundle.motion.aspectRatio);
  const frames = Math.max(1, Math.round(duration.generateDurationSec * rationalFrameRate(bundle.motion.fps).exactFps));
  const values: Record<ComfyBinding, unknown> = {
    prompt: composed.prompt,
    negativePrompt: bundle.text.negative,
    reference: bundle.images.startFrame.url,
    seed: bundle.controls.seed,
    width: dimensions?.width,
    height: dimensions?.height,
    frames,
    fps: bundle.motion.fps,
    durationSec: duration.generateDurationSec,
  };
  const bindings: Record<string, unknown> = {};
  for (const name of COMFY_BINDINGS) {
    if (values[name] === undefined) continue;
    if (!bound.has(name)) {
      // A missing prompt or reference binding makes the workflow unusable; the others only lose control.
      dropped.push({ field: bindingField(name), reason: `${name} is not bound by this workflow; its node keeps the static default` });
      continue;
    }
    bindings[name] = values[name];
  }
  return {
    adapterId: 'comfyui',
    request: { ...(options.workflowId ? { workflowId: options.workflowId } : {}), bindings },
    prompt: composed.prompt,
    negativePrompt: bound.has('negativePrompt') ? bundle.text.negative : undefined,
    dropped, degraded, generateDurationSec: duration.generateDurationSec, trim: duration.trim,
    ...(duration.actionMarks ? { actionMarks: duration.actionMarks } : {}),
    ...(duration.error ? { error: duration.error } : {}),
  };
}

function bindingField(name: ComfyBinding): string {
  switch (name) {
    case 'prompt': return 'text.sections';
    case 'negativePrompt': return 'text.negative';
    case 'reference': return 'images.startFrame';
    case 'seed': return 'controls.seed';
    case 'width': case 'height': return 'motion.aspectRatio';
    case 'frames': case 'durationSec': return 'motion.generateDurationSec';
    case 'fps': return 'motion.fps';
  }
}

export const comfyuiAdapter: VideoAdapter = {
  id: 'comfyui',
  label: COMFYUI_CAPABILITIES.label,
  capabilities: COMFYUI_CAPABILITIES,
  render: (bundle, options) => renderComfyUI(bundle, options as Parameters<typeof renderComfyUI>[1]),
};
