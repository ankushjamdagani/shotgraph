import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  GripVertical,
  Loader2,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  SCENE_SETTINGS,
  type DialogueChannel,
  type SceneSetting,
  type ScreenplayScene,
  type ScriptBeat,
} from '../../../../../server/src/domain/screenplay';
import type { FilmProject, ProjectAsset } from '../../../types';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../ui/select';
import { AssetCombobox } from './AssetCombobox';
import { DialogueVoiceRow } from './DialogueVoiceRow';
import type { AiActionState } from '../../ai/useAiAction';

interface BeatEditorProps {
  beat: ScriptBeat;
  sceneId: string;
  sceneIdx: number;
  beatIdx: number;
  canDelete: boolean;
  projectId: string;
  assets: ProjectAsset[];
  preferStoryId?: string;
  storyFolder?: string;
  onAssetCreated: (asset: ProjectAsset, updatedProject?: FilmProject) => void;
  onAssetCreatePendingChange?: (delta: number) => void;
  onUpdateBeat: (sceneIdx: number, beatIdx: number, updater: (b: ScriptBeat) => ScriptBeat) => void;
  onUpdateBeatById: (sceneId: string, beatId: string, updater: (b: ScriptBeat) => ScriptBeat) => void;
  onDelete: () => void;
  onConfirm: () => void;
  onCancel: () => void;
  onRefineBeat: (instruction: string) => Promise<boolean>;
  refining?: boolean;
}

const AutoGrowTextarea: React.FC<
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
> = ({ value, className = '', ...props }) => {
  const ref = useRef<HTMLTextAreaElement | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);

  return (
    <textarea
      ref={ref}
      rows={1}
      value={value}
      className={`overflow-hidden resize-none ${className}`}
      {...props}
    />
  );
};

