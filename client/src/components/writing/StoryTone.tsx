import { useState } from 'react';
import { PACING_SUGGESTIONS, TONE_SUGGESTIONS } from '../canvas/hud/directionSuggestions';
import { FocusSuggestions } from './FocusSuggestions';
import { AutoGrowTextarea } from './IdeaEditor';

export function StoryTone({
  feel,
  mood,
  pace,
  onChangeFeel,
  onChangePace,
}: {
  feel: string;
  /** The brief's mood, which holds until the story says how it feels. */
  mood?: string;
  pace: string;
  onChangeFeel: (feel: string) => void;
  onChangePace: (pace: string) => void;
}) {
  const [feelFocused, setFeelFocused] = useState(false);
  const [paceFocused, setPaceFocused] = useState(false);

  return (
    <div className="grid gap-y-4 [@container_(min-width:860px)]:grid-cols-[minmax(0,3fr)_minmax(0,4fr)]">
      <div className="relative space-y-1.5 [@container_(min-width:860px)]:pr-9">
        <label htmlFor="write-story-feel" className="block text-sm text-text-muted">
          Feel
        </label>
        <AutoGrowTextarea
          id="write-story-feel"
          rows={1}
          maxLength={500}
          value={feel}
          onFocus={() => setFeelFocused(true)}
          onBlur={() => setFeelFocused(false)}
          onChange={(e) => onChangeFeel(e.target.value)}
          placeholder={mood ? `${mood}, from the brief` : 'How should the film feel?'}
          className="w-full bg-transparent text-writing text-text-primary placeholder:text-text-muted/50 focus:outline-none"
        />
        {feelFocused && (
          <div className="absolute left-0 right-0 top-full z-20 mt-1 rounded-lg border border-subtle bg-surface p-2 shadow-lg">
            <FocusSuggestions items={TONE_SUGGESTIONS} activeValue={feel} onPick={onChangeFeel} />
          </div>
        )}
      </div>

      <div className="relative space-y-1.5 [@container_(min-width:860px)]:pr-9">
        <label htmlFor="write-story-pace" className="block text-sm text-text-muted">
          Pace
        </label>
        <AutoGrowTextarea
          id="write-story-pace"
          rows={1}
          maxLength={500}
          value={pace}
          onFocus={() => setPaceFocused(true)}
          onBlur={() => setPaceFocused(false)}
          onChange={(e) => onChangePace(e.target.value)}
          placeholder="e.g. Unhurried, 4–8s shots with 1.5s holds"
          className="w-full bg-transparent text-writing text-text-primary placeholder:text-text-muted/50 focus:outline-none"
        />
        {paceFocused && (
          <div className="absolute left-0 right-0 top-full z-20 mt-1 rounded-lg border border-subtle bg-surface p-2 shadow-lg">
            <FocusSuggestions items={PACING_SUGGESTIONS} activeValue={pace} onPick={onChangePace} />
          </div>
        )}
      </div>
    </div>
  );
}
