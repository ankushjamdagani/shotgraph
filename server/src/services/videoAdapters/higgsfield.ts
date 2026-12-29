import {
  composePrompt, dropReferences, exclusionsHit, planDuration,
  type AdapterNote, type AdapterRendering, type VideoAdapter,
} from './types.js';
import { HIGGSFIELD_CAPABILITIES } from './capabilities.js';


// UNVERIFIED — check official docs: request field names below are best-known guesses for the Higgsfield image-to-video API (image_url, end_image_url, motion_id preset, prompt, seed, duration).
export const higgsfieldAdapter: VideoAdapter = {
  id: 'higgsfield',
  label: HIGGSFIELD_CAPABILITIES.label,
  capabilities: HIGGSFIELD_CAPABILITIES,
  render(bundle): AdapterRendering {
    const capabilities = HIGGSFIELD_CAPABILITIES;
    const dropped: AdapterNote[] = [];
    const degraded: AdapterNote[] = [];
    const references = dropReferences(capabilities, bundle);
    dropped.push(...references.dropped);

    const hits = exclusionsHit(capabilities, bundle, references.kept.length);
    const motionId = bundle.motion.camera.move === 'path' ? undefined : capabilities.cameraPresets[bundle.motion.camera.move];
    const presetBlocked = hits.some(hit => hit.drops === 'cameraPreset');
    const usePreset = Boolean(motionId) && !bundle.motion.camera.locked && !presetBlocked;
    if (motionId && !bundle.motion.camera.locked && presetBlocked) {
      dropped.push({ field: 'motion.camera', reason: hits.find(hit => hit.drops === 'cameraPreset')!.reason + `; the ${bundle.motion.camera.move.replace(/_/g, ' ')} stays in the prompt only` });
    } else if (!motionId && !bundle.motion.camera.locked) {
      degraded.push({ field: 'motion.camera', reason: `Higgsfield has no preset for ${bundle.motion.camera.move.replace(/_/g, ' ')}; described in the prompt only` });
    }

    const duration = planDuration(capabilities, bundle);
    if (duration.error) dropped.push({ field: 'motion.cutDurationSec', reason: duration.error });
    degraded.push(...duration.degraded);
    const composed = composePrompt(bundle, capabilities.promptCharBudget);
    degraded.push(...composed.degraded);

    if (bundle.text.negative) dropped.push({ field: 'text.negative', reason: 'Higgsfield takes no negative prompt' });
    if (bundle.audio) dropped.push({ field: 'audio', reason: 'Higgsfield renders silent video; dialogue is not sent' });
    if (bundle.controls.variations > 1) dropped.push({ field: 'controls.variations', reason: 'one request produces one video; submit it again for more variations' });

    const request: Record<string, unknown> = {
      image_url: bundle.images.startFrame.url,
      ...(bundle.images.endFrame ? { end_image_url: bundle.images.endFrame.url } : {}),
      prompt: composed.prompt,
      duration: duration.generateDurationSec,
      aspect_ratio: bundle.motion.aspectRatio,
      ...(usePreset ? { motion_id: motionId, ...(bundle.controls.motionStrength !== undefined ? { motion_strength: bundle.controls.motionStrength } : {}) } : {}),
      ...(bundle.controls.seed !== undefined ? { seed: bundle.controls.seed } : {}),
    };
    return {
      adapterId: 'higgsfield', request, prompt: composed.prompt, dropped, degraded,
      generateDurationSec: duration.generateDurationSec, trim: duration.trim,
      ...(duration.actionMarks ? { actionMarks: duration.actionMarks } : {}),
      ...(duration.error ? { error: duration.error } : {}),
    };
  },
};
