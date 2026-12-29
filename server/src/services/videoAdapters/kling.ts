import { moveDirection } from '../../domain/rehearsalIntent.js';
import type { ShotBundle } from '../../domain/shotBundle.js';
import {
  composePrompt, dropReferences, exclusionsHit, planDuration,
  type AdapterNote, type AdapterRendering, type VideoAdapter,
} from './types.js';
import { KLING_CAPABILITIES } from './capabilities.js';


const STRENGTH = { subtle: 3, moderate: 5, strong: 8 } as const;

function cameraControl(preset: string, bundle: ShotBundle) {
  const strength = STRENGTH[bundle.motion.camera.intensity ?? 'moderate'];
  const { move, direction: fallback } = bundle.motion.camera;
  const direction = move === 'path' ? undefined : moveDirection(move) ?? fallback;
  const sign = direction === 'left' || direction === 'down' || direction === 'out' || direction === 'counterclockwise' ? -1 : 1;
  const config = { horizontal: 0, vertical: 0, pan: 0, tilt: 0, roll: 0, zoom: 0 } as Record<string, number>;
  switch (preset) {
    case 'zoom_in': config.zoom = strength; break;
    case 'zoom_out': config.zoom = -strength; break;
    case 'horizontal': config.horizontal = sign * strength; break;
    case 'vertical': config.vertical = sign * strength; break;
    default: config[preset] = sign * strength;
  }
  return { type: 'simple', config };
}

// UNVERIFIED — check official docs: request field names below are best-known guesses for the Kling image-to-video API (model_name, image, image_tail, prompt, negative_prompt, duration, cfg_scale, mode, camera_control, element_list).
export const klingAdapter: VideoAdapter = {
  id: 'kling',
  label: KLING_CAPABILITIES.label,
  capabilities: KLING_CAPABILITIES,
  render(bundle): AdapterRendering {
    const capabilities = KLING_CAPABILITIES;
    const dropped: AdapterNote[] = [];
    const degraded: AdapterNote[] = [];
    const references = dropReferences(capabilities, bundle);
    dropped.push(...references.dropped);

    const hits = exclusionsHit(capabilities, bundle, references.kept.length);
    const presetName = bundle.motion.camera.move === 'path' ? undefined : capabilities.cameraPresets[bundle.motion.camera.move];
    const presetBlocked = hits.some(hit => hit.drops === 'cameraPreset');
    const usePreset = Boolean(presetName) && !bundle.motion.camera.locked && !presetBlocked;
    if (presetName && !bundle.motion.camera.locked && presetBlocked) {
      dropped.push({ field: 'motion.camera', reason: hits.find(hit => hit.drops === 'cameraPreset')!.reason + `; the ${bundle.motion.camera.move.replace(/_/g, ' ')} stays in the prompt only` });
    } else if (!presetName && !bundle.motion.camera.locked) {
      degraded.push({ field: 'motion.camera', reason: `Kling has no preset for ${bundle.motion.camera.move.replace(/_/g, ' ')}; described in the prompt only` });
    }

    const duration = planDuration(capabilities, bundle);
    if (duration.error) dropped.push({ field: 'motion.cutDurationSec', reason: duration.error });
    degraded.push(...duration.degraded);
    const composed = composePrompt(bundle, capabilities.promptCharBudget);
    degraded.push(...composed.degraded);

    if (bundle.controls.seed !== undefined) dropped.push({ field: 'controls.seed', reason: 'Kling image-to-video takes no seed' });
    if (bundle.audio) dropped.push({ field: 'audio', reason: 'Kling renders silent video; dialogue is not sent' });
    if (bundle.controls.variations > 1) dropped.push({ field: 'controls.variations', reason: 'one request produces one video; submit it again for more variations' });

    const request: Record<string, unknown> = {
      model_name: 'kling-v2-1',
      mode: 'pro',
      image: bundle.images.startFrame.url,
      ...(bundle.images.endFrame ? { image_tail: bundle.images.endFrame.url } : {}),
      prompt: composed.prompt,
      negative_prompt: bundle.text.negative,
      duration: String(duration.generateDurationSec),
      cfg_scale: bundle.controls.motionStrength !== undefined ? Number(bundle.controls.motionStrength.toFixed(2)) : 0.5,
      aspect_ratio: bundle.motion.aspectRatio,
      ...(usePreset ? { camera_control: cameraControl(presetName!, bundle) } : {}),
      ...(references.kept.length ? { element_list: references.kept.map(reference => ({ image_url: reference.url, name: reference.name, role: reference.role })) } : {}),
    };
    return {
      adapterId: 'kling', request, prompt: composed.prompt, negativePrompt: bundle.text.negative,
      dropped, degraded, generateDurationSec: duration.generateDurationSec, trim: duration.trim,
      ...(duration.actionMarks ? { actionMarks: duration.actionMarks } : {}),
      ...(duration.error ? { error: duration.error } : {}),
    };
  },
};
