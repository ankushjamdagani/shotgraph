import { describe, expect, it } from 'vitest';
import type { ShotBundle } from '../../src/domain/shotBundle.js';
import { buildShotBundle } from '../../src/services/shotBundleBuilder.js';
import { VIDEO_ADAPTERS, klingAdapter, higgsfieldAdapter, veoAdapter, comfyuiAdapter, pickDuration, renderAllAdapters } from '../../src/services/videoAdapters/index.js';
import { renderComfyUI } from '../../src/services/videoAdapters/comfyui.js';
import { refreshFixtureFrames, shotProject } from '../helpers/shotProject.js';

function bundle(change: (value: ShotBundle) => void = () => {}): ShotBundle {
  const built = structuredClone(buildShotBundle(shotProject(), 'shot_1').bundle!);
  change(built);
  return built;
}
const withEnd = (value: ShotBundle) => { value.images.endFrame = { url: 'assets/end.png' }; };
const fields = (notes: { field: string }[]) => notes.map(note => note.field);

describe('duration', () => {
  it('picks the smallest allowed length that covers the cut', () => {
    expect(pickDuration({ kind: 'list', values: [5, 10] }, 0.4)).toEqual({ value: 5, clamped: undefined });
    expect(pickDuration({ kind: 'list', values: [5, 10] }, 5)).toEqual({ value: 5, clamped: undefined });
    expect(pickDuration({ kind: 'list', values: [5, 10] }, 6.2)).toEqual({ value: 10, clamped: undefined });
    expect(pickDuration({ kind: 'list', values: [5, 10] }, 12)).toEqual({ value: 10, clamped: 'max' });
    expect(pickDuration({ kind: 'range', min: 1, max: 30, step: 1 }, 2.3)).toEqual({ value: 3, clamped: undefined });
    expect(pickDuration({ kind: 'range', min: 3, max: 8 }, 0.5)).toEqual({ value: 3, clamped: undefined });
  });

  it('asks for the allowed length and puts the cut window in trim', () => {
    const short = bundle(value => { value.motion.cutDurationSec = 0.5; value.motion.trim = { inSec: 0, outSec: 0.5 }; });
    const kling = klingAdapter.render(short);
    expect(kling).toMatchObject({ generateDurationSec: 5, trim: { inSec: 0.5, outSec: 1 } });
    expect(kling.request.duration).toBe('5');
    expect(fields(kling.degraded)).toContain('motion.generateDurationSec');
    expect(veoAdapter.render(short)).toMatchObject({ generateDurationSec: 4 });
    expect(higgsfieldAdapter.render(short)).toMatchObject({ generateDurationSec: 3 });
    expect(renderAllAdapters(short).comfyui).toMatchObject({ generateDurationSec: 2, trim: { inSec: 0.5, outSec: 1 } });
  });

  it('refuses, never shortens, a cut longer than the provider can make', () => {
    const long = bundle(value => { value.motion.cutDurationSec = 12; value.motion.trim = { inSec: 0, outSec: 12 }; });
    const rendering = veoAdapter.render(long);
    expect(rendering.error).toMatch(/shorter than the cut/);
    expect(rendering.trim).toEqual({ inSec: 0, outSec: 12 });
    expect(rendering.dropped.find(note => note.field === 'motion.cutDurationSec')?.reason).toMatch(/shorter than the cut/);
  });
});

it.each([
  ['pan_left', 'left', 'pan', -5], ['pan_right', 'right', 'pan', 5],
  ['tilt_up', 'up', 'tilt', 5], ['tilt_down', 'down', 'tilt', -5],
  ['crane_up', 'up', 'vertical', 5], ['crane_down', 'down', 'vertical', -5],
] as const)('keeps %s in the bundle, prompt and provider controls', (move, direction, axis, strength) => {
  const project = shotProject();
  project.nodes.shot_1.sourceRehearsal!.camera.cameraMovement = move;
  refreshFixtureFrames(project);
  const value = buildShotBundle(project, 'shot_1').bundle!;
  expect(value.motion.camera).toMatchObject({ move, direction });
  expect(value.text.sections.camera).toContain(move.replace('_', ' '));
  expect(klingAdapter.render(value).request.camera_control).toMatchObject({ config: { [axis]: strength } });
  expect(higgsfieldAdapter.render(value).request.motion_id).toBe(move === 'crane_up' ? move : undefined);
});

