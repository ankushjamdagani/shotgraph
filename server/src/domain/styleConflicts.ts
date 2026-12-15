// A negative constraint that describes the look the project asks for. Projects made by the old wizard filed look
// lines ("Stylised 3D animated feature look…", "Lisbon: azulejo blues, tram yellow…") under negative constraints,
// so every prompt told the model to avoid the film's own look. A real negative is phrased as one ("No …",
// "Never …", "Avoid …"); a line phrased as a description that shares the look's words is almost certainly misfiled.

export interface StyleConflict {
  negative: string;
  /** Look words the negative line repeats. */
  shared: string[];
}

export interface StyleConflictSource {
  direction: 'shot' | 'board';
  nodeId: string;
}

function fnv1a(input: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/**
 * Browser-safe, order- and case-insensitive fingerprint of a conflict set.
 * Used to verify that an approval acknowledgement still matches the current conflicts.
 */
export function conflictFingerprint(conflicts: readonly StyleConflict[]): string {
  const entries = conflicts
    .map((conflict) => {
      const negative = conflict.negative.trim().toLowerCase().replace(/\s+/g, ' ');
      const shared = [...new Set(conflict.shared.map((word) => word.trim().toLowerCase()).filter(Boolean))].sort();
      return `${negative}|${shared.join(',')}`;
    })
    .sort();
  return fnv1a(entries.join('\n'));
}

const NEGATED = /^\s*(?:no|not|never|avoid|don'?t|do not|without|zero|nothing|exclude|ban|anti)\b/i;
// Words that say nothing about a specific look: sharing them is not a conflict.
const GENERIC = new Set([
  'look', 'style', 'styled', 'shot', 'shots', 'light', 'lighting', 'color', 'colour', 'colors', 'colours', 'film', 'frame',
  'with', 'image', 'render', 'rendering', 'soft', 'clean', 'feature', 'scene', 'warm', 'cool', 'high', 'deep', 'every',
  'that', 'this', 'from', 'into', 'over', 'very', 'like', 'only', 'more', 'less', 'surface', 'surfaces', 'tone', 'tones',
]);

function stem(word: string): string {
  return word.replace(/is(e|ed|ing)$/, 'iz$1').replace(/(?<=..)(es|s)$/, '');
}

/** Stem → the word as written, for every specific word in the text. */
function terms(text: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const word of text.toLowerCase().match(/[a-z][a-z0-9]{3,}/g) ?? []) {
    if (!GENERIC.has(word) && !found.has(stem(word))) found.set(stem(word), word);
  }
  return found;
}

/** Negative lines that read as the requested look: not phrased as a negation and sharing at least two of its words. */
export function negativeStyleConflicts(negatives: readonly string[] | undefined, lookTexts: ReadonlyArray<string | undefined>): StyleConflict[] {
  const look = terms(lookTexts.filter(Boolean).join(' '));
  if (!look.size) return [];
  return (negatives ?? []).flatMap(negative => {
    if (NEGATED.test(negative)) return [];
    const shared = [...terms(negative)].filter(([key]) => look.has(key)).map(([, word]) => word);
    return shared.length >= 2 ? [{ negative, shared }] : [];
  });
}
