import React from 'react';
import { Loader2, Sparkles } from 'lucide-react';

export interface RefineBarProps {
  mode?: 'refine' | 'generate';
  prompt?: string;
  onPromptChange?: (value: string) => void;
  placeholder?: string;
  onSubmit: () => void;
  running?: boolean;
  disabled?: boolean;
  submitLabel?: string;
  runningLabel?: string;
  className?: string;
  trailingAction?: React.ReactNode;
}

export const RefineBar: React.FC<RefineBarProps> = ({
  mode = 'refine',
  prompt = '',
  onPromptChange,
  placeholder = 'Steer...',
  onSubmit,
  running = false,
  disabled = false,
  submitLabel,
  runningLabel,
  className = '',
  trailingAction,
}) => {
  const buttonLabel = running
    ? runningLabel ?? (mode === 'generate' ? 'Generating…' : 'Refining…')
    : submitLabel ?? (mode === 'generate' ? 'Generate' : 'Refine');

  return (
    <div className={`flex items-center gap-1.5 ${className}`}>
      {mode === 'refine' && onPromptChange && (
        <input
          type="text"
          disabled={running}
          value={prompt}
          onChange={(e) => onPromptChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !running && !disabled) {
              e.preventDefault();
              onSubmit();
            }
          }}
          placeholder={placeholder}
          className="flex-1 min-w-0 h-7 px-2.5 rounded-lg bg-card border border-subtle text-xs text-text-primary placeholder:text-text-muted focus:border-text-primary focus:outline-none transition"
        />
      )}

      <button
        type="button"
        onClick={onSubmit}
        disabled={running || disabled}
        className={`shrink-0 h-7 inline-flex items-center gap-1 px-2.5 rounded-lg bg-card hover:bg-surface border border-subtle text-[11px] font-mono text-text-primary transition disabled:opacity-50 ${
          mode === 'generate' ? 'ml-auto' : ''
        }`}
      >
        {running ? <Loader2 className="size-3 animate-spin" /> : <Sparkles className="size-3" />}
        <span>{buttonLabel}</span>
      </button>
      {trailingAction}
    </div>
  );
};
