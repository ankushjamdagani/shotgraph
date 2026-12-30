import { describe, expect, it } from 'vitest';
import { newSince, takeCannot, takeRows, type TakeRequest } from '../../src/domain/takeRequest.js';

const request = (over: Partial<TakeRequest> = {}): TakeRequest => ({
  model: 'Wan', cannot: [], rows: takeRows({ action: 'Mara steps closer.', every: 'She is tired.' }), pictures: [{ role: 'frame', path: 'assets/a.png' }], ...over,
});

describe('takeRows', () => {
  it('keeps the order and leaves out what is empty', () => {
    expect(takeRows({ negative: 'text', this: '  ', action: ' Go. ' })).toEqual([{ key: 'action', text: 'Go.' }, { key: 'negative', text: 'text' }]);
  });
});

describe('newSince', () => {
  it('is empty for the same request, whatever the seed', () => {
    expect(newSince(request({ seed: 1 }), request({ seed: 2 }))).toEqual([]);
  });
  it('names what was added, changed and taken away', () => {
    const now = request({ model: 'Kling', rows: takeRows({ action: 'Mara steps closer.', this: 'Slower.' }), pictures: [{ role: 'end', path: 'assets/b.png' }] });
    expect(newSince(request(), now)).toEqual([
      { kind: 'model', text: 'Kling' },
      { kind: 'row', key: 'every' },
      { kind: 'row', key: 'this', text: 'Slower.' },
      { kind: 'picture', role: 'end' },
      { kind: 'picture', role: 'frame', gone: true },
    ]);
  });
});

describe('takeCannot', () => {
  it('says only what is missed', () => {
    expect(takeCannot({ unsupported: ['negativePrompt', 'width', 'fps', 'frames'], negative: '', notes: ['No move.'] })).toEqual(['No move.']);
    expect(takeCannot({ unsupported: ['negativePrompt', 'width', 'height', 'frames', 'durationSec'], negative: 'text', notes: [] }))
      .toEqual(['What to leave out is not sent.', 'It uses its own picture size.', 'It uses its own length.']);
  });
});
