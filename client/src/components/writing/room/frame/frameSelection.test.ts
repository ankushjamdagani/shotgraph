import { expect, it } from 'vitest';
import type { StoryboardFrame } from '../../../../../../server/src/domain/storyboard';
import { changes } from '../../../canvas/hud/shot/frameDrafts';
import { totalCost } from '../layout/ModelAction';
import { frameWords, markedSize, selectedFrame } from './frameSelection';

const frame: StoryboardFrame = { id: 'a', mediaUrl: 'a.png', createdAt: 'today', source: 'generated' };
const next = { ...frame, id: 'b', refinement: { direction: 'Warmer' } };
it('leaves New on arrival and respects a frame picked while waiting', () => {
  const selection = { which: 'start' as const, newAt: 1 };
  expect(selectedFrame(selection, [frame], frame)).toBeUndefined();
  expect(selectedFrame(selection, [frame, next], next)).toBe(next);
  expect(selectedFrame({ which: 'start', pinned: 'a' }, [frame, next], next)).toBe(frame);
  expect(selectedFrame({ which: 'end' }, [])).toBeUndefined();
});
it('names the original and says what changed', () => {
  expect(frameWords(frame, [])).toBe('From the camera');
  expect(frameWords(next, [])).toBe('Warmer');
  expect(frameWords({ ...frame, source: 'imported' }, [])).toBe('Imported');
  expect(frameWords({ ...next, changedFrom: { frameId: 'a', notes: [{ x: 0, y: 1, text: 'Blue' }] } }, [frame])).toBe('Changed from frame 1: Blue');
});
it('charges for every picture only with a numeric price', () => {
  expect(totalCost('$0.08', 4)).toBe('$0.32');
  expect(totalCost('your subscription', 2)).toBe('your subscription');
});
it('only clears the notes actually sent', () => {
  const draft = { direction: 'Red', notes: [] };
  changes.write('a', draft);
  const later = { ...draft, direction: 'Blue' };
  changes.write('a', later);
  changes.received('a', draft);
  expect(changes.read('a')).toBe(later);
  changes.received('a', later);
  expect(changes.read('a')).toBeUndefined();
});
it('limits the long side without enlarging small pictures', () => {
  expect(markedSize(2000, 4000)).toEqual({ width: 800, height: 1600 });
  expect(markedSize(320, 240)).toEqual({ width: 320, height: 240 });
});
