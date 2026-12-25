import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { VoiceSettings, VoiceTakeRecord } from '../../../server/src/domain/voiceContracts';

const played: string[] = [];
vi.mock('./audioAudition', () => ({
  playClip: vi.fn(async (url: string) => { played.push(`clip ${url}`); }),
  playMixedClip: vi.fn(async (url: string) => { played.push(`mix ${url}`); }),
  waitForPause: vi.fn(async (seconds: number) => { played.push(`wait ${seconds}`); }),
}));
import { playReadSteps, type ReadStep } from './readAloud';
import { lineVoice } from './voiceTakes';

const mix = { fadeInSec: 0, fadeOutSec: 0, gainDb: 0, loop: false };
const steps: ReadStep[] = [
  { kind: 'pause', elementId: 'a', pauseSec: 0.6 },
  { kind: 'dialogue', elementId: 'b', audioUrl: 'v.wav', gapAfterSec: 0.4 },
  { kind: 'sound', elementId: 'c', audioUrl: 's.wav', mix },
];
beforeEach(() => { played.length = 0; });

describe('reading aloud', () => {
  it('plays in order and names each step', async () => {
    const seen: string[] = [];
    await playReadSteps(steps, (file) => `/m/${file}`, new AbortController().signal, (step) => seen.push(step.elementId));
    expect(seen).toEqual(['a', 'b', 'c']);
    expect(played).toEqual(['wait 0.6', 'clip /m/v.wav', 'wait 0.4', 'mix /m/s.wav']);
  });
  it('stops at once when aborted', async () => {
    const run = new AbortController();
    await playReadSteps(steps, (file) => file, run.signal, (step) => { if (step.elementId === 'b') run.abort(); });
    expect(played).toEqual(['wait 0.6']);
  });
});

const settings: VoiceSettings = { providerId: 'gemini', modelId: 'm', voiceId: 'Kore', language: 'en-US', deliveryPreset: 'neutral', directionText: '' };
const take = (id: string, line: string, voiceId = 'Kore'): VoiceTakeRecord => ({
  id, label: id, audioUrl: `${id}.wav`, durationSec: 1, sampleRate: 24000, channels: 1, waveform: [], contentHash: 'h',
  transcriptSnapshot: line, inputFingerprint: 'f', settingsSnapshot: { ...settings, voiceId }, characterAssetIdSnapshot: 'mara', createdAt: '2026-01-01',
});
const line = (text: string, takes: VoiceTakeRecord[], preferredTakeId?: string) =>
  ({ speakerId: 'mara', line: text, voice: { takes, preferredTakeId } });

describe('the voice of a line', () => {
  it('asks for one, plays it, and tells old words from an old voice', () => {
    expect(lineVoice(line('Hi', []))).toEqual({ kind: 'make' });
    expect(lineVoice(line('Hi', [take('t', 'Hi')], 't'))).toEqual({ kind: 'play', take: take('t', 'Hi') });
    expect(lineVoice(line('Hello', [take('t', 'Hi')], 't'))).toMatchObject({ old: 'words', fits: undefined });
    expect(lineVoice(line('Hello', [take('t', 'Hi'), take('u', 'Hello')], 't'))).toMatchObject({ old: 'words', fits: 'u' });
  });
  it('compares voices only when the character has one', () => {
    const beat = line('Hi', [take('t', 'Hi', 'Puck')], 't');
    expect(lineVoice(beat, {})).not.toHaveProperty('old');
    expect(lineVoice(beat, { mara: { voiceProfile: { settings } } })).toMatchObject({ old: 'voice' });
  });
});
