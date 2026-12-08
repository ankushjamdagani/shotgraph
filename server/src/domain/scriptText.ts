export function scriptVisualAction(beats: unknown): string {
  if (!Array.isArray(beats)) return '';
  return beats.map(beat => typeof beat?.visualDescription === 'string' ? beat.visualDescription.trim() : '')
    .filter(Boolean).join('\n\n');
}
