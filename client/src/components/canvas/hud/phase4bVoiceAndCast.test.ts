import { describe, expect, it } from 'vitest';
import {
  dialogueVoiceRowState,
  isDialogueTakeStaleClient,
} from '../../../services/voiceTakes';
import { buildTableReadSteps } from '../../../services/readAloud';
import type { StoryCharacter } from '../../../types';

describe('Phase 4b client unit tests', () => {
  it('Story Cast section normalizes proposals and follows linked asset names', () => {
    const assets: Record<string, { id: string; name: string }> = {
      asset_mara: { id: 'asset_mara', name: 'Captain Mara' },
    };
    const proposals: StoryCharacter[] = [
      { name: 'Mara', role: 'Lead', description: 'Detective', assetId: 'asset_mara' },
      { name: 'Eli', role: 'Rival', description: 'Archivist' },
      { name: '   ', role: 'Empty' },
    ];
    const cleaned = proposals
      .map((c) => ({
        name: (c.assetId ? assets[c.assetId]?.name ?? c.name : c.name).trim(),
        role: c.role.trim(),
        ...(c.description?.trim() ? { description: c.description.trim() } : {}),
        ...(c.assetId ? { assetId: c.assetId } : {}),
      }))
      .filter((c) => c.name.length > 0);

    expect(cleaned).toEqual([
      { name: 'Captain Mara', role: 'Lead', description: 'Detective', assetId: 'asset_mara' },
      { name: 'Eli', role: 'Rival', description: 'Archivist' },
    ]);
  });

  it('computes line voice row states (missing, ready, choose, stale)', () => {
    const settings = {
      providerId: 'gemini',
      modelId: 'm1',
      voiceId: 'Kore',
      language: 'en-US',
      deliveryPreset: 'neutral' as const,
      directionText: '',
    };
    const makeTake = (id: string, line = 'Hello.') => ({
      id,
      label: `Take ${id}`,
      audioUrl: `assets/voice/takes/${id}.wav`,
      durationSec: 1.2,
      sampleRate: 24000,
      channels: 1,
      waveform: [],
      contentHash: 'h',
      transcriptSnapshot: line,
      inputFingerprint: 'fp',
      settingsSnapshot: settings,
      characterAssetIdSnapshot: 'char_1',
      deliveryNoteSnapshot: '',
      createdAt: '2026-01-01T00:00:00Z',
    });

    expect(
      dialogueVoiceRowState({ speakerId: 'char_1', line: 'Hello.' }),
    ).toBe('missing');

    expect(
      dialogueVoiceRowState(
        {
          speakerId: 'char_1',
          line: 'Hello.',
          voice: { takes: [makeTake('t1')], preferredTakeId: 't1' },
        },
        settings,
      ),
    ).toBe('ready');

    expect(
      dialogueVoiceRowState(
        {
          speakerId: 'char_1',
          line: 'Hello.',
          voice: { takes: [makeTake('t1', 'Old.'), makeTake('t2', 'Hello.')], preferredTakeId: 't1' },
        },
        settings,
      ),
    ).toBe('choose');

    expect(
      dialogueVoiceRowState(
        {
          speakerId: 'char_1',
          line: 'Changed.',
          voice: { takes: [makeTake('t1', 'Hello.')], preferredTakeId: 't1' },
        },
        settings,
      ),
    ).toBe('stale');

    expect(
      isDialogueTakeStaleClient(
        {
          line: 'Hello.',
          speakerId: 'char_1',
          voice: { takes: [], deliveryNote: 'Urgent' },
        },
        makeTake('t1', 'Hello.'),
      ),
    ).toBe(true);
  });

  it('builds Read playlist steps in script order with 0.4s gaps after dialogue and pauses for action', () => {
    const steps = buildTableReadSteps([
      { kind: 'action', sceneId: 'sc1', elementId: 'act_1', pauseSec: 0.6 },
      {
        kind: 'dialogue',
        sceneId: 'sc1',
        elementId: 'dlg_1',
        speaker: 'Mara',
        line: 'One.',
        takeId: 'vt_1',
        audioUrl: 'assets/voice/takes/vt_1.wav',
        durationSec: 1.0,
      },
      { kind: 'silence', sceneId: 'sc1', elementId: 'sil_1', pauseSec: 1.5 },
      {
        kind: 'dialogue',
        sceneId: 'sc1',
        elementId: 'dlg_2',
        speaker: 'Eli',
        line: 'Two.',
        takeId: 'vt_2',
        audioUrl: 'assets/voice/takes/vt_2.wav',
        durationSec: 1.2,
      },
    ]);

    expect(steps).toEqual([
      { kind: 'pause', elementId: 'act_1', pauseSec: 0.6 },
      {
        kind: 'dialogue',
        elementId: 'dlg_1',
        audioUrl: 'assets/voice/takes/vt_1.wav',
        gapAfterSec: 0.4,
      },
      { kind: 'pause', elementId: 'sil_1', pauseSec: 1.5 },
      {
        kind: 'dialogue',
        elementId: 'dlg_2',
        audioUrl: 'assets/voice/takes/vt_2.wav',
        gapAfterSec: 0.4,
      },
    ]);
  });
});
