import { describe, expect, it } from 'vitest';
import { assetVoiceProfileSchema } from '../../src/domain/assets.js';
import {
  audioSpecSchema,
  getDefaultAudioSpec,
  resolveActiveSoundTake,
} from '../../src/domain/audio.js';
import { voiceControllerSchema } from '../../src/domain/voiceContracts.js';

describe('audio & voice revamped domain schemas', () => {
  it('provides role-based defaults for ambience, sfx, and music', () => {
    const ambience = getDefaultAudioSpec('ambience');
    expect(ambience.loop).toBe(true);
    expect(ambience.gainDb).toBe(-14);

    const sfx = getDefaultAudioSpec('sfx');
    expect(sfx.loop).toBe(false);
    expect(sfx.gainDb).toBe(0);

    const music = getDefaultAudioSpec('music');
    expect(music.loop).toBe(false);
    expect(music.gainDb).toBe(-10);
  });

  it('resolves the active sound take from selectedTakeId or latest take', () => {
    const spec = audioSpecSchema.parse({
      role: 'sfx',
      selectedTakeId: 'st_1',
      takes: [
        {
          id: 'st_1',
          label: 'Take 1',
          origin: 'foley',
          audioUrl: 'assets/sound/takes/st_1.wav',
          durationSec: 2.5,
          contentHash: 'abc',
          createdAt: '2026-11-28T00:00:00Z',
        },
        {
          id: 'st_2',
          label: 'Take 2',
          origin: 'imported',
          audioUrl: 'assets/sound/takes/st_2.wav',
          durationSec: 3.0,
          contentHash: 'def',
          createdAt: '2026-11-28T00:01:00Z',
        },
      ],
    });
    expect(resolveActiveSoundTake(spec)?.id).toBe('st_1');
  });

  it('validates Character voiceProfile and Scene-linked VoiceController with inline takes', () => {
    const profile = assetVoiceProfileSchema.parse({
      settings: {
        providerId: 'gemini',
        modelId: 'gemini-2.5-flash-preview-tts',
        voiceId: 'Kore',
        language: 'en-US',
        deliveryPreset: 'dramatic',
        directionText: 'Low and measured',
      },
      sampleText: 'Stay behind me.',
      updatedAt: '2026-11-28T00:00:00Z',
    });
    expect(profile.settings.voiceId).toBe('Kore');

    const controller = voiceControllerSchema.parse({
      schemaVersion: 2,
      source: {
        mode: 'linked-scene',
        sceneNodeId: 'node_scene_1',
        scriptNodeId: 'node_script_1',
        scriptSceneId: 'sc_1',
      },
      settings: profile.settings,
      lines: [
        {
          id: 'vl_1',
          elementId: 'el_1',
          order: 0,
          kind: 'dialogue',
          characterName: 'MAYA',
          characterAssetId: 'asset_maya',
          text: 'Did you hear that?',
          takes: [],
        },
      ],
    });
    expect(controller.schemaVersion).toBe(2);
    expect(controller.lines).toHaveLength(1);
  });
});
