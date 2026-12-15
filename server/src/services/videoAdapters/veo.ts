import {
  composePrompt, dropReferences, exclusionsHit, planDuration,
  type AdapterNote, type AdapterRendering, type VideoAdapter,
} from './types.js';
import { VEO_CAPABILITIES } from './capabilities.js';


// UNVERIFIED — check official docs: request field names below are best-known guesses for the Gemini API Veo endpoint (instances[].prompt/image/lastFrame/referenceImages, parameters.aspectRatio/durationSeconds/negativePrompt/seed/personGeneration).
export const veoAdapter: VideoAdapter = {
  id: 'veo',
  label: VEO_CAPABILITIES.label,
  capabilities: VEO_CAPABILITIES,
  render(bundle): AdapterRendering {
    const capabilities = VEO_CAPABILITIES;
    const dropped: AdapterNote[] = [];
    const degraded: AdapterNote[] = [];
    let references = dropReferences(capabilities, bundle);
    dropped.push(...references.dropped);
    const hits = exclusionsHit(capabilities, bundle, references.kept.length);
    if (hits.some(hit => hit.drops === 'references')) {
      for (const [index, reference] of references.kept.entries()) {
        dropped.push({ field: `images.references[${index}]`, reason: `${hits.find(hit => hit.drops === 'references')!.reason} (${reference.name}); the identity is carried by the start frame` });
      }
      references = { kept: [], dropped: references.dropped };
    }

    if (!bundle.motion.camera.locked && bundle.motion.camera.move !== 'static') {
      degraded.push({ field: 'motion.camera', reason: `Veo has no camera presets; the ${bundle.motion.camera.move.replace(/_/g, ' ')} is described in the prompt only` });
    }
    const duration = planDuration(capabilities, bundle);
    if (duration.error) dropped.push({ field: 'motion.cutDurationSec', reason: duration.error });
    degraded.push(...duration.degraded);
    const dialogue = bundle.audio ? `${bundle.audio.speaker ? `${bundle.audio.speaker} says: ` : ''}"${bundle.audio.dialogue}"` : undefined;
    const composed = composePrompt(bundle, capabilities.promptCharBudget, { dialogue });
    degraded.push(...composed.degraded);
    if (bundle.audio?.voiceRef) dropped.push({ field: 'audio.voiceRef', reason: 'Veo voices dialogue itself; a voice reference cannot be supplied' });
    if (bundle.controls.motionStrength !== undefined) dropped.push({ field: 'controls.motionStrength', reason: 'Veo has no motion strength control' });
    if (bundle.controls.variations > 1) dropped.push({ field: 'controls.variations', reason: 'sampleCount is submitted as a separate request here; one request produces one video' });

    const request: Record<string, unknown> = {
      instances: [{
        prompt: composed.prompt,
        image: { path: bundle.images.startFrame.url },
        ...(bundle.images.endFrame ? { lastFrame: { path: bundle.images.endFrame.url } } : {}),
        ...(references.kept.length ? { referenceImages: references.kept.map(reference => ({ image: { path: reference.url }, referenceType: 'asset' })) } : {}),
      }],
      parameters: {
        aspectRatio: bundle.motion.aspectRatio,
        durationSeconds: duration.generateDurationSec,
        negativePrompt: bundle.text.negative,
        ...(bundle.controls.seed !== undefined ? { seed: bundle.controls.seed } : {}),
        personGeneration: 'allow_adult',
      },
    };
    return {
      adapterId: 'veo', request, prompt: composed.prompt, negativePrompt: bundle.text.negative,
      dropped, degraded, generateDurationSec: duration.generateDurationSec, trim: duration.trim,
      ...(duration.actionMarks ? { actionMarks: duration.actionMarks } : {}),
      ...(duration.error ? { error: duration.error } : {}),
    };
  },
};
