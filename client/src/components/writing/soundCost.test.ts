import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { VoiceSettings } from '../../../../server/src/domain/voiceContracts';
import type { AiActionState, AiModelOption } from '../ai/useAiAction';
import { GenerateSound } from './ScriptSoundControls';
import { ROUGH_SOUND_COST, sceneVoiceCost, voiceCost } from './soundCost';

const option = (id: string, label: string, location: 'local' | 'hosted', reason?: string): AiModelOption =>
  ({ id, label, output: 'Voice', location, available: !reason, ...(reason && { reason }) });
const flash = option('voice:gemini/flash', 'Flash · Gemini', 'hosted');
const kokoro = option('voice:kokoro/v1', 'Kokoro · Local', 'local');
const action = (extra: Partial<AiActionState> = {}): AiActionState => ({
  action: 'voice.generate', output: 'Voice', model: flash, options: [flash, kokoro], loading: false, ready: true, choosing: false,
  isOverridden: false, choose: async () => {}, ...extra,
});
const voice = (providerId: string, modelId: string): VoiceSettings =>
  ({ providerId, modelId, voiceId: 'v', language: 'en-US', deliveryPreset: 'neutral', directionText: '' });
const line = { speakerId: 'mara' };
const cast = (settings: VoiceSettings) => ({ mara: { voiceProfile: { settings } } });

describe('the cost of a voice', () => {
  it('follows the chosen model until the character or the line has its own', () => {
    expect(voiceCost(line, {}, action())).toEqual({ text: 'Hosted, may cost · Flash', warns: true, follows: true });
    expect(voiceCost(line, {}, action({ model: kokoro }))).toEqual({ text: 'Local, free · Kokoro', warns: false, follows: true });
    expect(voiceCost(line, cast(voice('kokoro', 'v1')), action())).toEqual({ text: 'Local, free · Kokoro', warns: false, follows: false });
    const own = { ...line, voice: { takes: [], settingsOverride: { providerId: 'gemini', modelId: 'flash' } } };
    expect(voiceCost(own, cast(voice('kokoro', 'v1')), action())).toMatchObject({ warns: true, follows: false });
  });
  it('is careful about an engine it does not know, and says why one cannot run', () => {
    expect(voiceCost(line, cast(voice('other', 'x')), action())).toMatchObject({ text: 'May cost · x · other', warns: true });
    expect(voiceCost(line, {}, action({ loading: true })).unavailable).toBe('Checking the voice model…');
    const off = option('voice:gemini/pro', 'Pro · Gemini', 'hosted', 'Add a Gemini key');
    expect(voiceCost(line, cast(voice('gemini', 'pro')), action({ options: [off] })).unavailable).toBe('Add a Gemini key');
    // The chosen model is off, but this character does not use it.
    expect(voiceCost(line, cast(voice('kokoro', 'v1')), action({ unavailableReason: 'Add a key' })).unavailable).toBeUndefined();
  });
});

describe('a button that generates', () => {
  const draw = (cost: typeof ROUGH_SOUND_COST) =>
    renderToStaticMarkup(createElement(GenerateSound, { label: 'Make again', cost, onMake: vi.fn() }));
  it('is described by the cost note beside it', () => {
    const html = draw(voiceCost(line, cast(voice('gemini', 'flash')), action()));
    const id = /aria-describedby="([^"]+)"/.exec(html)?.[1];
    expect(html).toContain(`id="${id}"`);
    expect(html).toContain('Hosted, may cost · Flash');
  });
  it('marks a warning with a sign, and leaves a free one quiet', () => {
    expect(draw(voiceCost(line, {}, action({ model: flash })))).toContain('<svg');
    expect(draw(ROUGH_SOUND_COST)).not.toContain('<svg');
  });
});

describe('scene voice cost', () => {
  const hosted = { text: 'Hosted, may cost · Flash', warns: true, follows: true };
  const otherHosted = { text: 'Hosted, may cost · Pro', warns: true, follows: false };
  const local = { text: 'Local, free · Kokoro', warns: false, follows: false };
  const otherLocal = { text: 'Local, free · Piper', warns: false, follows: false };

  it('keeps the exact text when all lines share it', () => {
    expect(sceneVoiceCost([hosted, hosted])).toEqual({ text: 'Hosted, may cost · Flash', warns: true, follows: true });
    expect(sceneVoiceCost([local, local])).toEqual({ text: 'Local, free · Kokoro', warns: false, follows: false });
  });

  it('warns when any line may cost and counts partial billing', () => {
    expect(sceneVoiceCost([hosted, otherHosted])).toEqual({ text: 'Hosted, may cost', warns: true, follows: true });
    expect(sceneVoiceCost([hosted, local, local])).toEqual({ text: 'Hosted, may cost · 1 of 3 lines', warns: true, follows: true });
    expect(sceneVoiceCost([local, otherLocal])).toEqual({ text: 'Local, free', warns: false, follows: false });
  });

  it('blocks the whole scene when any line cannot run', () => {
    const blocked = { text: 'Add a Gemini key', warns: true, unavailable: 'Add a Gemini key', follows: true };
    expect(sceneVoiceCost([local, blocked])).toEqual({
      text: 'Add a Gemini key',
      warns: true,
      unavailable: 'Add a Gemini key',
      follows: true,
    });
  });
});
