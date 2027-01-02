import { describe, expect, it } from 'vitest';
import { canMake, inSentence, mainButton, takeState, type TakeSituation } from './takeState';

const shown = { code: false, playable: true, archived: false, inFilm: false };
const at = (over: Partial<TakeSituation> = {}): TakeSituation => ({ frameApproved: true, making: false, failed: false, ...over });
const older = { kind: 'take_camera', redoKind: 'take' } as const;
const olderFrame = { kind: 'frame_plan', redoKind: 'frame' } as const;

describe('takeState', () => {
  it.each([
    ['no-frame', 'frame', at({ frameApproved: false })],
    ['first', 'make', at()],
    ['making', undefined, at({ making: true })],
    ['making', 'go', at({ making: true, take: shown })],
    ['failed', undefined, at({ failed: true })],
    ['failed', 'use', at({ failed: true, take: shown })],
    ['pick', 'use', at({ take: shown })],
    ['done', 'go', at({ take: { ...shown, inFilm: true } })],
    ['older', 'use', at({ take: shown, flag: older })],
    // It is in the film already, and still has to be kept.
    ['older', 'use', at({ take: { ...shown, inFilm: true }, flag: older })],
    ['done', 'use', at({ take: { ...shown, inFilm: true }, flag: olderFrame })],
    ['first', undefined, at({ owed: true })],
    ['code', 'open-code', at({ frameApproved: false, take: { ...shown, code: true, playable: false } })],
    ['code', 'use', at({ take: { ...shown, code: true } })],
    // An imported take needs no frame.
    ['pick', 'use', at({ frameApproved: false, take: shown })],
    ['pick', undefined, at({ take: { ...shown, archived: true } })],
  ] as const)('%s asks to %s', (state, main, situation) => {
    expect(takeState(situation)).toBe(state);
    expect(mainButton(situation)).toBe(main);
  });

  it('makes no take from an older frame, and never two at once', () => {
    expect(canMake(at())).toBe(true);
    expect(canMake(at({ flag: older }))).toBe(true);
    expect(canMake(at({ flag: olderFrame }))).toBe(false);
    expect(canMake(at({ making: true }))).toBe(false);
    expect(canMake(at({ owed: true }))).toBe(false);
  });
});

it('writes a take in a sentence', () => {
  expect(inSentence('Take 2')).toBe('take 2');
  expect(inSentence('Take the lamp')).toBe('Take the lamp');
});
