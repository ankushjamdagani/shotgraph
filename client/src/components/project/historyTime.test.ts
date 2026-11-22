import { describe, expect, it } from 'vitest';
import { formatHistoryTime } from './historyTime';
const now = Date.parse('2026-11-22T12:00:00Z');
const ago = (seconds: number) => new Date(now - seconds * 1000).toISOString();
describe('history timestamps', () => {
  it('uses readable relative labels across minute, hour and day boundaries', () => {
    expect(formatHistoryTime(ago(59), now)).toBe('Just now');
    expect(formatHistoryTime(ago(60), now)).toBe('1 minute ago');
    expect(formatHistoryTime(ago(120), now)).toBe('2 minutes ago');
    expect(formatHistoryTime(ago(3600), now)).toBe('1 hour ago');
    expect(formatHistoryTime(ago(7200), now)).toBe('2 hours ago');
    expect(formatHistoryTime(ago(86400), now)).toBe('Yesterday');
    expect(formatHistoryTime(ago(86400 * 6), now)).toBe('6 days ago');
  });
  it('falls back to calendar dates for older edits and tolerates small clock differences', () => {
    expect(formatHistoryTime(ago(-30), now)).toBe('Just now');
    expect(formatHistoryTime(ago(86400 * 8), now)).toBe(new Date(ago(86400 * 8)).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }));
    expect(formatHistoryTime('invalid', now)).toBe('Unknown time');
  });
});
