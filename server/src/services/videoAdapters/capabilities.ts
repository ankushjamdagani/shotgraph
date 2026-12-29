// Capability matrices for the video adapters. Pure data, importable by the client and by readiness checks.
import type { AdapterCapabilities } from './types.js';

// UNVERIFIED: parameter names below are the best-known ones for the Kling image-to-video API
// (image, image_tail, prompt, negative_prompt, duration, cfg_scale, mode, camera_control, element_list).
// Check them against Kling's official API documentation before the first live call.
export const KLING_CAPABILITIES: AdapterCapabilities = {
  id: 'kling',
  label: 'Kling',
  startFrame: true,
  endFrame: true,
  motionReference: false,
  maxReferences: 4,
  // Preset names map onto camera_control.config keys (see `cameraControl`). Moves without one stay in the prompt.
  cameraPresets: {
    push_in: 'zoom_in', pull_out: 'zoom_out', tracking: 'horizontal', orbit: 'roll',
    pan_left: 'pan', pan_right: 'pan', tilt_up: 'tilt', tilt_down: 'tilt', crane_up: 'vertical', crane_down: 'vertical',
  },
  durations: { kind: 'list', values: [5, 10] },
  promptCharBudget: 2500,
  negativePrompt: true,
  seed: false,
  audio: false,
  exclusions: [
    { when: 'endFrame', drops: 'cameraPreset', reason: 'Kling does not accept camera_control together with image_tail (end frame)' },
  ],
};

// UNVERIFIED: parameter names below are best guesses for the Higgsfield image-to-video API
// (image_url, end_image_url, motion preset id, prompt, seed, duration). Check them against Higgsfield's official
// API documentation before the first live call.
export const HIGGSFIELD_CAPABILITIES: AdapterCapabilities = {
  id: 'higgsfield',
  label: 'Higgsfield',
  startFrame: true,
  endFrame: true,
  motionReference: false,
  maxReferences: 0,
  cameraPresets: {
    push_in: 'dolly_in', pull_out: 'dolly_out', tracking: 'tracking_shot', crane_up: 'crane_up',
    handheld: 'handheld', whip_pan: 'whip_pan', crash_zoom: 'crash_zoom', orbit: 'orbit', dolly_zoom: 'dolly_zoom', chase: 'chase',
  },
  durations: { kind: 'list', values: [3, 5] },
  promptCharBudget: 1000,
  negativePrompt: false,
  seed: true,
  audio: false,
  exclusions: [
    { when: 'endFrame', drops: 'cameraPreset', reason: 'Higgsfield drops the camera preset when an end frame is given' },
  ],
};

// UNVERIFIED: parameter names below are best guesses for the Gemini API Veo endpoint (models/<veo>:predictLongRunning
// with instances[].prompt / image / lastFrame / referenceImages and parameters.aspectRatio / durationSeconds /
// negativePrompt / seed / resolution / personGeneration). Check them against Google's official Veo documentation
// before the first live call, including which Veo version allows lastFrame and referenceImages.
export const VEO_CAPABILITIES: AdapterCapabilities = {
  id: 'veo',
  label: 'Veo',
  startFrame: true,
  endFrame: true,
  motionReference: false,
  maxReferences: 3,
  // Veo has no camera presets: camera language goes in the prompt.
  cameraPresets: {},
  durations: { kind: 'list', values: [4, 6, 8] },
  promptCharBudget: 3000,
  negativePrompt: true,
  seed: true,
  audio: true,
  exclusions: [
    { when: 'startFrame', drops: 'references', reason: 'Veo reference images cannot be combined with a start frame (image)' },
  ],
};

// ComfyUI runs the project's own saved workflow; what it can take depends on which inputs that workflow binds. With
// no workflow given, every binding is assumed present so the capability matrix shows the ceiling.
export const COMFYUI_CAPABILITIES: AdapterCapabilities = {
  id: 'comfyui',
  label: 'ComfyUI',
  startFrame: true,
  // The start frame, the end frame and the move clip each have a binding. No extra references, no camera presets.
  endFrame: true,
  motionReference: true,
  maxReferences: 0,
  cameraPresets: {},
  durations: { kind: 'range', min: 1, max: 30, step: 1 },
  promptCharBudget: 4000,
  negativePrompt: true,
  seed: true,
  audio: false,
  exclusions: [],
};

export const ADAPTER_CAPABILITIES = {
  higgsfield: HIGGSFIELD_CAPABILITIES,
  kling: KLING_CAPABILITIES,
  veo: VEO_CAPABILITIES,
  comfyui: COMFYUI_CAPABILITIES,
} as const;
