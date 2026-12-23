import { useState } from 'react';
import { useHudDraft } from '../canvas/graph/HudDraftContext';

/** A shot nobody has described yet, described in its own frame. It saves by itself. */
export function DescribeShot({ label, action, onSave, onEditing }: {
  label: string;
  action: string;
  onSave: (text: string) => Promise<boolean>;
  /** The field stays while it is being written in, though the shot has its first words. */
  onEditing: (editing: boolean) => void;
}) {
  const [text, setText] = useState(action);
  const save = () => onSave(text.trim());
  const dirty = text.trim() !== action.trim();
  useHudDraft(dirty, save, { signature: text, rebases: true });
  return (
    <textarea
      aria-label={label}
      placeholder="What does this shot show?"
      value={text}
      maxLength={2000}
      onChange={(event) => setText(event.target.value)}
      onFocus={() => onEditing(true)}
      onBlur={() => {
        if (!dirty) return onEditing(false);
        void save().then((saved) => saved && onEditing(false));
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && !event.shiftKey) {
          event.preventDefault();
          event.currentTarget.blur();
        }
      }}
      className="size-full resize-none rounded-md border border-control bg-surface px-2 py-1.5 text-xs leading-[1.4] text-text-primary placeholder:text-text-muted focus:border-text-primary focus:outline-none"
    />
  );
}
