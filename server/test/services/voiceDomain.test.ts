import { describe, expect, it } from 'vitest';
import {
  ensureUniqueScreenplayElementIds,
  screenplayScenesSchema,
} from '../../src/domain/screenplay.js';
import {
  compileVoiceDirection,
  computeDialogueLineFingerprint,
  computeVoiceInputFingerprint,
  extractPreviewExcerpt,
  isVoiceTakeStale,
  preferredDialogueTake,
  resolveDialogueLineVoiceSettings,
} from '../../src/domain/voice.js';

describe('voice domain contracts', () => {
  it('compiles explicit delivery preset + direction text only when provider supports direction', () => {
    expect(
      compileVoiceDirection(
        { deliveryPreset: 'dramatic', directionText: 'Pause before the last word.' },
        true,
      ),
    ).toContain('Pause before the last word.');

    expect(
      compileVoiceDirection(
        { deliveryPreset: 'dramatic', directionText: 'Pause before the last word.' },
        false,
      ),
    ).toBe('');

    expect(compileVoiceDirection({ deliveryPreset: 'neutral', directionText: '' }, true)).toBe('');
  });

  it('extracts a bounded first-sentence preview excerpt', () => {
    const excerpt = extractPreviewExcerpt('First complete sentence. Second sentence follows.', 280);
    expect(excerpt).toBe('First complete sentence.');
  });

  it('detects staleness when line text, speaker, settings, or deliveryNote change', () => {
    const settings = {
      providerId: 'gemini',
      modelId: 'gemini-2.5-flash-preview-tts',
      voiceId: 'Kore',
      language: 'en-US',
      deliveryPreset: 'neutral' as const,
      directionText: '',
    };
    const baseBeat = {
      line: 'Stay right here.',
      speakerId: 'char_1',
      delivery: 'quiet',
      voice: { takes: [], deliveryNote: 'whispered' },
    };
    const baseFp = computeDialogueLineFingerprint({
      beat: baseBeat,
      settings,
      supportsDirection: true,
      adapterVersion: '1',
    });
    const take = { inputFingerprint: baseFp };

    expect(isVoiceTakeStale(take, baseFp)).toBe(false);

    // Line text changed
    expect(
      isVoiceTakeStale(
        take,
        computeDialogueLineFingerprint({
          beat: { ...baseBeat, line: 'Leave now.' },
          settings,
          supportsDirection: true,
          adapterVersion: '1',
        }),
      ),
    ).toBe(true);

    // Speaker asset changed
    expect(
      isVoiceTakeStale(
        take,
        computeDialogueLineFingerprint({
          beat: { ...baseBeat, speakerId: 'char_2' },
          settings,
          supportsDirection: true,
          adapterVersion: '1',
        }),
      ),
    ).toBe(true);

    // Effective voice settings changed
    expect(
      isVoiceTakeStale(
        take,
        computeDialogueLineFingerprint({
          beat: baseBeat,
          settings: { ...settings, voiceId: 'Fenrir' },
          supportsDirection: true,
          adapterVersion: '1',
        }),
      ),
    ).toBe(true);

    // Delivery note changed (even when provider does not support direction)
    expect(
      isVoiceTakeStale(
        take,
        computeDialogueLineFingerprint({
          beat: { ...baseBeat, voice: { takes: [], deliveryNote: 'angry' } },
          settings,
          supportsDirection: false,
          adapterVersion: '1',
        }),
      ),
    ).toBe(true);

    expect(
      computeVoiceInputFingerprint({
        transcript: 'Hi',
        providerId: 'gemini',
        modelId: 'm',
        voiceId: 'Kore',
        language: 'en-US',
        compiledDirection: '',
        adapterVersion: '1',
      }),
    ).toHaveLength(64);
  });

  it('resolves line voice settings: defaults -> character asset -> settingsOverride + deliveryNote', () => {
    const fallback = {
      providerId: 'gemini',
      modelId: 'm1',
      voiceId: 'Kore',
      language: 'en-US',
      deliveryPreset: 'neutral' as const,
      directionText: '',
    };
    const assets = {
      char_1: {
        voiceProfile: {
          settings: {
            providerId: 'gemini',
            modelId: 'm1',
            voiceId: 'Fenrir',
            language: 'en-GB',
            deliveryPreset: 'serious' as const,
            directionText: 'Measured',
          },
          updatedAt: '2026-01-01T00:00:00Z',
        },
      },
    };
    const resolved = resolveDialogueLineVoiceSettings(
      fallback,
      {
        speakerId: 'char_1',
        delivery: 'parenthetical',
        voice: {
          takes: [],
          deliveryNote: 'Urgent',
          settingsOverride: { voiceId: 'Puck' },
        },
      },
      assets,
    );
    expect(resolved.voiceId).toBe('Puck');
    expect(resolved.language).toBe('en-GB');
    expect(resolved.deliveryPreset).toBe('serious');
    expect(resolved.directionText).toBe('Measured Urgent');
    expect(preferredDialogueTake({ voice: { takes: [], preferredTakeId: 'missing' } })).toBeUndefined();

    // Explicit directionText override still composes with deliveryNote
    const withDirOverride = resolveDialogueLineVoiceSettings(
      fallback,
      {
        speakerId: 'char_1',
        voice: {
          takes: [],
          deliveryNote: 'Urgent',
          settingsOverride: { directionText: 'Close mic' },
        },
      },
      assets,
    );
    expect(withDirOverride.directionText).toBe('Close mic Urgent');
  });

  it('enforces unique element IDs in screenplayScenesSchema and regenerates duplicates', () => {
    const dupScenes = [
      {
        id: 'sc_1',
        setting: 'INT' as const,
        locationId: 'loc_1',
        timeOfDay: 'DAY',
        slugline: 'INT. ROOM - DAY',
        objective: '',
        elements: [{ id: 'dup_1', kind: 'action' as const, description: 'One' }],
      },
      {
        id: 'sc_2',
        setting: 'INT' as const,
        locationId: 'loc_1',
        timeOfDay: 'NIGHT',
        slugline: 'INT. ROOM - NIGHT',
        objective: '',
        elements: [{ id: 'dup_1', kind: 'action' as const, description: 'Two' }],
      },
    ];
    expect(() => screenplayScenesSchema.parse(dupScenes)).toThrow(/Duplicate screenplay element id/);
    const deduped = ensureUniqueScreenplayElementIds(dupScenes);
    expect(deduped[0].elements[0].id).toBe('dup_1');
    expect(deduped[1].elements[0].id).not.toBe('dup_1');
    expect(() => screenplayScenesSchema.parse(deduped)).not.toThrow();
  });
});