describe('Kling', () => {
  it('sends start frame, camera control, references, negative prompt and cfg scale', () => {
    const rendering = klingAdapter.render(bundle());
    expect(rendering.request).toMatchObject({
      image: 'assets/storyboard/board_1/panel_1/start.png',
      negative_prompt: expect.stringContaining('watermark'),
      duration: '5',
      cfg_scale: 0.3,
      camera_control: { type: 'simple', config: { zoom: 3 } },
      element_list: [{ image_url: 'assets/library/mara.png', name: 'Mara', role: 'character' }],
    });
    expect(rendering.request).not.toHaveProperty('image_tail');
    expect(rendering.prompt).toContain('Mara');
    expect(rendering.dropped).toEqual([]);
  });

  it('an end frame excludes camera_control and the move stays in the prompt', () => {
    const rendering = klingAdapter.render(bundle(withEnd));
    expect(rendering.request.image_tail).toBe('assets/end.png');
    expect(rendering.request).not.toHaveProperty('camera_control');
    expect(rendering.dropped).toEqual([expect.objectContaining({ field: 'motion.camera', reason: expect.stringMatching(/camera_control together with image_tail/) })]);
    expect(rendering.prompt).toContain('push in');
  });

  it('drops references over its limit and fields it has no parameter for', () => {
    const many = bundle(value => {
      value.images.references = Array.from({ length: 6 }, (_, index) => ({ source: 'asset' as const, assetId: `a${index}`, variantId: 'v', name: `Prop ${index}`, url: `p${index}.png`, role: 'object' as const }));
      value.controls = { seed: 9, variations: 3 };
      value.audio = { dialogue: 'Hello', speaker: 'Mara' };
    });
    const rendering = klingAdapter.render(many);
    expect((rendering.request.element_list as unknown[]).length).toBe(4);
    expect(fields(rendering.dropped)).toEqual(['images.references[4]', 'images.references[5]', 'controls.seed', 'audio', 'controls.variations']);
  });

  it('leaves a locked camera to the prompt and uses direction for pans', () => {
    expect(klingAdapter.render(bundle(value => { value.motion.camera = { move: 'static', locked: true }; })).request).not.toHaveProperty('camera_control');
    const pan = klingAdapter.render(bundle(value => { value.motion.camera = { move: 'pan_left', intensity: 'strong', locked: false }; }));
    expect(pan.request.camera_control).toMatchObject({ config: { pan: -8 } });
    const noPreset = klingAdapter.render(bundle(value => { value.motion.camera = { move: 'handheld', locked: false }; }));
    expect(fields(noPreset.degraded)).toContain('motion.camera');
  });
});

describe('Higgsfield', () => {
  it('maps the move to a motion preset, with the start frame and seed', () => {
    const rendering = higgsfieldAdapter.render(bundle(value => { value.controls.seed = 12; }));
    expect(rendering.request).toMatchObject({ image_url: 'assets/storyboard/board_1/panel_1/start.png', motion_id: 'dolly_in', seed: 12, duration: 3 });
    expect(rendering.request).not.toHaveProperty('end_image_url');
  });

  it('drops the camera preset when an end frame is given', () => {
    const rendering = higgsfieldAdapter.render(bundle(withEnd));
    expect(rendering.request).toMatchObject({ end_image_url: 'assets/end.png' });
    expect(rendering.request).not.toHaveProperty('motion_id');
    expect(rendering.dropped.find(note => note.field === 'motion.camera')?.reason).toMatch(/drops the camera preset when an end frame/);
  });

  it('takes no extra references and no negative prompt, and shortens an over-budget prompt', () => {
    const long = bundle(value => { value.text.sections.style = 'x'.repeat(1500); });
    const rendering = higgsfieldAdapter.render(long);
    expect(fields(rendering.dropped)).toEqual(['images.references[0]', 'text.negative']);
    expect(rendering.prompt.length).toBeLessThanOrEqual(1000);
    expect(fields(rendering.degraded)).toContain('text.sections.style');
  });
});

describe('Veo', () => {
  it('has no presets: the move is described in the prompt and flagged', () => {
    const rendering = veoAdapter.render(bundle());
    expect(rendering.request).toMatchObject({ parameters: { aspectRatio: '16:9', durationSeconds: 4 } });
    expect(fields(rendering.degraded)).toContain('motion.camera');
    expect(rendering.prompt).toContain('push in');
  });

  it('cannot combine reference images with a start frame', () => {
    const rendering = veoAdapter.render(bundle());
    expect(JSON.stringify(rendering.request)).not.toContain('referenceImages');
    expect(rendering.dropped).toContainEqual(expect.objectContaining({ field: 'images.references[0]', reason: expect.stringMatching(/cannot be combined with a start frame/) }));
  });

  it('sends the end frame as lastFrame and dialogue inside the prompt', () => {
    const rendering = veoAdapter.render(bundle(value => { withEnd(value); value.audio = { dialogue: 'It was never locked.', speaker: 'Mara', voiceRef: { assetId: 'asset_mara' } }; }));
    expect((rendering.request.instances as { lastFrame: unknown }[])[0]!.lastFrame).toEqual({ path: 'assets/end.png' });
    expect(rendering.prompt).toContain('Mara says: "It was never locked."');
    expect(fields(rendering.dropped)).toContain('audio.voiceRef');
  });
});

