import { useId, useState } from 'react';
import { X } from 'lucide-react';
import { Input } from '../ui';

const same = (a: string, b: string) => a.toLocaleLowerCase() === b.toLocaleLowerCase();

/** Words kept as chips: tags, which suggest the ones in use, and other names. */
export function TagInput({
  label,
  addLabel,
  values,
  onChange,
  suggestions = [],
  disabled,
}: {
  label: string;
  addLabel: string;
  values: string[];
  /** False when it could not be saved; what was typed then stays in the field. */
  onChange: (values: string[]) => Promise<boolean>;
  suggestions?: string[];
  disabled?: boolean;
}) {
  const [text, setText] = useState('');
  const listId = useId();
  const open = suggestions.filter((tag) => !values.some((value) => same(value, tag)));

  const add = async (raw: string) => {
    const word = raw.trim().replace(/\s+/g, ' ');
    setText('');
    if (!word || values.some((value) => same(value, word))) return;
    // One tag has one spelling.
    const known = suggestions.find((tag) => same(tag, word)) ?? word;
    if (!(await onChange([...values, known]))) setText((now) => now || word);
  };

  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-1.5">
      {values.map((value) => (
        <span key={value} className="inline-flex h-7 max-w-full items-center rounded-md bg-card pl-2 text-xs text-text-primary">
          <span className="truncate">{value}</span>
          <button
            type="button"
            disabled={disabled}
            aria-label={`Remove ${value}`}
            onClick={() => void onChange(values.filter((entry) => entry !== value))}
            className="grid h-7 w-6 shrink-0 place-items-center rounded-md text-text-muted hover:text-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus"
          >
            <X className="size-3" aria-hidden="true" />
          </button>
        </span>
      ))}
      <Input
        value={text}
        disabled={disabled}
        aria-label={addLabel}
        placeholder={addLabel}
        maxLength={60}
        list={open.length ? listId : undefined}
        onChange={(event) => {
          const next = event.target.value;
          // A comma ends a word; so does picking a suggestion, which arrives whole.
          const picked = (event.nativeEvent as InputEvent).inputType === undefined || (event.nativeEvent as InputEvent).inputType === 'insertReplacementText';
          if (next.includes(',')) void add(next.slice(0, next.indexOf(',')));
          else if (picked && open.some((tag) => tag === next)) void add(next);
          else setText(next);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Enter') {
            event.preventDefault();
            void add(text);
          } else if (event.key === 'Backspace' && !text && values.length) {
            void onChange(values.slice(0, -1));
          }
        }}
        onBlur={() => void add(text)}
        className="h-7 w-28 flex-none border-dashed bg-transparent px-2 text-xs"
      />
      {open.length > 0 && (
        <datalist id={listId}>
          {open.map((tag) => <option key={tag} value={tag} />)}
        </datalist>
      )}
    </div>
  );
}
