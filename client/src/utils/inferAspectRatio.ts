const VERTICAL_KEYWORDS = /\b(reels?|tiktok|shorts|instagram|vertical)\b/i;
const WIDESCREEN_KEYWORDS = /\b(film|movie|cinematic|trailer|widescreen|scene)\b/i;

export function inferAspectRatio(idea: string): '9:16' | '16:9' | null {
  if (VERTICAL_KEYWORDS.test(idea)) return '9:16';
  if (WIDESCREEN_KEYWORDS.test(idea)) return '16:9';
  return null;
}
