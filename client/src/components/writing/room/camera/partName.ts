const MODIFIERS = new Set([
  'left', 'right', 'front', 'back', 'rear', 'top', 'bottom',
  'north', 'south', 'east', 'west', 'upper', 'lower', 'inner', 'outer',
]);

/**
 * Turns a part or thing id (e.g. `wall.right`, `phone.handset`) into a plain readable name.
 * Leaves already-readable display names (without `.` or `_`) as-is.
 */
export function partName(id: string): string {
  const trimmed = id.trim();
  if (!trimmed) return '';
  if (!trimmed.includes('.') && !trimmed.includes('_')) return trimmed;
  const segments = trimmed
    .split('.')
    .map((part) => part.replace(/[_-]+/g, ' ').trim().toLowerCase())
    .filter(Boolean);
  if (!segments.length) return trimmed;
  if (segments.length >= 2 && MODIFIERS.has(segments[segments.length - 1]!)) {
    const mod = segments.pop()!;
    segments.splice(segments.length - 1, 0, mod);
  }
  const joined = segments.join(' ');
  return joined.charAt(0).toUpperCase() + joined.slice(1);
}