describe('ComfyUI', () => {
  it('maps the bundle onto the existing workflow bindings', () => {
    const rendering = comfyuiAdapter.render(bundle(value => { value.controls.seed = 3; }));
    expect(rendering.request).toEqual({
      bindings: {
        prompt: rendering.prompt, negativePrompt: expect.any(String), reference: 'assets/storyboard/board_1/panel_1/start.png', seed: 3,
        width: 1024, height: 576, frames: 72, fps: 24, durationSec: 3,
      },
    });
    expect(rendering.generateDurationSec).toBe(3);
  });

  it('lists what the workflow does not bind, and what ComfyUI cannot take', () => {
    const rendering = renderComfyUI(bundle(withEnd), { bound: ['prompt', 'reference', 'width', 'height'], workflowId: 'wf' });
    expect(rendering.request).toEqual({ workflowId: 'wf', bindings: expect.objectContaining({ prompt: expect.any(String), reference: expect.any(String) }) });
    expect(Object.keys(rendering.request.bindings as object).sort()).toEqual(['height', 'prompt', 'reference', 'width']);
    expect(fields(rendering.dropped)).toEqual(expect.arrayContaining(['images.endFrame', 'images.references[0]', 'text.negative', 'motion.fps', 'motion.generateDurationSec']));
  });
});

describe('every adapter', () => {
  it('is pure and deterministic, and never puts coordinates in a prompt', () => {
    const value = bundle();
    for (const adapter of Object.values(VIDEO_ADAPTERS)) {
      const first = adapter.render(value);
      expect(adapter.render(value)).toEqual(first);
      expect(first.prompt).not.toMatch(/\(-?\d/);
      expect(first.adapterId).toBe(adapter.id);
      expect(adapter.capabilities.id).toBe(adapter.id);
    }
  });

  it('declares its exclusions in the capability matrix', () => {
    expect(klingAdapter.capabilities.exclusions).toEqual([expect.objectContaining({ when: 'endFrame', drops: 'cameraPreset' })]);
    expect(higgsfieldAdapter.capabilities.exclusions).toEqual([expect.objectContaining({ when: 'endFrame', drops: 'cameraPreset' })]);
    expect(comfyuiAdapter.capabilities.endFrame).toBe(true);
    expect(comfyuiAdapter.capabilities.motionReference).toBe(true);
    expect(klingAdapter.capabilities.motionReference).toBe(false);
    expect(higgsfieldAdapter.capabilities.motionReference).toBe(false);
    expect(veoAdapter.capabilities.motionReference).toBe(false);
  });

  it('notes dropped motion.reference on providers that cannot follow a move clip, and sends/degrades on ComfyUI', () => {
    const withMoveClip = bundle(value => {
      withEnd(value);
      value.motion.reference = {
        standInsUrl: 'assets/previs/standins.mp4',
        cleanUrl: 'assets/previs/clean.mp4',
        rehearsalId: 'reh_1',
        durationSec: 2,
        fps: 24,
      };
    });

    for (const adapter of [klingAdapter, higgsfieldAdapter, veoAdapter]) {
      const rendering = adapter.render(withMoveClip);
      expect(rendering.dropped).toContainEqual({
        field: 'motion.reference',
        reason: `${adapter.label} cannot follow a move clip in this request; the move is described in words only`,
      });
    }

    const comfyBound = renderComfyUI(withMoveClip);
    expect(comfyBound.request.bindings).toMatchObject({
      endReference: 'assets/end.png',
      motionReference: 'assets/previs/standins.mp4',
      cleanMotionReference: 'assets/previs/clean.mp4',
    });
    expect(comfyBound.degraded).toContainEqual({
      field: 'motion.reference',
      reason: 'Move clip covers 0s to 2s of the 3s generation',
    });

    const comfyUnbound = renderComfyUI(withMoveClip, { bound: ['prompt', 'reference'] });
    expect(comfyUnbound.dropped).toContainEqual({
      field: 'images.endFrame',
      reason: 'This workflow has no end-frame input; the end frame is not sent',
    });
    expect(comfyUnbound.dropped).toContainEqual({
      field: 'motion.reference',
      reason: 'This workflow has no move clip input; the move is described in words only',
    });
  });
});
