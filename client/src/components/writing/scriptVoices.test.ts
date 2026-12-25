import { expect, it } from 'vitest';
import type { ScreenplayScene } from '../../../../server/src/domain/screenplay';
import { voicesByLine, withoutVoices } from './scriptVoices';

const scenes = (voice?: object) => [{ id: 's', slugline: 'INT. A - DAY', objective: '', elements: [
  { id: 'a', kind: 'action', description: 'x' },
  { id: 'b', kind: 'dialogue', speakerId: 'm', speaker: 'MARA', line: 'Hi', channel: 'on_screen', ...(voice && { voice }) },
] }] as unknown as ScreenplayScene[];

it('compares scripts by their words, and finds the voices by line', () => {
  const voice = { takes: [], preferredTakeId: 't' };
  expect(JSON.stringify(withoutVoices(scenes(voice)))).toBe(JSON.stringify(scenes()));
  expect([...voicesByLine(scenes(voice))]).toEqual([['b', voice]]);
});
