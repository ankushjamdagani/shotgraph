import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import type { VersionNode } from '../../../types';

export const MODEL_ENGINE_OPTIONS: Array<{ value: VersionNode['modelEngine']; label: string; short: string }> = [
  { value: 'antigravity-cli', label: 'Antigravity CLI', short: 'Antigravity' },
  { value: 'codex-cli', label: 'Codex CLI', short: 'Codex' },
  { value: 'claude-cli', label: 'Claude', short: 'Claude' },
  { value: 'ollama', label: 'Ollama', short: 'Ollama' },
];

export interface ModelEngineMenuProps {
  modelEngine: VersionNode['modelEngine'];
  modelName: string;
  onModelChange: (engine: VersionNode['modelEngine'], modelName: string) => void | Promise<void>;
  disabled?: boolean;
  dropDirection?: 'up' | 'down';
  className?: string;
}

export const ModelEngineMenu: React.FC<ModelEngineMenuProps> = ({
  modelEngine,
  modelName,
  onModelChange,
  disabled = false,
  dropDirection = 'down',
  className = '',
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draftModelName, setDraftModelName] = useState(modelName);
  const menuContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setDraftModelName(modelName);
  }, [modelName]);

  const effectiveEngine = MODEL_ENGINE_OPTIONS.some((opt) => opt.value === modelEngine)
    ? modelEngine
    : 'antigravity-cli';
  const activeEngine =
    MODEL_ENGINE_OPTIONS.find((opt) => opt.value === effectiveEngine) ?? MODEL_ENGINE_OPTIONS[0];
  const isOllama = effectiveEngine === 'ollama';

  const commitChange = async (engine: VersionNode['modelEngine'], nextModelName: string) => {
    setSaving(true);
    try {
      await onModelChange(engine, nextModelName);
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (e: Event) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        if (isOllama && draftModelName.trim() !== modelName.trim()) {
          void commitChange('ollama', draftModelName.trim());
        }
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDraftModelName(modelName);
        setMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('mousedown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('mousedown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [menuOpen, isOllama, draftModelName, modelName]);

  const menuPositionClass =
    dropDirection === 'up' ? 'left-0 bottom-full mb-1.5' : 'right-0 top-full mt-1.5';

  return (
    <div
      ref={menuContainerRef}
      onClick={(e) => e.stopPropagation()}
      className={`relative shrink-0 nodrag nopan ${className}`}
    >
      <button
        type="button"
        onClick={() => setMenuOpen((prev) => !prev)}
        disabled={disabled || saving}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        aria-label="Select model engine"
        title={`Model: ${activeEngine.label}${isOllama && modelName.trim() ? ` · ${modelName.trim()}` : ''}`}
        className={`h-6 px-2 rounded-md border text-[10px] font-mono inline-flex items-center gap-1 transition disabled:opacity-50 ${
          menuOpen
            ? 'bg-surface border-text-primary text-text-primary'
            : 'bg-card hover:bg-surface border-subtle text-text-muted hover:text-text-primary'
        }`}
      >
        <span className="max-w-[74px] truncate">
          {isOllama && modelName.trim() ? modelName.trim() : activeEngine.short}
        </span>
        <ChevronDown className="size-2.5 shrink-0 opacity-75" />
      </button>

      {menuOpen && (
        <div
          role="menu"
          className={`absolute ${menuPositionClass} w-44 rounded-xl bg-surface border border-subtle shadow-xl py-1 z-50`}
        >
          {MODEL_ENGINE_OPTIONS.map((opt) => {
            const selected = opt.value === effectiveEngine;
            return (
              <button
                key={opt.value}
                type="button"
                role="menuitemradio"
                aria-checked={selected}
                onClick={() => {
                  const nextName = opt.value === 'ollama' ? draftModelName.trim() : '';
                  void commitChange(opt.value, nextName);
                  if (opt.value !== 'ollama') setMenuOpen(false);
                }}
                className={`w-full px-2.5 py-1.5 text-left text-xs flex items-center justify-between transition ${
                  selected
                    ? 'bg-card text-text-primary font-medium'
                    : 'text-text-muted hover:text-text-primary hover:bg-card/60'
                }`}
              >
                <span>{opt.label}</span>
                {selected && <Check className="size-3 text-emerald-400 shrink-0" />}
              </button>
            );
          })}

          {isOllama && (
            <div className="px-2 pt-1.5 pb-1 mt-1 border-t border-subtle">
              <input
                type="text"
                aria-label="Ollama model ID"
                value={draftModelName}
                onChange={(e) => setDraftModelName(e.target.value)}
                onBlur={() => {
                  if (draftModelName.trim() !== modelName.trim()) {
                    void commitChange('ollama', draftModelName.trim());
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void commitChange('ollama', draftModelName.trim());
                    setMenuOpen(false);
                  }
                }}
                placeholder="Model (e.g. llama3.2)"
                className="w-full h-7 rounded-md bg-canvas border border-subtle px-2 text-xs text-text-primary placeholder:text-text-muted focus:border-text-primary focus:outline-none"
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
};
