import { useState, type KeyboardEvent } from 'react';
import { Check, Minus, Plus } from 'lucide-react';
import { BRIEF_LABELS, type CreativeBrief } from '../../../../server/src/domain/creativeBrief';
import { cn } from '../ui/cn';
import { BRIEF_CHOICES, clockWords, hasRule, RUNTIME_PRESETS, stepRuntime, type BriefField } from './briefWords';

interface MenuProps {
  text: string;
  error: string;
  onText: (text: string) => void;
  /** Saves what is typed and closes. */
  onSubmit: () => void;
}

const HEADING = 'px-3 pb-1 pt-2.5 text-xs text-text-muted';
const ROW =
  'flex w-full items-center justify-between gap-3 rounded-md px-3 py-1.5 text-left text-sm text-text-primary transition-colors hover:bg-hover focus-visible:bg-hover focus-visible:outline-none aria-pressed:bg-hover motion-reduce:transition-none';

const submitOnEnter = (onSubmit: () => void) => (event: KeyboardEvent) => {
  if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.shiftKey) return;
  event.preventDefault();
  onSubmit();
};

/** Down from the box goes into the list, and up and down move along it. */
function walkChoices(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  const target = event.target as HTMLElement;
  if (target instanceof HTMLTextAreaElement) return;
  const stops = [...event.currentTarget.querySelectorAll<HTMLElement>('input, [data-choice]')];
  const next = stops[stops.indexOf(target) + (event.key === 'ArrowDown' ? 1 : -1)];
  if (!next) return;
  event.preventDefault();
  next.focus();
}

/** A list to search, that also takes words of the writer's own. Rules are written in full, and several can be on. */
export function ChoiceMenu({ field, value, text, error, onText, onSubmit, onPick }: MenuProps & {
  field: Exclude<BriefField, 'durationSec'>;
  value?: string;
  onPick: (choice: string) => void;
}) {
  const rules = field === 'rules';
  const typed = text.trim();
  const query = rules ? '' : typed.toLowerCase();
  const isOn = (choice: string) => (rules ? hasRule(text, choice) : choice.toLowerCase() === value?.toLowerCase());
  const all = BRIEF_CHOICES[field];
  const groups = all
    .map(({ label, choices }) => ({ label, choices: choices.filter((choice) => choice.toLowerCase().includes(query)) }))
    .filter(({ choices }) => choices.length);
  const known = (words: string) => all.some(({ choices }) => choices.some((choice) => choice.toLowerCase() === words.toLowerCase()));
  const own = !rules && !query && value && !known(value) ? value : undefined;
  const row = (choice: string, words: string = choice) => (
    <button type="button" key={choice} data-choice aria-pressed={isOn(choice)} className={ROW} onClick={() => onPick(choice)}>
      <span className="min-w-0 break-words">{words}</span>
      {isOn(choice) && <Check aria-hidden="true" className="size-3.5 shrink-0" />}
    </button>
  );
  const box = {
    'aria-label': BRIEF_LABELS[field],
    'aria-invalid': !!error,
    value: text,
    onKeyDown: submitOnEnter(onSubmit),
    className: 'block w-full resize-none bg-transparent px-3.5 py-3 text-sm text-text-primary [field-sizing:content] placeholder:text-text-muted focus:outline-none',
  };
  return (
    <div onKeyDown={walkChoices}>
      <div className="border-b border-subtle">
        {rules
          ? <textarea rows={1} placeholder="Write a rule, or pick some" {...box} onChange={(event) => onText(event.target.value)} />
          : <input placeholder="Search or type your own" {...box} onChange={(event) => onText(event.target.value)} />}
      </div>
      {error && <div role="alert" className="px-3.5 pt-2 text-xs text-warning">{error}</div>}
      <div role="group" aria-label={BRIEF_LABELS[field]} className="max-h-72 overflow-y-auto overscroll-contain p-1.5">
        {own && row(own)}
        {groups.map(({ label, choices }) => (
          <div key={label || 'all'}>
            {label && <div className={HEADING}>{label}</div>}
            {choices.map((choice) => row(choice))}
          </div>
        ))}
        {query && !known(typed) && row(typed, `Use “${typed}”`)}
      </div>
    </div>
  );
}

/** The length: a step at a time, one of the usual ones, or typed. */
export function RuntimeMenu({ value, text, error, onText, onSubmit, onStep, onPick }: MenuProps & {
  value: CreativeBrief['durationSec'];
  /** Saves and keeps the menu open. */
  onStep: (seconds: number) => void;
  onPick: (seconds: number) => void;
}) {
  const [typing, setTyping] = useState(false);
  const button = 'grid h-9 place-items-center rounded-md bg-hover text-sm text-text-primary transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-40 motion-reduce:transition-none';
  return (
    <div className="space-y-3 p-3.5">
      <div className="flex items-center gap-2">
        <button type="button" aria-label="Shorter" disabled={value !== undefined && stepRuntime(value, -1) === value}
          onClick={() => onStep(stepRuntime(value, -1))} className={cn(button, 'w-10 shrink-0')}><Minus aria-hidden="true" size={15} /></button>
        <input aria-label={BRIEF_LABELS.durationSec} aria-invalid={!!error} value={text} placeholder="0:30"
          onChange={(event) => { setTyping(true); onText(event.target.value); }}
          onKeyDown={submitOnEnter(onSubmit)}
          className={cn('min-w-0 flex-1 bg-transparent text-center tabular-nums text-text-primary placeholder:text-text-muted/60 focus:outline-none', typing && text.length > 6 ? 'text-writing' : 'text-section')} />
        <button type="button" aria-label="Longer" disabled={value !== undefined && stepRuntime(value, 1) === value}
          onClick={() => onStep(stepRuntime(value, 1))} className={cn(button, 'w-10 shrink-0')}><Plus aria-hidden="true" size={15} /></button>
      </div>
      <div role="group" aria-label="Usual lengths" className="grid grid-cols-4 gap-1.5">
        {RUNTIME_PRESETS.map((seconds) => (
          <button key={seconds} type="button" data-choice aria-pressed={value === seconds} onClick={() => onPick(seconds)}
            className={cn(button, 'aria-pressed:bg-[var(--action-primary)] aria-pressed:text-[var(--action-primary-text)]')}>
            {clockWords(seconds)}
          </button>
        ))}
      </div>
      {error
        ? <div role="alert" className="text-xs text-warning">{error}</div>
        : <p className="text-xs text-text-muted">Or type “90 seconds”, “2 min”</p>}
    </div>
  );
}
