import { describe, expect, it } from 'vitest';
import { getDefaultAudioSpec, type SoundItem, type SoundTakeRecord } from '../../../../server/src/domain/audio';
import type { ScriptBeat } from '../../../../server/src/domain/screenplay';
import type { VersionNode } from '../../types';
import { cueSoundItem, sceneReadSteps, soundMix } from './sceneRead';

const soundTake = (durationSec: number): SoundTakeRecord => ({ id: 't', label: 'T', origin: 'foley', prompt: 'Door slam', audioUrl: 's.wav',
  durationSec, sampleRate: 48000, channels: 2, waveform: [], contentHash: 'h', createdAt: '2026-01-01' });
const soundItem = (elementId: string, durationSec = 2): SoundItem => ({ id: `i-${elementId}`, title: 'Door slam',
  cue: { scriptNodeId: 'script', scriptSceneId: 'room', elementId, description: 'Door slam', type: 'sound' },
  spec: getDefaultAudioSpec('sfx', { takes: [soundTake(durationSec)], selectedTakeId: 't' }) });

describe('sounds of cues', () => {
  it('finds the item of this script, scene and cue', () => {
    const scene = { soundItems: [soundItem('slam')] } as unknown as VersionNode;
    expect(cueSoundItem(scene, 'script', 'room', 'slam')?.id).toBe('i-slam');
    expect(cueSoundItem(scene, 'other', 'room', 'slam')).toBeUndefined();
    expect(cueSoundItem(undefined, 'script', 'room', 'slam')).toBeUndefined();
  });
  it('never loops, and cuts a long sound short when asked', () => {
    const { spec } = soundItem('slam', 40);
    expect(soundMix({ ...spec, loop: true }, spec.takes[0])).toMatchObject({ loop: false, trimEndSec: 40 });
    expect(soundMix({ ...spec, trimStartSec: 3 }, spec.takes[0], 8)).toMatchObject({ trimStartSec: 3, trimEndSec: 11 });
  });
});

it('reads a scene in order, holds unvoiced lines, and leaves out what cannot be heard', () => {
  const beats = [
    { id: 'walk', kind: 'action', description: 'x' },
    { id: 'said', kind: 'dialogue', speakerId: 'm', speaker: 'M', line: 'Hi', channel: 'on_screen' },
    { id: 'unsaid', kind: 'dialogue', speakerId: 'm', speaker: 'M', line: 'one two three four five', channel: 'on_screen' },
    { id: 'hush', kind: 'silence', beatNote: '' },
    { id: 'slam', kind: 'cue', cueType: 'sound', description: 'Door slam' },
    { id: 'none', kind: 'cue', cueType: 'sound', description: 'Rain' },
    { id: 'title', kind: 'cue', cueType: 'title', description: 'T' },
  ] as ScriptBeat[];
  const steps = sceneReadSteps(beats,
    (beat) => (beat.id === 'said' ? { kind: 'play', take: { audioUrl: 'v.wav' } as never } : { kind: 'make' }),
    (beat) => (beat.id === 'slam' ? soundItem('slam', 40) : undefined));
  expect(steps).toEqual([
    { kind: 'pause', elementId: 'walk', pauseSec: 0.6 },
    { kind: 'dialogue', elementId: 'said', audioUrl: 'v.wav', gapAfterSec: 0.4 },
    { kind: 'pause', elementId: 'unsaid', pauseSec: 2.4 },
    { kind: 'pause', elementId: 'hush', pauseSec: 1.5 },
    { kind: 'sound', elementId: 'slam', audioUrl: 's.wav', mix: expect.objectContaining({ trimEndSec: 8, loop: false }) },
  ]);
});
