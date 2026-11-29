import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  AudioLines,
  Check,
  Loader2,
  Play,
  RefreshCw,
  Sparkles,
  Square,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { compileScriptNarration } from '../../../../../server/src/domain/screenplay';
import { apiJson, projectRevision } from '../../../services/api';
import { toast } from '../../../services/toastService';
import { useHudDraft } from '../graph/HudDraftContext';
import type {
  FilmProject,
  ProjectAsset,
  VersionNode,
  VoiceController,
  VoiceLineCue,
  VoiceSettings,
} from '../../../types';
import { Badge } from '../../ui/badge';
import { Button, IconButton } from '../../ui/button';
import { cn } from '../../ui/cn';

export interface VoiceFloatingHudProps {
  node: VersionNode;
  project: FilmProject;
  onUpdateProject: (updated: FilmProject) => void;
  onOpenTakeNode?: (takeNodeId: string) => void;
  initialProviders?: VoiceProviderInfo[];
  initialVoices?: VoiceCatalogEntry[];
  onClose: () => void;
}

interface VoiceCatalogEntry {
  id: string;
  label?: string;
  name?: string;
  description?: string;
  genderHint?: string;
}

interface VoiceProviderInfo {
  id: string;
  label: string;
  available?: boolean;
  availability?: { available?: boolean; reason?: string };
  models: Array<{ id: string; label: string }>;
}

const DELIVERY_PRESETS: Array<{ value: VoiceSettings['deliveryPreset']; label: string }> = [
  { value: 'neutral', label: 'Neutral' },
  { value: 'warm', label: 'Warm' },
  { value: 'serious', label: 'Serious' },
  { value: 'energetic', label: 'Energetic' },
  { value: 'calm', label: 'Calm' },
  { value: 'dramatic', label: 'Dramatic' },
];

