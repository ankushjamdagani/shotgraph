/**
 * Reads style prose for intent. A word matching `pattern` counts as asked-for unless the text rules it out:
 * "no …", "not …", "without …", "avoid …", "non-…", a "Key: No/false/off" value, or a STYLE.md negative
 * constraint line ("- ❌ …"). Returns true / false when the text asks for or rules out the idea, undefined when
 * it does not mention it.
 */
const NEGATED_BEFORE = /(?:\b(?:no|not|never|without|avoid|avoiding|instead of|rather than)\s+(?:[\w'-]+\s+){0,3}|\bnon-?)$/i;
const NEGATIVE_VALUE_AFTER = /^\W{0,3}\s*(?::|=|-)?\s*(?:no|false|off|none|disabled)\b/i;
const POSITIVE_VALUE_AFTER = /^\W{0,3}\s*(?::|=|-)\s*(?:yes|true|on|enabled)\b/i;
const NEGATIVE_LINE = /^\s*(?:[-*]\s*)?(?:❌|✗|✘|🚫)/u;

export function mentionInProse(text: string, pattern: RegExp): boolean | undefined {
  const global = pattern.global ? pattern : new RegExp(pattern.source, `${pattern.flags}g`);
  let affirmed = false, negated = false;
  for (const match of text.matchAll(global)) {
    const lineStart = text.lastIndexOf('\n', match.index) + 1;
    const before = text.slice(Math.max(lineStart, match.index - 60), match.index);
    const after = text.slice(match.index + match[0].length, match.index + match[0].length + 20);
    if (NEGATIVE_LINE.test(text.slice(lineStart, match.index)) || NEGATIVE_VALUE_AFTER.test(after) || NEGATED_BEFORE.test(before)) negated = true;
    else if (POSITIVE_VALUE_AFTER.test(after) || !/^\W{0,3}\s*[:=]/.test(after)) affirmed = true;
  }
  return affirmed ? true : negated ? false : undefined;
}

/** The text asks for the idea (a negated or ruled-out mention does not count). */
export const asksFor = (text: string, pattern: RegExp) => mentionInProse(text, pattern) === true;
