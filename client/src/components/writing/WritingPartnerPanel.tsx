import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  Check,
  ChevronDown,
  Loader2,
  Sparkles,
  X,
} from 'lucide-react';
import type { FilmProject } from '../../types';
import { apiJson } from '../../services/api';
import { textModelEngine, useAiAction } from '../ai/useAiAction';
import type { WritingSection } from './writingUtils';
import { findAssetByName } from './scriptDraftValidation';
import type { WritingPartnerSuggestion } from '../../../../server/src/routes/writingPartnerRoutes';

const MAX_CONTEXT_LENGTH = 12000;
const MAX_PROMPT_LENGTH = 4000;
const MAX_PREVIEW_LENGTH = 4000;

const ALLOWED_FIELDS_BY_STAGE: Record<WritingSection, readonly WritingPartnerSuggestion['targetField'][]> = {
  idea: ['pitch', 'dramaticQuestion', 'notes'],
  story: ['angle', 'synopsis', 'payoff'],
  script: ['action', 'dialogue'],
  scene: ['notes'],
  edit: ['notes'],
};

function normalizeClientSuggestion(
  raw: unknown,
  stage: WritingSection,
): WritingPartnerSuggestion | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const candidate = raw as Record<string, unknown>;
  if (
    typeof candidate.targetField !== 'string' ||
    !ALLOWED_FIELDS_BY_STAGE[stage].includes(candidate.targetField as WritingPartnerSuggestion['targetField'])
  ) {
    return undefined;
  }
  if (typeof candidate.previewText !== 'string') return undefined;
  const previewText = candidate.previewText.trim().slice(0, MAX_PREVIEW_LENGTH);
  if (!previewText) return undefined;

  const title =
    typeof candidate.title === 'string' && candidate.title.trim()
      ? candidate.title.trim().slice(0, 120)
      : 'Suggested draft';
  const targetField = candidate.targetField as WritingPartnerSuggestion['targetField'];
  const speaker =
    targetField === 'dialogue' && typeof candidate.speaker === 'string' && candidate.speaker.trim()
      ? candidate.speaker.trim().slice(0, 120)
      : undefined;

  return {
    title,
    targetField,
    previewText,
    ...(speaker ? { speaker } : {}),
  };
}

interface PartnerMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  suggestion?: WritingPartnerSuggestion;
  dismissed?: boolean;
  inserted?: boolean;
}

interface WritingPartnerPanelProps {
  project: FilmProject;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  activeSection: WritingSection;
  activeNodeId?: string;
  scopeKey: string;
  contextSummary: string;
  sceneSpeakers?: Array<{ id: string; name: string }>;
  onUpdateProject: (updated: FilmProject) => void;
  onInsertSuggestion: (
    suggestion: WritingPartnerSuggestion,
    options?: { speakerId?: string },
  ) => Promise<boolean>;
  prefillRequest?: { id: number; text: string } | null;
  /** Sits above the film strip when it is on screen. */
  raised?: boolean;
  /** The page ends in the bar of the next step, whose buttons this must not cover. */
  aboveBar?: boolean;
  /** The open shot room has its own Ask AI button. */
  hideLauncher?: boolean;
  /** What stands along the right edge, for the panel to stay clear of. */
  rightInset?: number;
}

