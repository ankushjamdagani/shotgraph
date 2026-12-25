import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Play, Square, Star, Trash2 } from 'lucide-react';
import {
  preferredDialogueTake,
  resolveDialogueLineVoiceSettings,
  type DialogueBeatLike,
  type VoiceSettings,
} from '../../../../../server/src/domain/voiceContracts';
import type { ProjectAsset } from '../../../types';
import { AiActionButton } from '../../ai/AiActionButton';
import { parseVoiceModelId, type AiActionState } from '../../ai/useAiAction';
import { dialogueVoiceRowState, isDialogueTakeStaleClient } from '../../../services/voiceTakes';
import { VoiceTakeStatus } from './VoiceTakeStatus';

export interface DialogueVoiceRowProps {
  beat: DialogueBeatLike;
  assets?: ProjectAsset[];
  voiceAction?: AiActionState;
  generating?: boolean;
  playingTakeId?: string | null;
  activeRead?: boolean;
  onGenerate?: (elementId: string, isRegenerate: boolean) => void | Promise<void>;
  onPlayTake?: (takeId: string, audioUrl: string) => void;
  onStopPlayback?: () => void;
  onPreferTake?: (elementId: string, takeId: string) => void;
  onDeleteTake?: (elementId: string, takeId: string) => void;
  onDeliveryNoteCommit?: (elementId: string, deliveryNote: string) => Promise<void> | void;
}

