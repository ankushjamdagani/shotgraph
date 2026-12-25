import { expect, it } from 'vitest';
import { isUnedited } from './useSavedText';

it('sees no edit in the spaces that saving takes off, so an undone name shows', () => {
  expect(isUnedited('Maya ', 'Maya')).toBe(true);
  expect(isUnedited('Mia', 'Maya')).toBe(false);
});
