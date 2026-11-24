import { describe, expect, it } from 'vitest';
import {
  VOICE_CANONICAL_AUDIO_FORMAT,
  VOICE_CONTROLLER_NODE_TYPE,
  VOICE_TAKE_NODE_TYPE,
  compileVoiceDirection,
  computeVoiceInputFingerprint,
  extractPreviewExcerpt,
  isVoiceTakeStale,
  listControllerTakes,
  resolvePlaceableAudioNode,
  resolveScriptSpokenDialogue,
  resolveSelectedVoiceTake,
  resolveVoiceControllerTranscript,
  voiceControllerSchema,
  voiceSettingsSchema,
  voiceTakeSchema,
} from '../../src/domain/voice.js';

describe('voice domain schemas and contracts (T01)', () => {
  it('validates VoiceController and VoiceTake round-trip serialization and rejects unsupported fields', () => {
    const controller = voiceControllerSchema.parse({
      schemaVersion: 1,
      source: { mode: 'linked-script', scriptNodeId: 'script_1' },
      settings: {
        providerId: 'gemini',
        modelId: 'gemini-2.5-flash-preview-tts',
        voiceId: 'Kore',
        language: 'en-US',
        deliveryPreset: 'warm',
        directionText: 'Pause briefly before the final line.',
      },
      selectedTakeId: 'take_1',
    });
    expect(voiceControllerSchema.parse(JSON.parse(JSON.stringify(controller)))).toEqual(controller);

    expect(() =>
      voiceSettingsSchema.parse({
        providerId: 'gemini',
        modelId: 'gemini-2.5-flash-preview-tts',
        voiceId: 'Kore',
        language: 'en-US',
        deliveryPreset: 'warm',
        directionText: '',
        unsupportedNumericEmotion: 0.9,
      }),
    ).toThrow();

    const take = voiceTakeSchema.parse({
      controllerId: 'voice_1',
      requestId: 'req_1',
      providerId: 'gemini',
      modelId: 'gemini-2.5-flash-preview-tts',
      voiceId: 'Kore',
      effectiveSettings: controller.settings,
      transcriptSnapshot: 'Hello world.',
      inputFingerprint: 'abc123',
      adapterVersion: 'gemini-tts-v1',
      durationSec: 2.5,
      sampleRate: VOICE_CANONICAL_AUDIO_FORMAT.defaultSampleRate,
      channels: VOICE_CANONICAL_AUDIO_FORMAT.channels,
      contentHash: 'deadbeef',
      createdAt: '2026-11-25T00:00:00.000Z',
    });
    expect(voiceTakeSchema.parse(JSON.parse(JSON.stringify(take)))).toEqual(take);
  });

  it('produces deterministic fingerprints and detects script, provider, voice, and direction edits', () => {
    const base = {
      transcript: 'Hello,  world! Wait—stop.',
      providerId: 'gemini',
      modelId: 'gemini-2.5-flash-preview-tts',
      voiceId: 'Kore',
      language: 'en-US',
      compiledDirection: compileVoiceDirection(
        { deliveryPreset: 'warm', directionText: 'Measured.' },
        true,
      ),
      adapterVersion: 'gemini-tts-v1',
    };

    const fp1 = computeVoiceInputFingerprint(base);
    const fp2 = computeVoiceInputFingerprint({ ...base, transcript: '  Hello,  world! Wait—stop.  ' });
    expect(fp1).toBe(fp2);

    // Internal punctuation/whitespace changes must change fingerprint
    expect(
      computeVoiceInputFingerprint({ ...base, transcript: 'Hello, world! Wait—stop.' }),
    ).not.toBe(fp1);
    expect(
      computeVoiceInputFingerprint({ ...base, voiceId: 'Zephyr' }),
    ).not.toBe(fp1);
    expect(
      computeVoiceInputFingerprint({ ...base, providerId: 'groq' }),
    ).not.toBe(fp1);
    expect(
      computeVoiceInputFingerprint({
        ...base,
        compiledDirection: compileVoiceDirection(
          { deliveryPreset: 'serious', directionText: 'Measured.' },
          true,
        ),
      }),
    ).not.toBe(fp1);
    expect(
      computeVoiceInputFingerprint({ ...base, mode: 'preview' }),
    ).not.toBe(fp1);

    const take = voiceTakeSchema.parse({
      controllerId: 'voice_1',
      requestId: 'req_1',
      providerId: 'gemini',
      modelId: 'gemini-2.5-flash-preview-tts',
      voiceId: 'Kore',
      effectiveSettings: {
        providerId: 'gemini',
        modelId: 'gemini-2.5-flash-preview-tts',
        voiceId: 'Kore',
        language: 'en-US',
        deliveryPreset: 'warm',
        directionText: 'Measured.',
      },
      transcriptSnapshot: base.transcript,
      inputFingerprint: fp1,
      adapterVersion: 'gemini-tts-v1',
      durationSec: 1.5,
      sampleRate: 24000,
      channels: 1,
      contentHash: 'hash',
      createdAt: '2026-11-25T00:00:00.000Z',
    });
    expect(isVoiceTakeStale(take, fp1)).toBe(false);
    expect(isVoiceTakeStale(take, 'different')).toBe(true);
  });

  it('resolves canonical spoken dialogue from script.prompt only and ignores visual action and look', () => {
    const resolved = resolveScriptSpokenDialogue({
      id: 'script_1',
      stage: 'script',
      title: 'Opening Beat',
      prompt: 'Every frame remembers.',
      direction: {
        mood: 'Quiet awe',
        look: '35mm anamorphic neon rain',
        notes: 'Hold pause before final word',
      },
    });
    expect(resolved.brokenSource).toBe(false);
    expect(resolved.transcript).toBe('Every frame remembers.');
    expect(resolved.suggestedDirection).toBe('Quiet awe. Hold pause before final word');
    expect(resolved.suggestedDirection).not.toContain('35mm');

    // Empty prompt must not fall back to visual action textContent
    const emptyPrompt = resolveScriptSpokenDialogue({
      id: 'script_2',
      stage: 'script',
      prompt: '   ',
    });
    expect(emptyPrompt.brokenSource).toBe(false);
    expect(emptyPrompt.transcript).toBe('');

    const broken = resolveVoiceControllerTranscript(
      {
        schemaVersion: 1,
        source: { mode: 'linked-script', scriptNodeId: 'deleted_script' },
        settings: {
          providerId: 'gemini',
          modelId: 'gemini-2.5-flash-preview-tts',
          voiceId: 'Kore',
          language: 'en-US',
          deliveryPreset: 'neutral',
          directionText: '',
        },
      },
      {},
    );
    expect(broken.brokenSource).toBe(true);
    expect(broken.transcript).toBe('');
  });

  it('enforces take ownership and resolves controllers to selected takes', () => {
    const nodes = {
      voice_1: {
        id: 'voice_1',
        type: VOICE_CONTROLLER_NODE_TYPE,
        stage: 'voice',
        parentId: null,
        voiceController: {
          schemaVersion: 1 as const,
          source: { mode: 'manual' as const, text: 'Line one.' },
          settings: {
            providerId: 'gemini',
            modelId: 'gemini-2.5-flash-preview-tts',
            voiceId: 'Kore',
            language: 'en-US',
            deliveryPreset: 'neutral' as const,
            directionText: '',
          },
          selectedTakeId: 'take_1',
        },
      },
      take_1: {
        id: 'take_1',
        type: VOICE_TAKE_NODE_TYPE,
        stage: 'voice_take',
        parentId: 'voice_1',
        artifacts: { audioUrl: 'assets/voice/takes/take_1.wav' },
        voiceTake: {
          controllerId: 'voice_1',
          requestId: 'req_1',
          providerId: 'gemini',
          modelId: 'gemini-2.5-flash-preview-tts',
          voiceId: 'Kore',
          effectiveSettings: {
            providerId: 'gemini',
            modelId: 'gemini-2.5-flash-preview-tts',
            voiceId: 'Kore',
            language: 'en-US',
            deliveryPreset: 'neutral' as const,
            directionText: '',
          },
          transcriptSnapshot: 'Line one.',
          inputFingerprint: 'fp1',
          adapterVersion: 'gemini-tts-v1',
          durationSec: 1.2,
          sampleRate: 24000,
          channels: 1,
          contentHash: 'h1',
          createdAt: '2026-11-25T00:00:00.000Z',
        },
      },
      take_other: {
        id: 'take_other',
        type: VOICE_TAKE_NODE_TYPE,
        stage: 'voice_take',
        parentId: 'voice_2',
        artifacts: { audioUrl: 'assets/voice/takes/take_other.wav' },
        voiceTake: {
          controllerId: 'voice_2',
          requestId: 'req_2',
          providerId: 'gemini',
          modelId: 'gemini-2.5-flash-preview-tts',
          voiceId: 'Kore',
          effectiveSettings: {
            providerId: 'gemini',
            modelId: 'gemini-2.5-flash-preview-tts',
            voiceId: 'Kore',
            language: 'en-US',
            deliveryPreset: 'neutral' as const,
            directionText: '',
          },
          transcriptSnapshot: 'Other.',
          inputFingerprint: 'fp2',
          adapterVersion: 'gemini-tts-v1',
          durationSec: 1.0,
          sampleRate: 24000,
          channels: 1,
          contentHash: 'h2',
          createdAt: '2026-11-25T00:01:00.000Z',
        },
      },
    };

    expect(resolveSelectedVoiceTake(nodes, 'voice_1')?.id).toBe('take_1');
    expect(resolvePlaceableAudioNode(nodes, 'voice_1')?.id).toBe('take_1');
    expect(listControllerTakes(nodes, 'voice_1').map((n) => n.id)).toEqual(['take_1']);

    // Cross-controller tampering fails closed
    const tampered = {
      ...nodes,
      voice_1: {
        ...nodes.voice_1,
        voiceController: { ...nodes.voice_1.voiceController, selectedTakeId: 'take_other' },
      },
    };
    expect(resolveSelectedVoiceTake(tampered, 'voice_1')).toBeUndefined();

    // Partial ownership mismatch (parentId !== controllerId OR controllerId !== parentId) fails closed
    const splitParent = {
      ...nodes,
      take_split_parent: {
        ...nodes.take_1,
        id: 'take_split_parent',
        parentId: 'voice_2',
      },
      take_split_ctrl: {
        ...nodes.take_other,
        id: 'take_split_ctrl',
        parentId: 'voice_1',
      },
      take_no_audio: {
        ...nodes.take_1,
        id: 'take_no_audio',
        artifacts: {},
      },
      voice_1: {
        ...nodes.voice_1,
        voiceController: { ...nodes.voice_1.voiceController, selectedTakeId: 'take_split_parent' },
      },
    };
    expect(resolveSelectedVoiceTake(splitParent, 'voice_1')).toBeUndefined();
    expect(listControllerTakes(splitParent, 'voice_1').map((n) => n.id)).toEqual(['take_1']);
    expect(resolvePlaceableAudioNode(splitParent, 'take_split_parent')).toBeUndefined();
    expect(resolvePlaceableAudioNode(splitParent, 'take_no_audio')).toBeUndefined();
  });

  it('extracts a bounded first complete sentence for preview', () => {
    expect(extractPreviewExcerpt('First sentence here. Second sentence follows!', 280)).toBe(
      'First sentence here.',
    );
    expect(extractPreviewExcerpt('Short phrase without punctuation', 280)).toBe(
      'Short phrase without punctuation',
    );
    expect(extractPreviewExcerpt('Word '.repeat(100), 120).length).toBeLessThanOrEqual(120);
  });
});