const CONTEXTUAL_PROMPTS: Record<WritingSection, Array<{ label: string; prompt: string }>> = {
  idea: [
    {
      label: 'Sharpen dramatic question',
      prompt: 'Propose a sharper dramatic question that raises the personal stakes.',
    },
    {
      label: 'Explore an ending twist',
      prompt: 'Suggest an unexpected but earned ending payoff for this premise.',
    },
    {
      label: 'Find the visual hook',
      prompt: 'Give me a vivid opening visual image that captures this idea in one line.',
    },
  ],
  story: [
    {
      label: 'Strengthen the midpoint',
      prompt: 'Suggest a stronger midpoint for the synopsis.',
    },
    {
      label: 'Deepen the angle',
      prompt: 'How can I make the creative angle more distinctive and cinematic?',
    },
    {
      label: 'Clarify the turning point',
      prompt: 'Revise the synopsis so the central choice leads naturally to the ending.',
    },
  ],
  script: [
    {
      label: 'Write visual action',
      prompt: 'Write a tight, cinematic action paragraph for the current scene.',
    },
    {
      label: 'Subtext in dialogue',
      prompt: 'Suggest a short exchange of dialogue with subtext rather than exposition.',
    },
    {
      label: 'Trim & sharpen pace',
      prompt: 'How can I cut this scene down to start later and leave earlier?',
    },
  ],
  scene: [
    {
      label: 'Check visual continuity',
      prompt: 'Suggest continuity details (props, wardrobe, lighting) to protect in this scene.',
    },
    {
      label: 'Sharpen shot coverage',
      prompt: 'Suggest how to cover the key emotional turn of this scene visually.',
    },
    {
      label: 'Layer sound & atmosphere',
      prompt: 'Suggest specific ambient or SFX cues that heighten tension in this scene.',
    },
  ],
  edit: [
    {
      label: 'Check cut rhythm',
      prompt: 'Review the pacing and transitions across the combined scene cut.',
    },
    {
      label: 'Suggest sound bridges',
      prompt: 'Propose J-cuts, L-cuts, or music transitions between scenes.',
    },
    {
      label: 'Tighten overall runtime',
      prompt: 'Where can I trim beats or shots to hit the target runtime cleanly?',
    },
  ],
};

