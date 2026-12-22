import { mentionInProse } from './proseIntent.js';

const MONOCHROME_WORDS = /\b(?:black[\s-]+and[\s-]+white|b&w|b\/w|monochrome|monochromatic|greyscale|grayscale)\b/gi;
/** true / false when the text asks for or rules out black-and-white, undefined when it does not say. */
export function monochromeInProse(text: string): boolean | undefined {
  return mentionInProse(text, MONOCHROME_WORDS);
}