const InlineBeatEditor: React.FC<BeatEditorProps> = ({
  beat,
  sceneId,
  sceneIdx,
  beatIdx,
  canDelete,
  projectId,
  assets,
  preferStoryId,
  storyFolder,
  onAssetCreated,
  onAssetCreatePendingChange,
  onUpdateBeat,
  onUpdateBeatById,
  onDelete,
  onConfirm,
  onCancel,
  onRefineBeat,
  refining = false,
}) => {
  const [showAi, setShowAi] = useState(false);
  const [aiPrompt, setAiPrompt] = useState('');
  const [focusedField, setFocusedField] = useState<string | null>(null);

  const handleRunAi = async () => {
    const trimmed = aiPrompt.trim();
    if (!trimmed || refining) return;
    const ok = await onRefineBeat(trimmed);
    if (ok) {
      setAiPrompt('');
      setShowAi(false);
    }
  };

  return (
    <div className="relative rounded-md border border-transparent px-1.5 py-1 font-mono">
      {/* Floating Pill Action Bar (above block, never overlaps selected block's content) */}
      <div className="absolute bottom-full right-1.5 mb-1 z-20 inline-flex items-center gap-0.5 rounded-md bg-surface border border-subtle px-1 py-0.5 shadow-md font-sans">
          <span className="px-1 text-[9.5px] font-mono uppercase tracking-wider text-text-muted">
            {beat.kind}
            {focusedField ? ` · ${focusedField}` : ''}
          </span>
          <span className="w-px h-3 bg-subtle mx-0.5" aria-hidden="true" />
          <button
            type="button"
            disabled={refining}
            onClick={() => setShowAi((prev) => !prev)}
            className={`size-4 rounded flex items-center justify-center transition disabled:opacity-40 ${
              showAi
                ? 'bg-card text-text-primary'
                : 'text-text-muted hover:text-text-primary hover:bg-card'
            }`}
            title="Refine block with AI"
          >
            <Sparkles className="size-2.5" />
          </button>
          <button
            type="button"
            disabled={!canDelete}
            onClick={onDelete}
            className="size-4 rounded flex items-center justify-center text-text-muted hover:text-red-400 hover:bg-card disabled:opacity-30 transition"
            title="Delete block"
          >
            <Trash2 className="size-2.5" />
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="size-4 rounded flex items-center justify-center text-emerald-400 hover:bg-card transition"
            title="Done"
          >
            <Check className="size-2.5" />
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="size-4 rounded flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-card transition"
            title="Cancel"
          >
            <X className="size-2.5" />
          </button>
      </div>

      {showAi && (
        <div className="mb-1.5 flex items-center gap-1 rounded-md bg-surface border border-subtle p-1 font-sans">
          <input
            type="text"
            autoFocus
            disabled={refining}
            value={aiPrompt}
            onChange={(e) => setAiPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleRunAi();
              if (e.key === 'Escape') setShowAi(false);
            }}
            placeholder="Steer this block..."
            className="flex-1 min-w-0 h-6 bg-transparent px-1.5 text-xs text-text-primary placeholder:text-text-muted focus:outline-none"
          />
          <button
            type="button"
            disabled={refining || !aiPrompt.trim()}
            onClick={() => void handleRunAi()}
            className="size-6 rounded bg-card hover:bg-canvas border border-subtle flex items-center justify-center text-emerald-400 disabled:opacity-40"
            title="Apply AI edit"
          >
            {refining ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" />}
          </button>
          <button
            type="button"
            onClick={() => setShowAi(false)}
            className="size-6 rounded bg-card hover:bg-canvas border border-subtle flex items-center justify-center text-text-muted hover:text-text-primary"
            title="Close AI"
          >
            <X className="size-3" />
          </button>
        </div>
      )}

      {beat.kind === 'action' && (
        <AutoGrowTextarea
          autoFocus={!showAi}
          value={beat.description}
          onFocus={() => setFocusedField('DESCRIPTION')}
          onBlur={() => setFocusedField(null)}
          onChange={(e) =>
            onUpdateBeat(sceneIdx, beatIdx, (b) =>
              b.kind === 'action' ? { ...b, description: e.target.value } : b,
            )
          }
          onKeyDown={(e) => {
            if (e.key === 'Escape') onCancel();
          }}
          title="Action description"
          placeholder="Visual blocking and physical behavior..."
          className="block w-full bg-transparent p-0 border-b border-dotted border-text-muted focus:border-text-primary text-[11.5px] font-mono leading-relaxed text-text-primary placeholder:text-text-muted focus:outline-none"
        />
      )}

      {beat.kind === 'dialogue' && (
        <div className="mx-auto max-w-[82%] space-y-0.5 py-0.5">
          <div className="flex items-center justify-center gap-1">
            <AssetCombobox
              category="character"
              valueId={beat.speakerId}
              displayValue={beat.speaker}
              assets={assets}
              projectId={projectId}
              preferStoryId={preferStoryId}
              storyFolder={storyFolder}
              onFocus={() => setFocusedField('SPEAKER')}
              onBlur={() => setFocusedField(null)}
              onSelect={(asset) =>
                onUpdateBeatById(sceneId, beat.id, (b) =>
                  b.kind === 'dialogue' ? { ...b, speakerId: asset.id, speaker: asset.name } : b,
                )
              }
              onAssetCreated={onAssetCreated}
              onCreatingChange={(creating) => onAssetCreatePendingChange?.(creating ? 1 : -1)}
              ariaLabel="Character speaking"
              placeholder="SPEAKER"
              className="min-w-0 w-28 bg-transparent p-0 border-b border-dotted border-text-muted focus:border-text-primary text-[11px] font-mono font-bold uppercase tracking-wider text-center text-text-primary focus:outline-none"
            />
            <select
              value={beat.channel ?? 'on_screen'}
              onFocus={() => setFocusedField('CHANNEL')}
              onBlur={() => setFocusedField(null)}
              onChange={(e) =>
                onUpdateBeat(sceneIdx, beatIdx, (b) =>
                  b.kind === 'dialogue' ? { ...b, channel: e.target.value as DialogueChannel } : b,
                )
              }
              title="Dialogue delivery channel (On-screen, Off-screen, Voice-over)"
              className="bg-transparent p-0 border-b border-dotted border-text-muted focus:border-text-primary text-[10px] font-mono text-text-muted focus:text-text-primary focus:outline-none"
            >
              <option value="on_screen">On-screen</option>
              <option value="off_screen">Off-screen (O.S.)</option>
              <option value="voice_over">Voice-over (V.O.)</option>
            </select>
          </div>
          <div className="flex items-center justify-center gap-0.5 text-[10px] font-mono text-text-muted">
            <span aria-hidden="true">(</span>
            <input
              type="text"
              value={beat.delivery ?? ''}
              onFocus={() => setFocusedField('DELIVERY')}
              onBlur={() => setFocusedField(null)}
              onChange={(e) =>
                onUpdateBeat(sceneIdx, beatIdx, (b) =>
                  b.kind === 'dialogue' ? { ...b, delivery: e.target.value } : b,
                )
              }
              title="Delivery / parenthetical tone"
              placeholder="delivery tone"
              className="w-32 bg-transparent p-0 border-b border-dotted border-text-muted focus:border-text-primary text-[10px] font-mono text-center text-text-muted placeholder:text-text-muted/60 focus:text-text-primary focus:outline-none"
            />
            <span aria-hidden="true">)</span>
          </div>
          <AutoGrowTextarea
            autoFocus={!showAi}
            value={beat.line}
            onFocus={() => setFocusedField('LINE')}
            onBlur={() => setFocusedField(null)}
            onChange={(e) =>
              onUpdateBeat(sceneIdx, beatIdx, (b) =>
                b.kind === 'dialogue' ? { ...b, line: e.target.value } : b,
              )
            }
            onKeyDown={(e) => {
              if (e.key === 'Escape') onCancel();
            }}
            title="Spoken dialogue line"
            placeholder="Spoken dialogue line..."
            className="block w-full bg-transparent p-0 border-b border-dotted border-text-muted focus:border-text-primary text-[11.5px] font-mono leading-relaxed text-text-primary placeholder:text-text-muted focus:outline-none"
          />
        </div>
      )}

      {beat.kind === 'silence' && (
        <div className="flex items-center justify-center gap-1.5 py-0.5 text-[11px] font-mono italic text-text-muted">
          <span aria-hidden="true">—</span>
          <input
            type="text"
            autoFocus={!showAi}
            value={beat.beatNote}
            onFocus={() => setFocusedField('NOTE')}
            onBlur={() => setFocusedField(null)}
            onChange={(e) =>
              onUpdateBeat(sceneIdx, beatIdx, (b) =>
                b.kind === 'silence' ? { ...b, beatNote: e.target.value } : b,
              )
            }
            onKeyDown={(e) => {
              if (e.key === 'Enter') onConfirm();
              if (e.key === 'Escape') onCancel();
            }}
            title="What happens in the quiet pause"
            placeholder="What happens in the quiet pause..."
            className="min-w-0 flex-1 bg-transparent p-0 border-b border-dotted border-text-muted focus:border-text-primary text-[11px] font-mono italic text-center text-text-muted focus:text-text-primary placeholder:text-text-muted/60 focus:outline-none"
          />
          <span aria-hidden="true">—</span>
        </div>
      )}

      {beat.kind === 'cue' && (
        <div className="flex items-center justify-end gap-1 text-[10.5px] font-mono uppercase tracking-wider text-text-muted">
          <span aria-hidden="true">[</span>
          <select
            value={beat.cueType}
            onFocus={() => setFocusedField('TYPE')}
            onBlur={() => setFocusedField(null)}
            onChange={(e) =>
              onUpdateBeat(sceneIdx, beatIdx, (b) =>
                b.kind === 'cue'
                  ? { ...b, cueType: e.target.value as 'sound' | 'music' | 'title' | 'vfx' }
                  : b,
              )
            }
            title="Cue category"
            className="bg-transparent p-0 border-b border-dotted border-text-muted focus:border-text-primary text-[10.5px] font-mono uppercase tracking-wider text-text-muted focus:text-text-primary focus:outline-none"
          >
            <option value="sound">Sound</option>
            <option value="music">Music</option>
            <option value="title">Title</option>
            <option value="vfx">VFX</option>
          </select>
          <span aria-hidden="true">:</span>
          <input
            type="text"
            autoFocus={!showAi}
            value={beat.description}
            onFocus={() => setFocusedField('CUE')}
            onBlur={() => setFocusedField(null)}
            onChange={(e) =>
              onUpdateBeat(sceneIdx, beatIdx, (b) =>
                b.kind === 'cue' ? { ...b, description: e.target.value } : b,
              )
            }
            onKeyDown={(e) => {
              if (e.key === 'Enter') onConfirm();
              if (e.key === 'Escape') onCancel();
            }}
            title="Cue description"
            placeholder="Cue description..."
            className="min-w-0 flex-1 bg-transparent p-0 border-b border-dotted border-text-muted focus:border-text-primary text-[10.5px] font-mono uppercase tracking-wider text-right text-text-muted focus:text-text-primary placeholder:text-text-muted/60 focus:outline-none"
          />
          <span aria-hidden="true">]</span>
        </div>
      )}
    </div>
  );
};

