/** Format a millisecond timestamp relative to `now`: "Just now" (<1 min), "5 min ago", "3 h ago", then a short date. */
export function formatRelativeTime(ms: number, now = Date.now()): string {
  if (!Number.isFinite(ms) || ms <= 0) return 'Never';
  const diffMin = Math.floor(Math.max(0, now - ms) / 60_000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin} min ago`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} h ago`;
  const date = new Date(ms);
  const currentYear = new Date(now).getFullYear();
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(date.getFullYear() !== currentYear ? { year: 'numeric' } : {}),
  });
}
