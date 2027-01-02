import { expect, it } from 'vitest';
import { changePrompt } from '../../src/services/frameChange.js';

it('keeps exact position in words even if there is no marked copy', () => {
  const input = { frameId: 'f', direction: 'Warm light', notes: [{ x: .22, y: .31, text: 'Remove lamp' }] };
  expect(changePrompt(input, true)).toContain('1. upper left, 22% from the left, 31% from the top: Remove lamp');
  expect(changePrompt(input, true)).toContain('None of the numbers or circles');
  expect(changePrompt(input, false)).not.toContain('Picture 2');
  expect(changePrompt(input, false)).toContain('Warm light');
  expect(changePrompt(input, false)).toContain('upper left');
});