function formatSluglinePreview(setting: SceneSetting, locationName: string, timeOfDay: string): string {
  const cleanLocation = locationName.trim() || 'LOCATION';
  const cleanTime = timeOfDay.trim();
  return `${setting}. ${cleanLocation.toUpperCase()}${cleanTime ? ` - ${cleanTime.toUpperCase()}` : ''}`;
}

export interface ScriptPaperProps {
  scenes: ScreenplayScene[];
  sceneIdx: number;
  projectId: string;
  assets: ProjectAsset[];
  preferStoryId?: string;
  storyFolder?: string;
  onAssetCreated: (asset: ProjectAsset, updatedProject?: FilmProject) => void;
  onAssetCreatePendingChange?: (delta: number) => void;
  onSceneIdxChange: (idx: number) => void;
  editingBeatId: string | null;
  focusedBeatId?: string;
  onEditingBeatIdChange: (id: string | null) => void;
  onUpdateScene: (sceneIdx: number, patch: Partial<ScreenplayScene>) => void;
  onUpdateSceneById: (sceneId: string, updater: (scene: ScreenplayScene) => ScreenplayScene) => void;
  onRemoveScene: (sceneIdx: number) => void;
  onUpdateBeat: (sceneIdx: number, beatIdx: number, updater: (b: ScriptBeat) => ScriptBeat) => void;
  onUpdateBeatById: (sceneId: string, beatId: string, updater: (b: ScriptBeat) => ScriptBeat) => void;
  onReorderBeat: (sceneIdx: number, fromIdx: number, toIdx: number) => void;
  onRemoveBeat: (sceneIdx: number, beatIdx: number) => void;
  onRefineInstruction: (instruction: string) => Promise<boolean>;
  refining?: boolean;
  voiceAction?: AiActionState;
  generatingVoiceBeatId?: string | null;
  playingVoiceTakeId?: string | null;
  activeReadBeatId?: string;
  onGenerateVoice?: (elementId: string, isRegenerate: boolean) => void | Promise<void>;
  onPlayVoiceTake?: (takeId: string, audioUrl: string) => void;
  onStopVoicePlayback?: () => void;
  onPreferVoiceTake?: (elementId: string, takeId: string) => void;
  onDeleteVoiceTake?: (elementId: string, takeId: string) => void;
  onDeliveryNoteCommit?: (elementId: string, deliveryNote: string) => Promise<void> | void;
}

