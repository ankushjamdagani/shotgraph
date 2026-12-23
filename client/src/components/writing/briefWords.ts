import { BRIEF_FIELDS, creativeBriefSchema, type CreativeBrief } from '../../../../server/src/domain/creativeBrief';
import { KIND_GROUPS, MOOD_GROUPS, STYLE_GROUPS, type ChoiceGroup } from '../../../../server/src/domain/filmForm';

export type BriefField = typeof BRIEF_FIELDS[number];

const list = (...choices: string[]): readonly ChoiceGroup[] => [{ label: '', choices }];

export const BRIEF_CHOICES: Record<Exclude<BriefField, 'durationSec'>, readonly ChoiceGroup[]> = {
  kind: KIND_GROUPS,
  style: STYLE_GROUPS,
  mood: MOOD_GROUPS,
  genre: list('Action', 'Comedy', 'Drama', 'Fantasy', 'Horror', 'Mystery', 'Romance', 'Sci-fi', 'Thriller'),
  language: list('English', 'Hindi', 'Spanish', 'French', 'Japanese'),
  rules: [
    { label: 'Making it', choices: ['One location', 'One character', 'One continuous shot', 'Told in real time'] },
    { label: 'Words', choices: ['No dialogue', 'Narrator only', 'No text on screen'] },
    { label: 'Story', choices: ['Safe for children', 'No violence', 'Happy ending', 'Ends on a twist'] },
  ],
};

export const RUNTIME_PRESETS = [15, 30, 60, 180];
const MAX_RUNTIME = 86400;

/** "0:30", "1:15", "90:00". */
export function clockWords(sec: number) {
  if (!Number.isInteger(sec)) return `${sec}s`;
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

/** The next length up or down: by 5 seconds in the first minute, then 15 seconds, then whole minutes. */
export function stepRuntime(sec: number | undefined, by: 1 | -1) {
  if (sec === undefined) return 30;
  const near = by > 0 ? sec : sec - 0.001;
  const size = near < 60 ? 5 : near < 180 ? 15 : 60;
  const next = by > 0 ? (Math.floor(sec / size) + 1) * size : (Math.ceil(sec / size) - 1) * size;
  return Math.min(MAX_RUNTIME, Math.max(5, next));
}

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
  return seconds > 0 && seconds <= MAX_RUNTIME ? seconds : undefined;
}

export function briefWords(field: BriefField, value: CreativeBrief[BriefField]): string {
  if (typeof value === 'number') return runtimeWords(value);
  if (!value) return '';
  if (field !== 'language' && field !== 'rules' && !/^[A-Z][A-Z]/.test(value)) return value[0].toLowerCase() + value.slice(1);
  return value;
}

const RULE_BREAK = /\s*[,\n]\s*/;
/** The same words, whatever their case. */
const sameWords = (rule: string) => (other: string) => other.toLowerCase() === rule.toLowerCase();
const ruleList = (rules: string) => rules.split(RULE_BREAK).filter(Boolean);

export const hasRule = (rules: string, rule: string) => ruleList(rules).some(sameWords(rule));

/** Adds a rule after the ones already there, or takes it out. Rules the writer typed stay as they are. */
export function toggleRule(rules: string, rule: string): string {
  if (hasRule(rules, rule)) return ruleList(rules).filter(other => !sameWords(rule)(other)).join(', ');
  const kept = rules.trim().replace(/,$/, '');
  return kept ? `${kept}, ${rule}` : rule;
}

export function articleFor(words: string): 'A' | 'An' {
  return /^(?:[aeiou8]|1[18]\b)/i.test(words) ? 'An' : 'A';
}

export function storyDifferences(idea: CreativeBrief, own: CreativeBrief) {
  return BRIEF_FIELDS.filter(field => own[field] !== undefined && own[field] !== idea[field]);
}

/** The list's own spelling of a choice that was typed. */
const asListed = (field: Exclude<BriefField, 'durationSec'>, input: string) =>
  BRIEF_CHOICES[field].flatMap(({ choices }) => choices).find(sameWords(input)) ?? input;

export function parseBriefField(field: BriefField, text: string): { value?: CreativeBrief[BriefField]; error?: string } {
  const input = text.trim();
  if (!input) return {};
  const value = field === 'durationSec' ? parseRuntime(input) : asListed(field, input);
  if (value === undefined) return { error: 'Type a length, such as 45 seconds or 2 minutes.' };
  const parsed = creativeBriefSchema.safeParse({ [field]: value });
  if (parsed.success) return { value: parsed.data[field] };
  return { error: field === 'language' && input.length < 2
    ? 'Type at least 2 letters.' : parsed.error.issues[0].message };
}
