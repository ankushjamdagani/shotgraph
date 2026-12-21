import { useState, type ReactNode } from 'react';
import { VisualChoiceList, type VisualListVariant, type VisualChoice } from './visual-choice-list';
import { getMoodVisual } from './mood-visuals';
import { Textarea, Label } from './input';
import { Button } from './button';
import { PenLine, Sparkles } from 'lucide-react';

export const presetMoods = [
  {
    value: 'Intimate & Bittersweet',
    label: 'Intimate & Bittersweet',
    description: 'Quiet emotional truth, longing, and human vulnerability.',
  },
  {
    value: 'Hopeful & Resilient',
    label: 'Hopeful & Resilient',
    description: 'Earned warmth, perseverance, and quiet catharsis.',
  },
  {
    value: 'Brooding & Urgent',
    label: 'Brooding & Urgent',
    description: 'Heavy stakes, relentless pressure, and impending collision.',
  },
  {
    value: 'Tense & Suspenseful',
    label: 'Tense & Suspenseful',
    description: 'Slow-burn paranoia, unspoken threat, and tight control.',
  },
  {
    value: 'Melancholic & Haunting',
    label: 'Melancholic & Haunting',
    description: 'Lonely, meditative, eerie beauty that lingers.',
  },
  {
    value: 'Kinetic & Exhilarating',
    label: 'Kinetic & Exhilarating',
    description: 'High momentum, electric energy, and bold rhythm.',
  },
  {
    value: 'Wry & Satirical',
    label: 'Wry & Satirical',
    description: 'Sharp, dry humor, irony, and off-kilter tension.',
  },
  {
    value: 'Playful & Lighthearted',
    label: 'Playful & Lighthearted',
    description: 'Warm curiosity, charm, and effortless levity.',
  },
];

export interface MoodPickerProps {
  value: string;
  customMood?: string;
  onChange: (title: string, description: string) => void;
  onCustomMoodChange?: (text: string) => void;
  onCustomMoodCommit?: (text: string) => void;
  suggestion?: { title: string; desc: string };
  loading?: boolean;
  error?: boolean;
  hasIdea?: boolean;
  onRetry?: () => void;
  variant?: VisualListVariant;
  genre?: string;
  extraOptions?: ReactNode;
}

export function MoodPicker({
  value,
  customMood = '',
  onChange,
  onCustomMoodChange,
  onCustomMoodCommit,
  suggestion,
  loading,
  error,
  hasIdea,
  onRetry,
  variant = 'Arched fan',
  genre,
  extraOptions,
}: MoodPickerProps) {
  const [writing, setWriting] = useState(false);
  // Build options array with:
  // 1. AI Suggested card (if suggestion exists or loading)
  // 2. Curated Presets
  // The custom prompt input remains below the preset list.
  const options: VisualChoice[] = [];

  // 1. AI Suggested Card
  if (suggestion) {
    const visual = getMoodVisual(suggestion.title, suggestion.desc, genre);
    options.push({
      value: suggestion.title,
      label: suggestion.title,
      description: suggestion.desc,
      image: `/look-previews/${visual.image}`,
      grade: visual.grade,
      detail: `${visual.pace} · ${visual.light}`,
      badge: 'AI Suggested',
      isAiSuggested: true,
    });
  } else if (loading) {
    options.push({
      value: 'ai-analyzing',
      label: 'AI Reading Brief…',
      description: 'Extracting mood, pace, and lighting from your story concept…',
      isAiSuggested: true,
    });
  }

  // 2. Curated presets
  presetMoods.forEach((mood) => {
    // Avoid exact duplicate title if suggestion matches a preset title
    if (suggestion && mood.value.toLowerCase() === suggestion.title.toLowerCase()) return;
    const visual = getMoodVisual(mood.value, mood.description, genre);
    options.push({
      ...mood,
      image: `/look-previews/${visual.image}`,
      grade: visual.grade,
      detail: `${visual.pace} · ${visual.light}`,
    });
  });

  const isCustomActive = value === 'custom' || value === 'Custom prompt';

  const handleChoiceChange = (selectedKey: string) => {
    if (selectedKey === 'custom' || selectedKey === 'Custom prompt') {
      onChange('Custom prompt', customMood);
    } else if (suggestion && selectedKey === suggestion.title) {
      onChange(suggestion.title, suggestion.desc);
    } else {
      const found = presetMoods.find((m) => m.value === selectedKey);
      if (found) {
        onChange(found.value, found.description);
      } else {
        onChange(selectedKey, '');
      }
    }
  };

  const handleCustomTextChange = (text: string) => {
    onCustomMoodChange?.(text);
    if (!onCustomMoodCommit) {
      onChange(text.trim() ? 'Custom prompt' : '', text);
    }
  };

  return (
    <div className="space-y-4">
      {/* AI Suggestion status alert if error or retry available */}
      {hasIdea && !suggestion && !loading && (
        <div className="mx-auto flex max-w-[832px] items-center justify-between gap-3 rounded-lg border border-subtle bg-card/60 px-4 py-2 text-xs text-text-muted">
          <span className="flex items-center gap-2">
            <Sparkles className="size-3.5 text-accent-primary" />
            {error
              ? 'Could not connect for AI mood suggestions.'
              : 'Want AI to suggest a mood based on your brief?'}
          </span>
          {onRetry && (
            <Button variant="soft" size="sm" onClick={onRetry}>
              {error ? 'Retry AI' : 'Suggest mood'}
            </Button>
          )}
        </div>
      )}

      {/* Main Focus: Horizontal Cards Carousel (hidden while writing custom mood, matching StoryDeck) */}
      {!writing && (
        <VisualChoiceList
          label="Mood"
          value={isCustomActive ? 'custom' : value}
          variant={variant}
          onChange={handleChoiceChange}
          options={options}
        />
      )}

      {/* Extra options (e.g. Tone / Pacing) placed above custom prompt */}
      {extraOptions}

      {/* Custom Prompt Toggle & Editor (matching StoryDeck UI) */}
      <div className="mx-auto max-w-[832px] space-y-3 px-2 sm:px-4 pt-1">
        <Button
          type="button"
          variant="quiet"
          onClick={() => setWriting(!writing)}
          aria-expanded={writing}
        >
          <PenLine />
          {writing ? 'Back to mood options' : 'Or describe your own mood'}
        </Button>

        {writing && (
          <div className="space-y-3 animate-in fade-in slide-in-from-top-1 duration-200">
            <Label htmlFor="project-mood" className="block">
              Your mood direction
            </Label>
            <Textarea
              id="project-mood"
              rows={3}
              value={customMood}
              onChange={(e) => handleCustomTextChange(e.target.value)}
              placeholder="Describe your emotional direction, lighting tone, pacing, or film references…"
              autoFocus
            />
            <Button
              type="button"
              variant="secondary"
              disabled={!customMood.trim()}
              onClick={() => {
                if (onCustomMoodCommit) {
                  onCustomMoodCommit(customMood);
                } else {
                  onChange('Custom prompt', customMood);
                }
                setWriting(false);
              }}
            >
              Use my mood
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
