import { describe, expect, it } from 'vitest';
import { assetVoiceProfileSchema } from '../../src/domain/assets.js';
import {
  audioSpecSchema,
  getDefaultAudioSpec,
  resolveActiveSoundTake,
} from '../../src/domain/audio.js';
import { dialogueVoiceSchema } from '../../src/domain/voiceContracts.js';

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

  it('validates Character voiceProfile and dialogueVoiceSchema on dialogue lines', () => {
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

    const voice = dialogueVoiceSchema.parse({
      preferredTakeId: 'vt_1',
      deliveryNote: 'Whispered',
      takes: [
        {
          id: 'vt_1',
          label: 'Take 1',
          audioUrl: 'assets/voice/takes/vt_1.wav',
          durationSec: 1.5,
          sampleRate: 24000,
          channels: 1,
          waveform: [],
          contentHash: 'hash_1',
          transcriptSnapshot: 'Did you hear that?',
          inputFingerprint: 'fp_1',
          settingsSnapshot: profile.settings,
          createdAt: '2026-11-28T00:00:00Z',
        },
      ],
    });
    expect(voice.preferredTakeId).toBe('vt_1');
    expect(voice.takes).toHaveLength(1);
  });
});