export const WritingPartnerPanel: React.FC<WritingPartnerPanelProps> = ({
  project,
  expanded,
  onExpandedChange,
  activeSection,
  activeNodeId,
  scopeKey,
  contextSummary,
  sceneSpeakers = [],
  onUpdateProject,
  onInsertSuggestion,
  prefillRequest,
  raised = false,
  aboveBar,
  hideLauncher = false,
  rightInset = 0,
}) => {
  const [messagesByScope, setMessagesByScope] = useState<Record<string, PartnerMessage[]>>({});
  const [composer, setComposer] = useState('');
  const [busy, setBusy] = useState(false);
  const [insertingMsgId, setInsertingMsgId] = useState<string | null>(null);
  const [selectedSpeakerByMsgId, setSelectedSpeakerByMsgId] = useState<Record<string, string>>({});
  const [errorByScope, setErrorByScope] = useState<Record<string, string>>({});
  const threadEndRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!prefillRequest) return;
    setComposer(prefillRequest.text);
    requestAnimationFrame(() => {
      const el = composerRef.current;
      if (!el) return;
      el.focus();
      const len = el.value.length;
      el.setSelectionRange(len, len);
    });
  }, [prefillRequest]);

  const availableCharacters = useMemo(() => {
    const byId = new Map<string, { id: string; name: string }>();
    for (const speaker of sceneSpeakers) {
      if (speaker.id && speaker.name.trim() && !byId.has(speaker.id)) {
        byId.set(speaker.id, { id: speaker.id, name: speaker.name.trim() });
      }
    }
    for (const asset of Object.values(project.assets ?? {})) {
      if (asset.category === 'character' && asset.id && asset.name.trim() && !byId.has(asset.id)) {
        byId.set(asset.id, { id: asset.id, name: asset.name.trim() });
      }
    }
    return Array.from(byId.values());
  }, [project.assets, sceneSpeakers]);

  const messages = messagesByScope[scopeKey] ?? [];
  const error = errorByScope[scopeKey] ?? '';

  const aiAction = useAiAction(
    project,
    activeSection === 'idea'
      ? 'idea.sharpen'
      : activeSection === 'story'
        ? 'story.refine'
        : 'script.refine',
    onUpdateProject,
  );
  const engine = textModelEngine(aiAction.model?.id);

  useEffect(() => {
    if (expanded && messages.length > 0) {
      threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [expanded, messages.length]);

  useEffect(() => {
    if (!expanded) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onExpandedChange(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [expanded, onExpandedChange]);

  const sendPrompt = async (promptText: string) => {
    const trimmed = promptText.trim().slice(0, MAX_PROMPT_LENGTH);
    if (!trimmed || busy) return;
    onExpandedChange(true);
    const targetScope = scopeKey;
    const targetStage = activeSection;
    setErrorByScope((prev) => ({ ...prev, [targetScope]: '' }));
    const userMsg: PartnerMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: trimmed,
    };
    setMessagesByScope((prev) => ({
      ...prev,
      [targetScope]: [...(prev[targetScope] ?? []), userMsg],
    }));
    setComposer('');
    setBusy(true);

    try {
      const res = await apiJson<{
        success: boolean;
        reply: string;
        suggestion?: WritingPartnerSuggestion;
        error?: string;
      }>(`/api/projects/${project.id}/ai/writing-partner`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stage: targetStage,
          nodeId: activeNodeId,
          prompt: trimmed,
          contextSummary: contextSummary.slice(0, MAX_CONTEXT_LENGTH),
          ...(engine ? { modelEngine: engine } : {}),
          ...(aiAction.model?.modelName ? { modelName: aiAction.model.modelName } : {}),
        }),
      });

      const validSuggestion = normalizeClientSuggestion(res.suggestion, targetStage);

      setMessagesByScope((prev) => ({
        ...prev,
        [targetScope]: [
          ...(prev[targetScope] ?? []),
          {
            id: `a_${Date.now()}`,
            role: 'assistant',
            text: res.reply,
            ...(validSuggestion ? { suggestion: validSuggestion } : {}),
          },
        ],
      }));
    } catch (err) {
      setErrorByScope((prev) => ({
        ...prev,
        [targetScope]: err instanceof Error ? err.message : 'Writing partner request failed',
      }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside
      aria-label="Writing partner"
      style={rightInset ? { right: rightInset + 16 } : undefined}
      className={`pointer-events-none fixed right-4 z-30 flex justify-end transition-[bottom] duration-fast motion-reduce:transition-none sm:right-6 ${aboveBar ? 'bottom-[172px] sm:bottom-[116px]' : raised ? 'bottom-[94px]' : 'bottom-4 sm:bottom-6'}`}
    >
      {!expanded ? hideLauncher ? null : (
        <button
          type="button"
          data-art-exclusion
          onClick={() => {
            onExpandedChange(true);
            requestAnimationFrame(() => composerRef.current?.focus());
          }}
          aria-label="Ask AI"
          className="pointer-events-auto inline-flex items-center gap-2 rounded-full border border-subtle bg-surface px-4 py-2.5 text-xs font-medium text-text-primary shadow-xl backdrop-blur-md transition-all duration-200 hover:scale-[1.02] hover:border-control hover:bg-card focus-visible:outline-2 focus-visible:outline-white"
        >
          <Sparkles className="size-3.5 text-text-primary" aria-hidden="true" />
          <span>Ask AI</span>
        </button>
      ) : (
      <div
        data-art-exclusion
        className="pointer-events-auto flex w-[min(420px,calc(100vw-2rem))] flex-col overflow-hidden rounded-3xl border border-subtle bg-surface/95 text-text-primary shadow-2xl backdrop-blur-md transition-all duration-200"
      >
        {/* Expanded Conversation Sheet */}
        <div className="flex max-h-[52vh] flex-col border-b border-subtle">
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-subtle">
              <div className="flex items-center gap-2">
                <Sparkles className="size-3.5 text-text-muted" aria-hidden="true" />
                <span className="text-xs font-medium text-text-primary">
                  Writing partner
                </span>
              </div>
              <button
                type="button"
                onClick={() => onExpandedChange(false)}
                aria-label="Collapse writing partner"
                title="Collapse writing partner"
                className="flex size-7 items-center justify-center rounded-lg text-text-muted transition hover:bg-white/[0.06] hover:text-text-primary focus-visible:outline-2 focus-visible:outline-white"
              >
                <ChevronDown className="size-4" />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3.5 space-y-3.5">
              {messages.length === 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {CONTEXTUAL_PROMPTS[activeSection].map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      disabled={busy}
                      onClick={() => void sendPrompt(item.prompt)}
                      className="rounded-full bg-white/[0.06] px-3 py-1.5 text-xs text-text-muted transition hover:bg-white/[0.12] hover:text-text-primary disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-white"
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              )}

              {messages.map((msg) => {
                const suggestion = msg.suggestion;
                const isDialogue = suggestion?.targetField === 'dialogue';
                const matchedCharacter =
                  isDialogue && suggestion?.speaker
                    ? availableCharacters.find(
                        (c) => c.name.toLowerCase() === suggestion.speaker!.trim().toLowerCase(),
                      ) ?? findAssetByName(project.assets, suggestion.speaker, 'character')
                    : undefined;
                const selectedSpeakerId = selectedSpeakerByMsgId[msg.id] ?? '';
                const effectiveSpeakerId = matchedCharacter?.id ?? selectedSpeakerId;
                const needsCharacterSelect = isDialogue && !matchedCharacter;
                const isInserting = insertingMsgId === msg.id;

                return (
                  <div
                    key={msg.id}
                    className={`space-y-2 ${msg.role === 'user' ? 'pl-8 text-right' : ''}`}
                  >
                    <div
                      className={`inline-block rounded-xl px-3.5 py-2 text-sm leading-relaxed text-left ${
                        msg.role === 'user'
                          ? 'bg-white/[0.09] text-text-primary'
                          : 'bg-white/[0.04] text-text-primary'
                      }`}
                    >
                      {msg.text}
                    </div>

                    {suggestion && !msg.dismissed && (
                      <div className="rounded-xl border border-subtle bg-card p-3.5 text-left space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-text-primary">
                            {suggestion.title}
                          </span>
                          <span className="rounded-full bg-white/[0.08] px-2 py-0.5 text-xs text-text-muted">
                            {suggestion.targetField}
                          </span>
                        </div>
                        {isDialogue && matchedCharacter && (
                          <div className="text-xs text-text-muted">
                            Speaker: {matchedCharacter.name}
                          </div>
                        )}
                        <p className="whitespace-pre-wrap text-sm leading-relaxed text-text-primary">
                          {suggestion.previewText}
                        </p>
                        {needsCharacterSelect && !msg.inserted && (
                          <div className="space-y-1 pt-1">
                            <label
                              htmlFor={`wp-speaker-${msg.id}`}
                              className="block text-xs text-text-muted"
                            >
                              {suggestion.speaker
                                ? `Speaker “${suggestion.speaker}” not found — select character`
                                : 'Character for dialogue'}
                            </label>
                            {availableCharacters.length > 0 ? (
                              <select
                                id={`wp-speaker-${msg.id}`}
                                value={selectedSpeakerId}
                                disabled={isInserting}
                                onChange={(e) =>
                                  setSelectedSpeakerByMsgId((prev) => ({
                                    ...prev,
                                    [msg.id]: e.target.value,
                                  }))
                                }
                                className="w-full rounded-lg border border-subtle bg-surface px-2.5 py-1.5 text-xs text-text-primary focus:border-focus focus:outline-none"
                              >
                                <option value="">Select character…</option>
                                {availableCharacters.map((character) => (
                                  <option key={character.id} value={character.id}>
                                    {character.name}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <p className="text-xs text-amber-300">
                                No characters in project yet. Add a character in Script before inserting dialogue.
                              </p>
                            )}
                          </div>
                        )}
                        {msg.inserted ? (
                          <div className="flex items-center gap-1 text-xs text-emerald-400">
                            <Check className="size-3.5" />
                            <span>Inserted</span>
                          </div>
                        ) : (
                          <div className="flex items-center justify-end gap-2 pt-1">
                            <button
                              type="button"
                              disabled={isInserting}
                              onClick={() =>
                                setMessagesByScope((prev) => ({
                                  ...prev,
                                  [scopeKey]: (prev[scopeKey] ?? []).map((m) =>
                                    m.id === msg.id ? { ...m, dismissed: true } : m,
                                  ),
                                }))
                              }
                              className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs text-text-muted hover:text-text-primary disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-white"
                            >
                              <X className="size-3" />
                              <span>Dismiss</span>
                            </button>
                            <button
                              type="button"
                              disabled={isInserting || (isDialogue && !effectiveSpeakerId)}
                              onClick={async () => {
                                if (insertingMsgId) return;
                                const targetScope = scopeKey;
                                setInsertingMsgId(msg.id);
                                setErrorByScope((prev) => ({ ...prev, [targetScope]: '' }));
                                try {
                                  const ok = await onInsertSuggestion(suggestion, {
                                    ...(effectiveSpeakerId ? { speakerId: effectiveSpeakerId } : {}),
                                  });
                                  if (ok) {
                                    setMessagesByScope((prev) => ({
                                      ...prev,
                                      [targetScope]: (prev[targetScope] ?? []).map((m) =>
                                        m.id === msg.id ? { ...m, inserted: true } : m,
                                      ),
                                    }));
                                  }
                                } catch (err) {
                                  setErrorByScope((prev) => ({
                                    ...prev,
                                    [targetScope]:
                                      err instanceof Error ? err.message : 'Failed to insert suggestion',
                                  }));
                                } finally {
                                  setInsertingMsgId(null);
                                }
                              }}
                              className="inline-flex items-center gap-1 rounded-lg bg-text-primary px-3 py-1 text-xs font-medium text-[var(--bg-app)] hover:opacity-90 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-white"
                            >
                              {isInserting ? (
                                <Loader2 className="size-3 animate-spin" />
                              ) : (
                                <Check className="size-3" />
                              )}
                              <span>{isInserting ? 'Inserting…' : 'Insert'}</span>
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

              {busy && (
                <div className="flex items-center gap-2 text-xs text-text-muted">
                  <Loader2 className="size-3.5 animate-spin" />
                  <span>Thinking…</span>
                </div>
              )}

              {error && (
                <p role="alert" className="text-xs text-red-400">
                  {error}
                </p>
              )}

              <div ref={threadEndRef} />
            </div>
          </div>

        {/* Floating Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendPrompt(composer);
          }}
          className="flex items-center gap-2 px-3.5 py-2.5"
        >
          <Sparkles className="size-4 shrink-0 text-text-muted" aria-hidden="true" />
          <label htmlFor="writing-partner-composer" className="sr-only">
            Ask anything
          </label>
          <textarea
            ref={composerRef}
            id="writing-partner-composer"
            rows={1}
            value={composer}
            disabled={busy}
            onFocus={() => onExpandedChange(true)}
            onChange={(e) => setComposer(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void sendPrompt(composer);
              }
            }}
            placeholder="Ask anything…"
            className="max-h-28 min-h-[24px] flex-1 resize-none bg-transparent py-1 text-sm text-text-primary placeholder:text-text-muted focus:outline-none"
          />
          <button
            type="submit"
            disabled={busy || !composer.trim()}
            aria-label="Send to writing partner"
            className="flex size-8 shrink-0 items-center justify-center rounded-full bg-text-primary text-[var(--bg-app)] transition hover:opacity-90 disabled:opacity-30 focus-visible:outline-2 focus-visible:outline-white"
          >
            <ArrowUp className="size-4" />
          </button>
        </form>
      </div>
      )}
    </aside>
  );
};
