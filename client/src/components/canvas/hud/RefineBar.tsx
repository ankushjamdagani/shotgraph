import React from 'react';
import { Loader2, Sparkles } from 'lucide-react';
import { toast } from '../../../services/toastService';
import { AiActionButton } from '../../ai/AiActionButton';
import type { AiActionState } from '../../ai/useAiAction';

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
  aiAction?: AiActionState;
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
  aiAction,
}) => {
  const idleLabel = submitLabel ?? (mode === 'generate' ? 'Generate' : 'Refine');
  const activeLabel = runningLabel ?? (mode === 'generate' ? 'Generating…' : 'Refining…');
  const buttonLabel = running ? activeLabel : idleLabel;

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
              if (aiAction && !aiAction.ready) {
                toast.error(aiAction.unavailableReason || 'Choose a model first.');
                return;
              }
              onSubmit();
            }
          }}
          placeholder={placeholder}
          className="flex-1 min-w-0 h-7 px-2.5 rounded-lg bg-card border border-subtle text-xs text-text-primary placeholder:text-text-muted focus:border-text-primary focus:outline-none transition"
        />
      )}

      {aiAction ? (
        <AiActionButton
          action={aiAction}
          label={idleLabel}
          busyLabel={activeLabel}
          busy={running}
          disabled={disabled}
          size="sm"
          onClick={onSubmit}
          className={mode === 'generate' ? 'ml-auto' : undefined}
        />
      ) : (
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
      )}
      {trailingAction}
    </div>
  );
};