export const VoiceFloatingHud: React.FC<VoiceFloatingHudProps> = ({
  node,
  project,
  onUpdateProject,
  initialProviders,
  initialVoices,
  onClose,
}) => {
  const controller: VoiceController = node.voiceController ?? {
    schemaVersion: 2,
    source: { mode: 'manual', text: '' },
    settings: {
      providerId: 'gemini',
      modelId: 'gemini-2.5-flash-preview-tts',
      voiceId: 'Kore',
      language: 'en-US',
      deliveryPreset: 'neutral',
      directionText: '',
    },
    lines: [],
    takes: [],
  };

  const [providers, setProviders] = useState<VoiceProviderInfo[]>(initialProviders ?? []);
  const [voices, setVoices] = useState<VoiceCatalogEntry[]>(initialVoices ?? []);
  const [manualText, setManualText] = useState<string>(
    controller.source.mode === 'manual' ? controller.source.text : '',
  );
  const [settings, setSettings] = useState<VoiceSettings>(controller.settings);
  const [generatingLineId, setGeneratingLineId] = useState<string | null>(null);
  const [busy, setBusy] = useState<'sync' | 'generate' | 'save' | null>(null);
  const [isSaved, setIsSaved] = useState(false);
  const [playingLineId, setPlayingLineId] = useState<string | null>(null);
  const [isPlayingTableRead, setIsPlayingTableRead] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const tableReadCancelRef = useRef(false);

  const characterAssets = useMemo<ProjectAsset[]>(
    () =>
      Object.values(project.assets ?? {}).filter((a) => a.category === 'character'),
    [project.assets],
  );

  useEffect(() => {
    setSettings(controller.settings);
    if (controller.source.mode === 'manual') {
      setManualText(controller.source.text);
    }
  }, [node.id, controller.settings, controller.source]);

  useEffect(() => {
    let active = true;
    apiJson<{ providers: VoiceProviderInfo[] }>('/api/voice/providers')
      .then((res) => {
        if (active) setProviders(res.providers ?? []);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    apiJson<{ voices: VoiceCatalogEntry[] }>(
      `/api/voice/providers/${encodeURIComponent(settings.providerId)}/voices?modelId=${encodeURIComponent(settings.modelId)}`,
    )
      .then((res) => {
        if (active) setVoices(res.voices ?? []);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [settings.providerId, settings.modelId]);

  useEffect(() => {
    return () => {
      tableReadCancelRef.current = true;
      audioRef.current?.pause();
    };
  }, []);

  const stopPlayback = () => {
    tableReadCancelRef.current = true;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    setIsPlayingTableRead(false);
    setPlayingLineId(null);
  };

  const playAudioUrl = (audioUrl: string): Promise<void> =>
    new Promise((resolve) => {
      const audio = new Audio(`/api/projects/${project.id}/media/${audioUrl}`);
      audioRef.current = audio;
      audio.onended = () => resolve();
      audio.onerror = () => resolve();
      audio.play().catch(() => resolve());
    });

  const handlePlaySingleTake = async (lineId: string, audioUrl: string) => {
    stopPlayback();
    setPlayingLineId(lineId);
    await playAudioUrl(audioUrl);
    setPlayingLineId(null);
  };

  const handlePlayTableRead = async () => {
    const lines = controller.lines ?? [];
    if (lines.length === 0) return;
    stopPlayback();
    tableReadCancelRef.current = false;
    setIsPlayingTableRead(true);

    for (const line of lines) {
      if (tableReadCancelRef.current) break;
      setPlayingLineId(line.id);
      if (line.kind === 'dialogue') {
        const take =
          line.takes.find((t) => t.id === line.selectedTakeId) ??
          line.takes[line.takes.length - 1];
        if (take?.audioUrl) {
          await playAudioUrl(take.audioUrl);
        }
      }
      if (tableReadCancelRef.current) break;
      const pauseMs = Math.round((line.pauseSec ?? (line.kind === 'silence' ? 1.5 : 0.35)) * 1000);
      if (pauseMs > 0) {
        await new Promise((r) => setTimeout(r, pauseMs));
      }
    }

    setIsPlayingTableRead(false);
    setPlayingLineId(null);
  };

  const handleSyncFromScene = async () => {
    setBusy('sync');
    try {
      const res = await apiJson<{ project: FilmProject }>(
        `/api/projects/${project.id}/voice-nodes/${node.id}/sync-lines`,
        { method: 'POST' },
      );
      onUpdateProject(res.project);
      toast.success('Synced dialogue cues from Scene');
    } catch (err: any) {
      toast.error(err?.message ?? 'Failed to sync dialogue lines');
    } finally {
      setBusy(null);
    }
  };

  const handlePatchLine = async (
    lineId: string,
    patch: { characterAssetId?: string | null; selectedTakeId?: string; text?: string },
  ) => {
    try {
      const res = await apiJson<{ project: FilmProject }>(
        `/api/projects/${project.id}/voice-nodes/${node.id}/lines/${lineId}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            revision: projectRevision(project.id) || project.revision || 0,
            ...patch,
          }),
        },
      );
      onUpdateProject(res.project);
    } catch (err: any) {
      toast.error(err?.message ?? 'Failed to update dialogue line');
    }
  };

  const handleGenerateLine = async (lineId: string) => {
    setGeneratingLineId(lineId);
    try {
      const res = await apiJson<{ project: FilmProject }>(
        `/api/projects/${project.id}/voice-nodes/${node.id}/lines/${lineId}/generate`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            revision: projectRevision(project.id) || project.revision || 0,
          }),
        },
      );
      onUpdateProject(res.project);
      toast.success('Generated voice take');
    } catch (err: any) {
      toast.error(err?.message ?? 'Voice synthesis failed');
    } finally {
      setGeneratingLineId(null);
    }
  };

  const handleDeleteLineTake = async (lineId: string, takeId: string) => {
    try {
      const res = await apiJson<{ project: FilmProject }>(
        `/api/projects/${project.id}/voice-nodes/${node.id}/lines/${lineId}/takes/${takeId}`,
        { method: 'DELETE' },
      );
      onUpdateProject(res.project);
      toast.success('Deleted voice take');
    } catch (err: any) {
      toast.error(err?.message ?? 'Failed to delete take');
    }
  };

  const linkedScriptNarration = useMemo(() => {
    if (controller.source.mode !== 'linked-script') return '';
    const scriptNode = project.nodes?.[controller.source.scriptNodeId];
    return compileScriptNarration(scriptNode?.artifacts?.scenes ?? []);
  }, [controller.source, project.nodes]);

  const activeNarrationText =
    controller.source.mode === 'linked-script' ? linkedScriptNarration : manualText;

  const isSceneMode = controller.source.mode === 'linked-scene';
  const isDirty =
    !isSceneMode &&
    (JSON.stringify(settings) !== JSON.stringify(controller.settings) ||
      (controller.source.mode === 'manual' && manualText !== controller.source.text));

  const handleSaveSettings = async (): Promise<boolean> => {
    setBusy('save');
    try {
      const res = await apiJson<{ project: FilmProject }>(
        `/api/projects/${project.id}/voice-nodes/${node.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            revision: projectRevision(project.id) || project.revision || 0,
            settings,
            ...(controller.source.mode === 'manual'
              ? { source: { mode: 'manual', text: manualText } }
              : {}),
          }),
        },
      );
      onUpdateProject(res.project);
      setIsSaved(true);
      setTimeout(() => setIsSaved(false), 2000);
      return true;
    } catch (err: any) {
      toast.error(err?.message ?? 'Failed to save voice settings');
      return false;
    } finally {
      setBusy(null);
    }
  };

  const handleCancelSettings = () => {
    setSettings(controller.settings);
    if (controller.source.mode === 'manual') {
      setManualText(controller.source.text);
    }
  };

  useHudDraft(isDirty, handleSaveSettings);

  const handleGenerateManual = async () => {
    if (!activeNarrationText.trim()) {
      toast.warning('No narration text to synthesize.');
      return;
    }
    setBusy('generate');
    try {
      if (isDirty) {
        const saved = await handleSaveSettings();
        if (!saved) return;
      }
      const res = await apiJson<{ project: FilmProject }>(
        `/api/projects/${project.id}/voice-nodes/${node.id}/generate-inline`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            revision: projectRevision(project.id) || project.revision || 0,
            text: activeNarrationText,
          }),
        },
      );
      onUpdateProject(res.project);
      toast.success('Generated voice take');
    } catch (err: any) {
      toast.error(err?.message ?? 'Voice synthesis failed');
    } finally {
      setBusy(null);
    }
  };

  const lines: VoiceLineCue[] = controller.lines ?? [];
  const dialogueLines = lines.filter((l) => l.kind === 'dialogue');
  const readyCount = dialogueLines.filter((l) => l.takes.length > 0).length;
  const activeProvider = providers.find((p) => p.id === settings.providerId) ?? providers[0];

  return (
    <div
      data-testid="voice-floating-hud"
      className="w-[460px] max-w-[calc(100vw-2rem)] max-h-[82vh] flex flex-col overflow-hidden rounded-2xl border border-subtle bg-surface text-text-primary shadow-dialog z-40"
    >
      {/* Sticky Header */}
      <div className="shrink-0 flex items-center justify-between gap-2 border-b border-subtle bg-surface/95 px-4 pt-3.5 pb-2.5 backdrop-blur-xl">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-md border border-subtle bg-card text-text-primary">
            <AudioLines className="size-3.5" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{node.title}</p>
            <p className="font-mono text-[11px] text-text-muted">
              {isSceneMode
                ? `Scene Dialogue · ${readyCount}/${dialogueLines.length} lines ready`
                : controller.source.mode === 'linked-script'
                  ? 'Script Narration'
                  : 'Manual Voiceover'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {isSceneMode && (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy !== null}
              onClick={() => void handleSyncFromScene()}
            >
              <RefreshCw className={cn('size-3', busy === 'sync' && 'animate-spin')} />
              <span>Sync</span>
            </Button>
          )}
          <IconButton label="Close voice HUD" size="icon-sm" variant="quiet" onClick={onClose}>
            <X className="size-3.5" />
          </IconButton>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3.5">
      {/* Scene Table-Read Cue Sheet */}
      {isSceneMode ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between rounded-xl border border-subtle bg-card px-3 py-2">
            <span className="text-xs text-text-muted">
              Cast voices come from Character Assets, or override per line below.
            </span>
            {isPlayingTableRead ? (
              <Button size="sm" variant="secondary" onClick={stopPlayback}>
                <Square className="size-3" />
                <span>Stop</span>
              </Button>
            ) : (
              <Button
                size="sm"
                variant="primary"
                disabled={readyCount === 0}
                onClick={() => void handlePlayTableRead()}
              >
                <Play className="size-3" />
                <span>Play Table-Read</span>
              </Button>
            )}
          </div>

          {lines.length === 0 ? (
            <div className="rounded-xl border border-subtle bg-card p-4 text-center text-xs text-text-muted">
              No dialogue or silence beats found in this Scene yet. Add dialogue in Script and click Sync.
            </div>
          ) : (
            <div className="space-y-2">
              {lines.map((line) => {
                if (line.kind === 'silence') {
                  return (
                    <div
                      key={line.id}
                      className={cn(
                        'flex items-center justify-between rounded-lg border border-dashed px-3 py-1.5 text-[11px] font-mono text-text-muted',
                        playingLineId === line.id ? 'border-primary bg-primary/10' : 'border-subtle',
                      )}
                    >
                      <span>SILENCE BEAT</span>
                      <span>{(line.pauseSec ?? 1.5).toFixed(1)}s pause</span>
                    </div>
                  );
                }

                const linkedAsset = line.characterAssetId
                  ? project.assets?.[line.characterAssetId]
                  : undefined;
                const activeTake =
                  line.takes.find((t) => t.id === line.selectedTakeId) ??
                  line.takes[line.takes.length - 1];
                const isStale =
                  Boolean(activeTake) &&
                  activeTake!.transcriptSnapshot.trim() !== (line.text ?? '').trim();
                const isGenerating = generatingLineId === line.id;

                return (
                  <div
                    key={line.id}
                    className={cn(
                      'rounded-xl border p-3 space-y-2 transition',
                      playingLineId === line.id
                        ? 'border-primary bg-primary/10'
                        : 'border-subtle bg-card',
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-xs font-semibold uppercase tracking-wide truncate">
                          {line.characterName ?? 'SPEAKER'}
                        </span>
                        {line.parenthetical && (
                          <span className="text-[11px] italic text-text-muted truncate">
                            ({line.parenthetical})
                          </span>
                        )}
                        {isStale && (
                          <Badge className="gap-1 text-amber-300 border-amber-500/40">
                            <AlertTriangle className="size-2.5" />
                            Out of date
                          </Badge>
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {characterAssets.length > 0 && (
                          <select
                            aria-label="Assign Character Asset"
                            value={line.characterAssetId ?? ''}
                            onChange={(e) =>
                              void handlePatchLine(line.id, {
                                characterAssetId: e.target.value || null,
                              })
                            }
                            className="h-6 max-w-[130px] rounded-md border border-subtle bg-surface px-1.5 text-[11px] text-text-primary"
                          >
                            <option value="">Default voice</option>
                            {characterAssets.map((asset) => (
                              <option key={asset.id} value={asset.id}>
                                {asset.name}
                                {asset.voiceProfile ? ' (Cast)' : ''}
                              </option>
                            ))}
                          </select>
                        )}
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={isGenerating}
                          onClick={() => void handleGenerateLine(line.id)}
                        >
                          {isGenerating ? (
                            <Loader2 className="size-3 animate-spin" />
                          ) : (
                            <Sparkles className="size-3" />
                          )}
                          <span>{line.takes.length > 0 ? 'Re-roll' : 'Generate'}</span>
                        </Button>
                      </div>
                    </div>

                    <p className="text-xs leading-relaxed text-text-primary">
                      {line.text}
                    </p>

                    {linkedAsset?.voiceProfile && (
                      <div className="flex items-center gap-1 text-[10px] text-text-muted">
                        <UserCheck className="size-3 text-emerald-400" />
                        <span>
                          Using {linkedAsset.name} cast ({linkedAsset.voiceProfile.settings.voiceId} ·{' '}
                          {linkedAsset.voiceProfile.settings.deliveryPreset})
                        </span>
                      </div>
                    )}

                    {line.takes.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        {line.takes.map((take) => {
                          const isSelected = activeTake?.id === take.id;
                          return (
                            <div
                              key={take.id}
                              className={cn(
                                'inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px]',
                                isSelected
                                  ? 'border-primary/60 bg-primary/15 text-text-primary'
                                  : 'border-subtle bg-surface text-text-muted',
                              )}
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  void handlePatchLine(line.id, { selectedTakeId: take.id })
                                }
                                className="inline-flex items-center gap-1 font-medium"
                              >
                                {isSelected && <Check className="size-2.5 text-primary" />}
                                <span>{take.label}</span>
                                <span className="font-mono text-[10px] opacity-75">
                                  {take.durationSec.toFixed(1)}s
                                </span>
                              </button>
                              <button
                                type="button"
                                aria-label={`Play ${take.label}`}
                                onClick={() => void handlePlaySingleTake(line.id, take.audioUrl)}
                                className="p-0.5 hover:text-text-primary"
                              >
                                <Play className="size-2.5" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Delete ${take.label}`}
                                onClick={() => void handleDeleteLineTake(line.id, take.id)}
                                className="p-0.5 hover:text-destructive"
                              >
                                <Trash2 className="size-2.5" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* Manual / Linked-Script Narration Mode */
        <div className="space-y-3">
          {controller.source.mode === 'linked-script' ? (
            <div className="space-y-1">
              <div className="max-h-36 overflow-y-auto rounded-xl border border-subtle bg-card p-3 text-xs leading-relaxed text-text-primary whitespace-pre-wrap">
                {linkedScriptNarration || (
                  <span className="text-text-muted italic">
                    No narration text in linked Script yet. Add scenes or dialogue in Script.
                  </span>
                )}
              </div>
              <p className="text-[11px] text-text-muted">
                Compiled from linked Script. Edit scenes or dialogue in the Script node.
              </p>
            </div>
          ) : (
            <textarea
              rows={4}
              value={manualText}
              onChange={(e) => setManualText(e.target.value)}
              placeholder="Enter narration or voiceover lines..."
              className="w-full rounded-xl border border-subtle bg-card p-3 text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-1 focus:ring-primary"
            />
          )}

          <div className="grid grid-cols-2 gap-2 text-xs">
            <label className="space-y-1">
              <span className="text-[11px] text-text-muted">Voice</span>
              <select
                value={settings.voiceId}
                onChange={(e) => setSettings((s) => ({ ...s, voiceId: e.target.value }))}
                className="w-full rounded-lg border border-subtle bg-card px-2 py-1.5 text-xs"
              >
                {voices.length > 0 ? (
                  voices.map((v) => {
                    const title = v.label ?? v.name ?? v.id;
                    const meta = [v.description, v.genderHint].filter(Boolean).join(' · ');
                    return (
                      <option key={v.id} value={v.id}>
                        {meta ? `${title} — ${meta}` : title}
                      </option>
                    );
                  })
                ) : (
                  <option value={settings.voiceId}>{settings.voiceId}</option>
                )}
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-[11px] text-text-muted">Delivery</span>
              <select
                value={settings.deliveryPreset}
                onChange={(e) =>
                  setSettings((s) => ({
                    ...s,
                    deliveryPreset: e.target.value as VoiceSettings['deliveryPreset'],
                  }))
                }
                className="w-full rounded-lg border border-subtle bg-card px-2 py-1.5 text-xs"
              >
                {DELIVERY_PRESETS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {activeProvider && activeProvider.models.length > 1 && (
            <label className="block space-y-1 text-xs">
              <span className="text-[11px] text-text-muted">Model</span>
              <select
                value={settings.modelId}
                onChange={(e) => setSettings((s) => ({ ...s, modelId: e.target.value }))}
                className="w-full rounded-lg border border-subtle bg-card px-2 py-1.5 text-xs"
              >
                {activeProvider.models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
          )}

          <input
            type="text"
            value={settings.directionText}
            onChange={(e) => setSettings((s) => ({ ...s, directionText: e.target.value }))}
            placeholder="Vocal direction (e.g., quiet, raspy, urgent)..."
            className="w-full rounded-lg border border-subtle bg-card px-2.5 py-1.5 text-xs"
          />

          <div className="flex items-center justify-end">
            <Button
              size="sm"
              variant="primary"
              disabled={busy !== null || !activeNarrationText.trim()}
              onClick={() => void handleGenerateManual()}
            >
              {busy === 'generate' ? (
                <Loader2 className="size-3 animate-spin" />
              ) : (
                <Sparkles className="size-3" />
              )}
              <span>Generate Take</span>
            </Button>
          </div>

          {(controller.takes ?? []).length > 0 && (
            <div className="space-y-1.5 pt-1">
              {(controller.takes ?? []).map((take) => (
                <div
                  key={take.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-subtle bg-card px-2.5 py-1.5 text-xs"
                >
                  <span className="font-medium">{take.label}</span>
                  <audio
                    controls
                    src={`/api/projects/${project.id}/media/${take.audioUrl}`}
                    className="h-7 flex-1"
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      </div>

      {/* Sticky Footer for Narration Settings */}
      {!isSceneMode && (
        <div className="shrink-0 flex items-center justify-between gap-2 border-t border-subtle bg-surface px-4 py-2.5">
          <span className="text-[11px] font-mono text-text-muted">
            {isDirty ? 'Unsaved changes' : isSaved ? '✓ Applied' : 'Up to date'}
          </span>
          {isDirty && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={busy !== null}
                onClick={handleCancelSettings}
                className="h-7 px-2.5 rounded-lg bg-card hover:bg-surface border border-subtle text-[11px] font-mono text-text-muted hover:text-text-primary transition disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void handleSaveSettings()}
                className="h-7 px-2.5 rounded-lg bg-text-primary hover:opacity-90 text-surface text-[11px] font-mono font-medium inline-flex items-center gap-1 transition disabled:opacity-50"
              >
                {busy === 'save' ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" />}
                <span>{busy === 'save' ? 'Applying…' : 'Apply'}</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