export const DialogueVoiceRow: React.FC<DialogueVoiceRowProps> = ({
  beat,
  assets,
  voiceAction,
  generating = false,
  playingTakeId,
  activeRead = false,
  onGenerate,
  onPlayTake,
  onStopPlayback,
  onPreferTake,
  onDeleteTake,
  onDeliveryNoteCommit,
}) => {
  const takes = beat.voice?.takes ?? [];
  const preferred = preferredDialogueTake(beat);
  const [stripOpen, setStripOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState(beat.voice?.deliveryNote ?? '');
  const rowRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setNoteDraft(beat.voice?.deliveryNote ?? '');
  }, [beat.id, beat.voice?.deliveryNote]);

  useEffect(() => {
    if (activeRead) {
      rowRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [activeRead]);

  const effectiveSettings = useMemo(() => {
    const parsedModel = parseVoiceModelId(voiceAction?.model?.id);
    const fallback: VoiceSettings = {
      providerId: parsedModel?.providerId ?? 'gemini',
      modelId: parsedModel?.modelId ?? 'gemini-2.5-flash-preview-tts',
      voiceId: 'Kore',
      language: 'en-US',
      deliveryPreset: 'neutral',
      directionText: '',
    };
    const assetsMap = assets
      ? Object.fromEntries(assets.map((a) => [a.id, a]))
      : undefined;
    const draftTrimmed = noteDraft.trim();
    const beatWithDraft: DialogueBeatLike = {
      ...beat,
      voice: {
        takes: beat.voice?.takes ?? [],
        ...beat.voice,
        ...(draftTrimmed ? { deliveryNote: draftTrimmed } : {}),
      },
    };
    const resolved = resolveDialogueLineVoiceSettings(fallback, beatWithDraft, assetsMap);
    // If no character voice and no model override, only compare character/override settings when asset has voice
    const charAsset = beat.speakerId ? assetsMap?.[beat.speakerId] : undefined;
    const hasAssetVoice = Boolean(
      charAsset?.voiceVariants?.length || charAsset?.voiceProfile?.settings,
    );
    return hasAssetVoice || parsedModel || beat.voice?.settingsOverride
      ? resolved
      : undefined;
  }, [assets, beat, noteDraft, voiceAction?.model?.id]);

  const state = dialogueVoiceRowState(beat, effectiveSettings);
  const preferredPlaying = Boolean(preferred && playingTakeId === preferred.id);

  const commitNote = async () => {
    const trimmed = noteDraft.trim();
    const saved = (beat.voice?.deliveryNote ?? '').trim();
    if (trimmed !== saved) {
      await onDeliveryNoteCommit?.(beat.id, trimmed);
    }
  };

  const handleGenerateClick = async () => {
    await commitNote();
    await onGenerate?.(beat.id, takes.length > 0);
  };

  return (
    <div
      ref={rowRef}
      data-dialogue-voice-row={beat.id}
      className={`mx-auto max-w-[82%] mt-1 pt-1 border-t border-subtle/60 space-y-1.5 font-sans ${
        activeRead ? 'rounded-md bg-card/70 px-1.5 py-1 ring-1 ring-text-primary/40' : ''
      }`}
    >
      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
        <VoiceTakeStatus state={state} />
        {state === 'stale' && (
          <span className="text-[10px] font-medium text-amber-600 dark:text-amber-300">
            Stale
          </span>
        )}

        {preferred && (
          <button
            type="button"
            onClick={() =>
              preferredPlaying
                ? onStopPlayback?.()
                : onPlayTake?.(preferred.id, preferred.audioUrl)
            }
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 bg-card border border-subtle text-text-primary hover:border-text-primary transition"
            aria-label={preferredPlaying ? 'Stop preferred take' : 'Play preferred take'}
            title={preferredPlaying ? 'Stop' : `Play ${preferred.label}`}
          >
            {preferredPlaying ? <Square className="size-2.5" /> : <Play className="size-2.5" />}
            <span className="tabular-nums">{preferred.durationSec.toFixed(1)}s</span>
          </button>
        )}

        {takes.length > 0 && (
          <button
            type="button"
            onClick={() => setStripOpen((prev) => !prev)}
            aria-expanded={stripOpen}
            className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-mono text-text-muted hover:text-text-primary hover:bg-card transition"
            title="Show voice take versions"
          >
            {stripOpen ? (
              <ChevronDown className="size-2.5" />
            ) : (
              <ChevronRight className="size-2.5" />
            )}
            <span>
              {takes.length} {takes.length === 1 ? 'take' : 'takes'}
            </span>
          </button>
        )}

        <input
          type="text"
          aria-label="Delivery note"
          value={noteDraft}
          disabled={generating}
          onChange={(e) => setNoteDraft(e.target.value)}
          onBlur={() => void commitNote()}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void commitNote();
            }
          }}
          placeholder="Delivery note..."
          className="min-w-[90px] flex-1 h-6 rounded border border-subtle bg-card/60 px-1.5 text-[10.5px] text-text-primary placeholder:text-text-muted focus:border-text-primary focus:outline-none"
        />

        {voiceAction && (
          <AiActionButton
            action={voiceAction}
            label={takes.length > 0 ? 'Regenerate' : 'Generate'}
            busy={generating}
            size="sm"
            onClick={() => void handleGenerateClick()}
          />
        )}
      </div>

      {stripOpen && takes.length > 0 && (
        <ul
          aria-label="Voice takes"
          className="rounded-md border border-subtle bg-card/70 divide-y divide-subtle/60 px-1.5"
        >
          {takes.map((take) => {
            const isPreferred = beat.voice?.preferredTakeId === take.id;
            const isPlaying = playingTakeId === take.id;
            const stale = isDialogueTakeStaleClient(beat, take, effectiveSettings);
            return (
              <li
                key={take.id}
                data-voice-take={take.id}
                className="flex items-center gap-1.5 py-1 text-[10.5px]"
              >
                <button
                  type="button"
                  aria-label={isPlaying ? `Stop ${take.label}` : `Play ${take.label}`}
                  onClick={() =>
                    isPlaying ? onStopPlayback?.() : onPlayTake?.(take.id, take.audioUrl)
                  }
                  className="p-0.5 rounded text-text-muted hover:text-text-primary"
                >
                  {isPlaying ? <Square className="size-2.5" /> : <Play className="size-2.5" />}
                </button>
                <span className="truncate font-medium text-text-primary">{take.label}</span>
                <span className="tabular-nums text-text-muted">{take.durationSec.toFixed(1)}s</span>
                {stale && (
                  <span className="text-[9.5px] text-amber-600 dark:text-amber-300">Stale</span>
                )}
                <div className="ml-auto flex items-center gap-1">
                  <button
                    type="button"
                    aria-pressed={isPreferred}
                    aria-label={`Prefer ${take.label}`}
                    title={isPreferred ? 'Preferred take' : 'Set as preferred'}
                    onClick={() => onPreferTake?.(beat.id, take.id)}
                    className={`p-0.5 rounded transition ${
                      isPreferred
                        ? 'text-amber-500'
                        : 'text-text-muted hover:text-text-primary'
                    }`}
                  >
                    <Star className={`size-3 ${isPreferred ? 'fill-current' : ''}`} />
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${take.label}`}
                    title={`Delete ${take.label}`}
                    onClick={() => onDeleteTake?.(beat.id, take.id)}
                    className="p-0.5 rounded text-text-muted hover:text-red-400 transition"
                  >
                    <Trash2 className="size-3" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
