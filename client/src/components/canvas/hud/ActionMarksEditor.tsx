import { Flag, Trash2 } from 'lucide-react';
import {
  invalidActionMarks,
  sortActionMarks,
  type ActionMark,
} from '../../../../../server/src/domain/generationTiming';
import { Button, IconButton } from '../../ui/button';
import { Input } from '../../ui/input';

export interface ActionMarksEditorProps {
  marks: ActionMark[];
  durationSec: number;
  playheadSec: number;
  onChange: (marks: ActionMark[]) => void;
  disabled?: boolean;
}

function nextMarkId(): string {
  return `mark_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

/** Adds a mark at the playhead (clamped to the cut); unchanged when the cut has no length. */
export function markAtPlayhead(marks: ActionMark[], durationSec: number, playheadSec: number, id = nextMarkId()): ActionMark[] {
  if (!(durationSec > 0)) return marks;
  const atSec = Number(Math.max(0, Math.min(durationSec, playheadSec)).toFixed(2));
  return sortActionMarks([...marks, { id, label: `Action ${marks.length + 1}`, atSec }]);
}

export function ActionMarksEditor({
  marks,
  durationSec,
  playheadSec,
  onChange,
  disabled = false,
}: ActionMarksEditorProps) {
  const sorted = sortActionMarks(marks);
  const outOfBoundsIds = new Set(invalidActionMarks(sorted, durationSec).map(mark => mark.id));
  const clampedPlayhead = Number(Math.max(0, Math.min(durationSec || 0, playheadSec)).toFixed(2));

  const addAtPlayhead = () => {
    if (disabled || !(durationSec > 0)) return;
    onChange(markAtPlayhead(marks, durationSec, playheadSec));
  };

  const renameMark = (id: string, label: string) => {
    onChange(marks.map(mark => (mark.id === id ? { ...mark, label } : mark)));
  };

  const deleteMark = (id: string) => {
    onChange(marks.filter(mark => mark.id !== id));
  };

  return (
    <section aria-label="Action marks" className="space-y-2 rounded-lg border border-subtle p-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium text-text-primary">Action marks</span>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={disabled || !(durationSec > 0)}
          onClick={addAtPlayhead}
        >
          <Flag aria-hidden className="mr-1 size-3.5" />
          Mark action at playhead ({clampedPlayhead.toFixed(2)}s)
        </Button>
      </div>
      {sorted.length === 0 ? (
        <p className="text-text-muted">Scrub to a key beat and mark when the action happens.</p>
      ) : (
        <ul className="space-y-1.5" aria-label="Action mark list">
          {sorted.map(mark => {
            const outOfBounds = outOfBoundsIds.has(mark.id);
            return (
              <li key={mark.id} className="flex items-center gap-2">
                <span className="w-14 shrink-0 font-mono text-text-muted">{mark.atSec.toFixed(2)}s</span>
                <Input
                  type="text"
                  aria-label={`Action mark label at ${mark.atSec.toFixed(2)}s`}
                  value={mark.label}
                  disabled={disabled}
                  onChange={event => renameMark(mark.id, event.target.value)}
                  className="h-7 min-w-0 flex-1 text-xs"
                />
                {outOfBounds && (
                  <span role="status" className="shrink-0 text-danger">
                    Outside {durationSec.toFixed(2)}s
                  </span>
                )}
                <IconButton
                  type="button"
                  size="icon-sm"
                  label={`Delete mark ${mark.label}`}
                  disabled={disabled}
                  onClick={() => deleteMark(mark.id)}
                >
                  <Trash2 className="size-3.5" />
                </IconButton>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