const SceneHeaderInlineEditor: React.FC<{
  scene: ScreenplayScene;
  sceneIdx: number;
  scenesCount: number;
  projectId: string;
  assets: ProjectAsset[];
  onAssetCreated: (asset: ProjectAsset, updatedProject?: FilmProject) => void;
  onAssetCreatePendingChange?: (delta: number) => void;
  onUpdateScene: (sceneIdx: number, patch: Partial<ScreenplayScene>) => void;
  onUpdateSceneById: (sceneId: string, updater: (scene: ScreenplayScene) => ScreenplayScene) => void;
  onDelete: () => void;
  onConfirm: () => void;
  onCancel: () => void;
}> = ({
  scene,
  sceneIdx,
  scenesCount,
  projectId,
  assets,
  onAssetCreated,
  onAssetCreatePendingChange,
  onUpdateScene,
  onUpdateSceneById,
  onDelete,
  onConfirm,
  onCancel,
}) => {
  const locationAsset = assets.find((a) => a.id === scene.locationId);
  const locationName = locationAsset?.name ?? '';
  const setting: SceneSetting = scene.setting ?? 'INT';
  const timeOfDay = scene.timeOfDay ?? '';
  const previewSlugline = formatSluglinePreview(setting, locationName, timeOfDay);

  return (
    <div className="rounded-md border border-transparent px-1.5 py-0.5 space-y-1">
      {/* Heading controls wrap to their own full-width line so the location field has room. */}
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 min-h-6">
        <span className="shrink-0 text-[10px] font-mono uppercase tracking-wider text-text-muted">
          {scenesCount > 1 ? `${sceneIdx + 1}/${scenesCount}` : `${sceneIdx + 1}`} · Heading
        </span>
        <div className="order-last basis-full min-w-0 flex items-center gap-1.5">
          <Select
            value={setting}
            onValueChange={(nextSetting) => {
              const val = nextSetting as SceneSetting;
              onUpdateScene(sceneIdx, {
                setting: val,
                slugline: formatSluglinePreview(val, locationName, timeOfDay),
              });
            }}
          >
            <SelectTrigger
              aria-label="Scene setting"
              className="h-5 w-[4.5rem] shrink-0 px-1 text-[10px] font-mono uppercase tracking-wider bg-transparent border-0 border-b border-dotted border-text-muted rounded-none"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SCENE_SETTINGS.map((opt) => (
                <SelectItem key={opt} value={opt}>
                  {opt}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <AssetCombobox
            category="environment"
            valueId={scene.locationId}
            displayValue={locationName}
            assets={assets}
            projectId={projectId}
            onSelect={(asset) => {
              const targetSceneId = scene.id;
              onUpdateSceneById(targetSceneId, (s) => ({
                ...s,
                locationId: asset.id,
                slugline: formatSluglinePreview(s.setting ?? 'INT', asset.name, s.timeOfDay ?? ''),
              }));
            }}
            onAssetCreated={onAssetCreated}
            onCreatingChange={(creating) => onAssetCreatePendingChange?.(creating ? 1 : -1)}
            ariaLabel="Scene location"
            placeholder="Location"
            className="flex-1 min-w-0 h-5 leading-5 bg-transparent p-0 border-b border-dotted border-text-muted focus:border-text-primary text-[10px] font-mono uppercase tracking-wider text-text-primary placeholder:text-text-muted focus:outline-none"
          />
          <input
            type="text"
            aria-label="Time of day"
            value={timeOfDay}
            onChange={(e) => {
              const nextTime = e.target.value;
              onUpdateScene(sceneIdx, {
                timeOfDay: nextTime,
                slugline: formatSluglinePreview(setting, locationName, nextTime),
              });
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') onConfirm();
              if (e.key === 'Escape') onCancel();
            }}
            placeholder="DAY / NIGHT"
            className="w-14 shrink-0 h-5 leading-5 bg-transparent p-0 border-b border-dotted border-text-muted focus:border-text-primary text-[10px] font-mono uppercase tracking-wider text-text-muted focus:text-text-primary placeholder:text-text-muted/60 focus:outline-none"
          />
        </div>
        <div className="ml-auto shrink-0 flex items-center gap-0.5">
          <button
            type="button"
            onClick={onDelete}
            className="size-4 rounded flex items-center justify-center text-text-muted hover:text-red-400 hover:bg-surface transition"
            title="Delete scene"
          >
            <Trash2 className="size-2.5" />
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="size-4 rounded flex items-center justify-center text-emerald-400 hover:bg-surface transition"
            title="Done"
          >
            <Check className="size-2.5" />
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="size-4 rounded flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-surface transition"
            title="Cancel"
          >
            <X className="size-2.5" />
          </button>
        </div>
      </div>
      <div className="text-[9.5px] font-mono uppercase tracking-wider text-text-muted truncate" title="Composed slugline">
        {previewSlugline}
      </div>
      <AutoGrowTextarea
        autoFocus
        value={scene.objective}
        onChange={(e) => onUpdateScene(sceneIdx, { objective: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            onConfirm();
          }
          if (e.key === 'Escape') onCancel();
        }}
        title="Scene objective / dramatic turn"
        placeholder="Scene objective..."
        className="block w-full min-h-[18px] leading-snug bg-transparent p-0 border-b border-dotted border-text-muted focus:border-text-primary text-[13px] font-semibold font-sans text-text-primary placeholder:text-text-muted focus:outline-none"
      />
    </div>
  );
};

const speakerHeading = (
  beat: Extract<ScriptBeat, { kind: 'dialogue' }>,
  assets?: ProjectAsset[],
) => {
  const name = assets?.find((a) => a.id === beat.speakerId)?.name ?? beat.speaker;
  return `${name}${beat.channel === 'voice_over' ? ' (V.O.)' : beat.channel === 'off_screen' ? ' (O.S.)' : ''}`;
};

/* Calm Paper Screenplay View (Clean Read + Inline Edit Actions) */
export const ScriptPaperVariant: React.FC<ScriptPaperProps> = ({
  scenes,
  sceneIdx,
  projectId,
  assets,
  preferStoryId,
  storyFolder,
  onAssetCreated,
  onAssetCreatePendingChange,
  onSceneIdxChange,
  editingBeatId,
  focusedBeatId,
  onEditingBeatIdChange,
  onUpdateScene,
  onUpdateSceneById,
  onRemoveScene,
  onUpdateBeat,
  onUpdateBeatById,
  onReorderBeat,
  onRemoveBeat,
  onRefineInstruction,
  refining = false,
  voiceAction,
  generatingVoiceBeatId,
  playingVoiceTakeId,
  activeReadBeatId,
  onGenerateVoice,
  onPlayVoiceTake,
  onStopVoicePlayback,
  onPreferVoiceTake,
  onDeleteVoiceTake,
  onDeliveryNoteCommit,
}) => {
  const [beatSnapshot, setBeatSnapshot] = useState<ScriptBeat | null>(() => scenes[sceneIdx]?.elements.find((beat) => beat.id === editingBeatId) ?? null);
  const [editingSceneId, setEditingSceneId] = useState<string | null>(null);
  const [sceneSnapshot, setSceneSnapshot] = useState<Pick<
    ScreenplayScene,
    'setting' | 'locationId' | 'timeOfDay' | 'slugline' | 'objective'
  > | null>(null);
  const [sceneAiPrompt, setSceneAiPrompt] = useState('');

  const [draggedIdx, setDraggedIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  useEffect(() => {
    if (sceneIdx >= scenes.length && scenes.length > 0) {
      onSceneIdxChange(scenes.length - 1);
    }
  }, [scenes.length, sceneIdx, onSceneIdxChange]);

  useEffect(() => {
    if (editingBeatId) {
      setEditingSceneId(null);
      setSceneSnapshot(null);
    }
  }, [editingBeatId]);

  const safeIdx = Math.min(sceneIdx, Math.max(0, scenes.length - 1));
  const scene = scenes[safeIdx];
  if (!scene) return null;
  const elements = scene.elements ?? [];

  const startEditBeat = (beat: ScriptBeat) => {
    setEditingSceneId(null);
    setSceneSnapshot(null);
    setBeatSnapshot({ ...beat });
    onEditingBeatIdChange(beat.id);
  };

  const cancelEditBeat = (beatIdx: number, beatId: string) => {
    if (beatSnapshot && beatSnapshot.id === beatId) {
      onUpdateBeat(safeIdx, beatIdx, () => beatSnapshot);
    }
    onEditingBeatIdChange(null);
    setBeatSnapshot(null);
  };

  const startEditScene = (target: ScreenplayScene) => {
    onEditingBeatIdChange(null);
    setBeatSnapshot(null);
    setSceneSnapshot({
      setting: target.setting,
      locationId: target.locationId,
      timeOfDay: target.timeOfDay,
      slugline: target.slugline,
      objective: target.objective,
    });
    setEditingSceneId(target.id);
  };

  const cancelEditScene = () => {
    if (sceneSnapshot) {
      onUpdateScene(safeIdx, sceneSnapshot);
    }
    setEditingSceneId(null);
    setSceneSnapshot(null);
  };

  const runDraftEmptyScene = async () => {
    if (refining) return;
    const hint = sceneAiPrompt.trim();
    const instruction = `Generate elements (action, dialogue, silence, cue) for the empty Scene ${safeIdx + 1} ("${scene.slugline}"${scene.objective ? `, objective: "${scene.objective}"` : ''})${hint ? ` following this direction: ${hint}` : ' continuing naturally from the surrounding scenes'}. Keep all other scenes unchanged.`;
    const ok = await onRefineInstruction(instruction);
    if (ok) {
      setSceneAiPrompt('');
    }
  };

  return (
    <div className="flex flex-col font-mono">
      {/* Sticky Scene Header with Edge Chevrons (no floating hover overlays) */}
      <div className="sticky top-0 z-10 bg-surface pt-2.5 pb-2 mb-2 border-b border-subtle/60 flex items-stretch gap-1">
        <button
          type="button"
          disabled={safeIdx === 0}
          onClick={() => {
            onEditingBeatIdChange(null);
            setEditingSceneId(null);
            onSceneIdxChange(Math.max(0, safeIdx - 1));
          }}
          className="w-5 shrink-0 flex items-center justify-center rounded-md text-text-muted hover:text-text-primary hover:bg-canvas/70 disabled:opacity-25 transition"
          title="Previous scene"
        >
          <ChevronLeft className="size-3.5" />
        </button>

        <div className="flex-1 min-w-0">
          {editingSceneId === scene.id ? (
            <SceneHeaderInlineEditor
              scene={scene}
              sceneIdx={safeIdx}
              scenesCount={scenes.length}
              projectId={projectId}
              assets={assets}
              onAssetCreated={onAssetCreated}
              onAssetCreatePendingChange={onAssetCreatePendingChange}
              onUpdateScene={onUpdateScene}
              onUpdateSceneById={onUpdateSceneById}
              onDelete={() => {
                setEditingSceneId(null);
                setSceneSnapshot(null);
                onRemoveScene(safeIdx);
              }}
              onConfirm={() => {
                setEditingSceneId(null);
                setSceneSnapshot(null);
              }}
              onCancel={cancelEditScene}
            />
          ) : (
            <button
              type="button"
              onClick={() => startEditScene(scene)}
              className="w-full text-left space-y-0.5 px-1.5 py-0.5 rounded-md border border-transparent hover:bg-canvas/50 transition block"
              title="Click to edit scene heading"
            >
              <span className="block h-4 leading-4 border-b border-transparent text-[10px] font-mono uppercase tracking-wider text-text-muted truncate">
                <span className="mr-1.5">
                  {scenes.length > 1 ? `${safeIdx + 1}/${scenes.length}` : `${safeIdx + 1}`} ·
                </span>
                {scene.slugline}
              </span>
              <p className="min-h-[18px] leading-snug line-clamp-2 border-b border-transparent text-[13px] font-semibold text-text-primary font-sans">
                {scene.objective || <span className="text-text-muted font-normal">Scene objective...</span>}
              </p>
            </button>
          )}
        </div>

        <button
          type="button"
          disabled={safeIdx >= scenes.length - 1}
          onClick={() => {
            onEditingBeatIdChange(null);
            setEditingSceneId(null);
            onSceneIdxChange(Math.min(scenes.length - 1, safeIdx + 1));
          }}
          className="w-5 shrink-0 flex items-center justify-center rounded-md text-text-muted hover:text-text-primary hover:bg-canvas/70 disabled:opacity-25 transition"
          title="Next scene"
        >
          <ChevronRight className="size-3.5" />
        </button>
      </div>

      {/* Active Scene Elements (or Empty Scene State) */}
      {elements.length === 0 ? (
        <div className="rounded-xl border border-dashed border-subtle bg-canvas/40 px-4 py-5 text-center space-y-2.5 font-sans">
          <p className="text-xs font-medium text-text-primary">This scene is empty</p>
          <input
            type="text"
            disabled={refining}
            value={sceneAiPrompt}
            onChange={(e) => setSceneAiPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void runDraftEmptyScene();
            }}
            placeholder="Optional direction for this scene..."
            className="w-full h-7 rounded-md bg-surface border border-subtle px-2.5 text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:border-text-primary"
          />
          <button
            type="button"
            disabled={refining}
            onClick={() => void runDraftEmptyScene()}
            className="h-7 px-3 rounded-lg bg-card hover:bg-surface border border-subtle text-[11px] font-mono text-text-primary inline-flex items-center gap-1.5 transition disabled:opacity-50"
          >
            {refining ? <Loader2 className="size-3 animate-spin" /> : <Sparkles className="size-3" />}
            <span>{refining ? 'Generating…' : 'Generate Scene with AI'}</span>
          </button>
        </div>
      ) : (
        <div className="space-y-1.5 pt-4">
          {elements.map((beat, beatIdx) => {
            const isEditing = editingBeatId === beat.id;
            const isDropTarget = dragOverIdx === beatIdx && draggedIdx !== null && draggedIdx !== beatIdx;

            return (
              <div
                key={beat.id}
                data-screenplay-beat={beat.id}
                tabIndex={focusedBeatId === beat.id ? -1 : undefined}
                draggable={!isEditing}
                onDragStart={(e) => {
                  setDraggedIdx(beatIdx);
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', String(beatIdx));
                }}
                onDragOver={(e) => {
                  if (draggedIdx === null) return;
                  e.preventDefault();
                  if (dragOverIdx !== beatIdx) setDragOverIdx(beatIdx);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (draggedIdx !== null && draggedIdx !== beatIdx) {
                    onReorderBeat(safeIdx, draggedIdx, beatIdx);
                  }
                  setDraggedIdx(null);
                  setDragOverIdx(null);
                }}
                onDragEnd={() => {
                  setDraggedIdx(null);
                  setDragOverIdx(null);
                }}
                className={`group flex items-start gap-1 pl-1 pr-2 rounded-md transition ${
                  isDropTarget ? 'border-t-2 border-text-primary pt-1' : focusedBeatId === beat.id ? 'bg-primary/10 ring-1 ring-primary/50' : ''
                } ${draggedIdx === beatIdx ? 'opacity-40' : ''}`}
              >
                {/* Quiet Left Drag Handle Only */}
                <div
                  className={`w-4 shrink-0 pt-1.5 flex items-center justify-center transition-opacity ${
                    isEditing ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                  }`}
                >
                  <span
                    className="p-0.5 rounded text-text-muted hover:text-text-primary cursor-grab active:cursor-grabbing"
                    title="Drag to reorder"
                  >
                    <GripVertical className="size-3" />
                  </span>
                </div>

                {/* Block Body */}
                <div className="flex-1 min-w-0">
                  {isEditing ? (
                    <InlineBeatEditor
                      beat={beat}
                      sceneId={scene.id}
                      sceneIdx={safeIdx}
                      beatIdx={beatIdx}
                      canDelete={elements.length > 1}
                      projectId={projectId}
                      assets={assets}
                      preferStoryId={preferStoryId}
                      storyFolder={storyFolder}
                      onAssetCreated={onAssetCreated}
                      onAssetCreatePendingChange={onAssetCreatePendingChange}
                      onUpdateBeat={onUpdateBeat}
                      onUpdateBeatById={onUpdateBeatById}
                      onDelete={() => {
                        onEditingBeatIdChange(null);
                        setBeatSnapshot(null);
                        onRemoveBeat(safeIdx, beatIdx);
                      }}
                      onConfirm={() => {
                        onEditingBeatIdChange(null);
                        setBeatSnapshot(null);
                      }}
                      onCancel={() => cancelEditBeat(beatIdx, beat.id)}
                      onRefineBeat={(prompt) =>
                        onRefineInstruction(
                          `In Scene ${safeIdx + 1} (${scene.slugline}), revise ONLY element #${beatIdx + 1} (id: "${beat.id}"): ${prompt}. Keep all other elements and scenes unchanged.`,
                        )
                      }
                      refining={refining}
                    />
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => startEditBeat(beat)}
                        className="w-full text-left rounded-md border border-transparent px-1.5 py-1 hover:bg-canvas/70 transition block"
                        title="Click to edit"
                      >
                        {beat.kind === 'action' && (
                          <p className="text-[11.5px] leading-relaxed text-text-primary">
                            {beat.description || <span className="text-text-muted italic">Empty action…</span>}
                          </p>
                        )}
                        {beat.kind === 'dialogue' && (
                          <div className="mx-auto max-w-[82%] space-y-0.5 py-0.5">
                            <p className="text-[11px] font-bold uppercase tracking-wider text-text-primary text-center">
                              {speakerHeading(beat, assets)}
                            </p>
                            {beat.delivery && (
                              <p className="text-[10px] text-text-muted text-center">({beat.delivery})</p>
                            )}
                            <p className="text-[11.5px] leading-relaxed text-text-primary">
                              {beat.line || <span className="text-text-muted italic">Empty line…</span>}
                            </p>
                          </div>
                        )}
                        {beat.kind === 'silence' && (
                          <p className="text-[11px] italic text-text-muted text-center py-0.5">
                            — {beat.beatNote || 'Silence…'} —
                          </p>
                        )}
                        {beat.kind === 'cue' && (
                          <p className="text-[10.5px] uppercase tracking-wider text-text-muted text-right">
                            [{beat.cueType}: {beat.description || 'Cue…'}]
                          </p>
                        )}
                      </button>
                      {beat.kind === 'dialogue' && (
                        <DialogueVoiceRow
                          beat={beat}
                          assets={assets}
                          voiceAction={voiceAction}
                          generating={generatingVoiceBeatId === beat.id}
                          playingTakeId={playingVoiceTakeId}
                          activeRead={activeReadBeatId === beat.id}
                          onGenerate={onGenerateVoice}
                          onPlayTake={onPlayVoiceTake}
                          onStopPlayback={onStopVoicePlayback}
                          onPreferTake={onPreferVoiceTake}
                          onDeleteTake={onDeleteVoiceTake}
                          onDeliveryNoteCommit={onDeliveryNoteCommit}
                        />
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
