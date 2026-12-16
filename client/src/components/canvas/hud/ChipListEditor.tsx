import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { Button, Input } from '../../ui';
import { cn } from '../../ui/cn';

export function ChipListEditor({
  value,
  onChange,
  suggestions,
  placeholder = 'Add item to avoid…',
  inputLabel,
}: {
  value: string[];
  onChange: (next: string[]) => void;
  suggestions?: readonly string[];
  placeholder?: string;
  /** Accessible name of the text field; the placeholder is used when omitted. */
  inputLabel?: string;
}) {
  const [input, setInput] = useState('');

  const addItems = (raw: string) => {
    const parts = raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!parts.length) {
      setInput('');
      return;
    }
    const next = [...value];
    for (const part of parts) {
      if (!next.some((g) => g.toLowerCase() === part.toLowerCase())) {
        next.push(part);
      }
    }
    onChange(next);
    setInput('');
  };

  const removeAt = (index: number) => {
    onChange(value.filter((_, idx) => idx !== index));
  };

  return (
    <div className="space-y-2">
      {value.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {value.map((guard, index) => (
            <span
              key={`${guard}-${index}`}
              className="inline-flex items-center gap-1 rounded-full border border-subtle bg-card px-2.5 py-0.5 text-xs text-text-primary"
            >
              <span>{guard}</span>
              <button
                type="button"
                onClick={() => removeAt(index)}
                className="rounded-full p-0.5 text-text-muted transition hover:text-text-primary"
                aria-label={`Remove ${guard}`}
              >
                <X className="size-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      <div className="flex items-center gap-1.5">
        <Input
          maxLength={300}
          className="h-8 text-xs"
          value={input}
          aria-label={inputLabel ?? placeholder}
          placeholder={placeholder}
          onChange={(e) => setInput(e.target.value)}
          onBlur={() => {
            if (input.trim()) addItems(input);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault();
              addItems(input);
            }
          }}
        />
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => addItems(input)}
          disabled={!input.trim()}
        >
          <Plus className="size-3.5" />
          Add
        </Button>
      </div>

      {suggestions && suggestions.length > 0 && (
        <div className="flex flex-wrap gap-1 pt-0.5">
          {suggestions.map((item) => {
            const active = value.some((g) => g.toLowerCase() === item.toLowerCase());
            return (
              <button
                key={item}
                type="button"
                onClick={() => addItems(item)}
                className={cn(
                  'rounded-full border px-2 py-0.5 text-[11px] transition',
                  active
                    ? 'border-text-primary bg-card text-text-primary'
                    : 'border-subtle text-text-muted hover:border-text-muted hover:text-text-primary',
                )}
              >
                {item}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
