import { BRIEF_FIELDS, creativeBriefSchema, type CreativeBrief } from '../../../../server/src/domain/creativeBrief';
import { PROJECT_MODES } from '../../../../server/src/domain/screenplay';

export type BriefField = typeof BRIEF_FIELDS[number];

export const BRIEF_CHOICES: Record<BriefField, readonly string[]> = {
  mode: PROJECT_MODES,
  durationSec: ['15-second', '30-second', '60-second', '3-minute'],
  genre: ['Mystery', 'Comedy', 'Drama', 'Horror', 'Sci-fi'],
  language: ['English', 'Hindi', 'Spanish', 'French'],
  rules: ['One location', 'No dialogue', 'Safe for children'],
};

export function runtimeWords(sec: number) {
  return sec >= 120 && sec % 60 === 0 ? sec / 60 + '-minute' : sec + '-second';
}

export function parseRuntime(text: string) {
  const input = text.trim().toLowerCase();
  const clock = /^(\d+):([0-5]\d)$/.exec(input);
  const amount = /^(\d+(?:\.\d+)?)(?:[ -]?(s|sec|seconds?|m|min|minutes?|h|hr|hours?))?$/.exec(input);
  if (!clock && !amount) return undefined;
  const unit = amount?.[2]?.[0];
  const seconds = clock ? Number(clock[1]) * 60 + Number(clock[2])
    : Number(amount?.[1]) * (unit === 'h' ? 3600 : unit === 'm' ? 60 : 1);
  return seconds > 0 && seconds <= 86400 ? seconds : undefined;
}

export function briefWords(field: BriefField, value: CreativeBrief[BriefField]): string {
  if (typeof value === 'number') return runtimeWords(value);
  if (!value) return '';
  if (field === 'mode') return value.replaceAll('_', ' ');
  if (field === 'genre' && !/^[A-Z][A-Z]/.test(value)) return value[0].toLowerCase() + value.slice(1);
  return value;
}

export function articleFor(words: string): 'A' | 'An' {
  return /^(?:[aeiou8]|1[18]\b)/i.test(words) ? 'An' : 'A';
}

export function storyDifferences(idea: CreativeBrief, own: CreativeBrief) {
  return BRIEF_FIELDS.filter(field => own[field] !== undefined && own[field] !== idea[field]);
}

export function parseBriefField(field: BriefField, text: string): { value?: CreativeBrief[BriefField]; error?: string } {
  const input = text.trim();
  if (!input) return {};
  const value = field === 'durationSec' ? parseRuntime(input) : input;
  if (value === undefined) return { error: 'Type a length, such as 45 seconds or 2 minutes.' };
  const parsed = creativeBriefSchema.safeParse({ [field]: value });
  if (parsed.success) return { value: parsed.data[field] };
  return { error: field === 'language' && input.length < 2
    ? 'Type at least 2 letters.' : parsed.error.issues[0].message };
}
