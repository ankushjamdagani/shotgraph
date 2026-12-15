import { describe, expect, it } from 'vitest';
import { formatRelativeTime } from './relativeTime';

describe('formatRelativeTime', () => {
  const now = Date.parse('2026-12-16T12:00:00Z');
  const ago = (ms: number) => now - ms;

  it('returns Never for invalid or zero timestamps', () => {
    expect(formatRelativeTime(0, now)).toBe('Never');
    expect(formatRelativeTime(Number.NaN, now)).toBe('Never');
  });

  it('returns Just now under 1 minute or for slight future timestamps', () => {
    expect(formatRelativeTime(ago(0), now)).toBe('Just now');
    expect(formatRelativeTime(ago(59_000), now)).toBe('Just now');
    expect(formatRelativeTime(now + 10_000, now)).toBe('Just now');
  });

  it('returns minutes ago up to 59 minutes', () => {
    expect(formatRelativeTime(ago(60_000), now)).toBe('1 min ago');
    expect(formatRelativeTime(ago(5 * 60_000), now)).toBe('5 min ago');
    expect(formatRelativeTime(ago(59 * 60_000), now)).toBe('59 min ago');
  });

  it('returns hours ago up to 23 hours', () => {
    expect(formatRelativeTime(ago(60 * 60_000), now)).toBe('1 h ago');
    expect(formatRelativeTime(ago(3 * 60 * 60_000), now)).toBe('3 h ago');
    expect(formatRelativeTime(ago(23 * 60 * 60_000), now)).toBe('23 h ago');
  });

  it('returns a short date after 24 hours', () => {
    const twoDaysAgo = ago(2 * 24 * 60 * 60_000);
    const expectedSameYear = new Date(twoDaysAgo).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    expect(formatRelativeTime(twoDaysAgo, now)).toBe(expectedSameYear);

    const lastYear = Date.parse('2025-11-10T12:00:00Z');
    const expectedDiffYear = new Date(lastYear).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
    expect(formatRelativeTime(lastYear, now)).toBe(expectedDiffYear);
  });
});
