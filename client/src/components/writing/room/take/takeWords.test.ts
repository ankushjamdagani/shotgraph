import { expect, it } from 'vitest';
import type { TakeRequest } from '../../../../../../server/src/domain/takeRequest';
import { inPlainWords, requestRows, takeTiles } from './takeWords';

const request: TakeRequest = { model: 'Wan', rows: [{ key: 'action', text: 'Mara steps closer.' }], pictures: [{ role: 'frame', path: 'a.png' }], cannot: ['No move.'] };
const shot = { frame: 'a.png', end: 'b.png', hasCamera: true, camera: 'c.png', hasMove: true, people: [{ name: 'Mara' }, { name: 'Tomas', picture: 't.png' }] };

it('says of each thing whether the model sees it or reads about it', () => {
  expect(takeTiles(request, shot).map(({ name, how }) => `${name}: ${how}`)).toEqual([
    'Frame: sent', 'End frame: not sent', 'Camera: in words', 'Its move: in words', 'Mara, Tomas: in words',
  ]);
  const clip = { ...request, pictures: [{ role: 'other', path: 'x.png' }, { role: 'move_clean', path: 'm.mp4' }] } satisfies TakeRequest;
  expect(takeTiles(clip, { ...shot, end: undefined, people: [] }).map(({ name, how }) => `${name}: ${how}`)).toEqual([
    'Your picture: sent', 'Frame: not sent', 'Camera: in words', 'Its move: sent',
  ]);
});

it('ends with what cannot be used and what is new', () => {
  expect(requestRows(request, { name: 'take 1', changes: [{ kind: 'row', key: 'this', text: 'Slower.' }, { kind: 'row', key: 'every' }] })).toEqual([
    { name: 'What happens', from: 'Plan', text: 'Mara steps closer.' },
    { name: 'Can’t use', text: 'No move.' },
    { name: 'New since take 1', text: 'Slower.\nFor every take: nothing any more' },
  ]);
});

it('leaves out what is only there for the model', () => {
  expect(inPlainWords('scene', 'Scene objective: Mara waits.\nSetting: Harbour\nTime and weather: NIGHT')).toBe('Mara waits.\nAt: Harbour\nNight');
  expect(inPlainWords('heard', 'Performance, in order: dialogue: Mara · You came back.')).toBe('Mara · You came back.');
  expect(inPlainWords('camera', 'tight close-up shot, Static Tripod Lock, shot on 65mm lens at f/2.8 (selective focus), 180° Cinema Standard shutter, eye level angle'))
    .toBe('Tight close-up shot, stands still, 65mm lens at f/2.8 (selective focus), 180° shutter, eye level');
});
