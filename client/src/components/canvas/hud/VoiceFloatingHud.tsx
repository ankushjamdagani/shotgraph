import { findSceneScript, useScreenplayNavigation } from './ScreenplayNavigation';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  AudioLines,
  Check,
  Loader2,
  Play,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { TableReadControls } from './TableReadControls';
import { isCurrentLineTake, resolveLineVoiceSettings, selectedLineTake } from '../../../../../server/src/domain/voiceContracts';
import { playClip, startAudition } from '../../../services/audioAudition';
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
  const navigation = useScreenplayNavigation();
  const screenplayDetails = useRef<HTMLDetailsElement>(null);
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
  const [batch, setBatch] = useState(false);
  const [batchFailures, setBatchFailures] = useState<string[]>([]);
  const audition = useRef<AbortController | undefined>(undefined);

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

  useEffect(() => () => audition.current?.abort(), []);
  const handlePlaySingleTake = async (lineId: string, audioUrl: string) => {
    const run = startAudition();
    audition.current = run;
    setPlayingLineId(lineId);
    try {
      await playClip(`/api/projects/${project.id}/media/${audioUrl}`, run.signal);
    } catch {
      if (!run.signal.aborted) toast.error('Could not audition this take.');
    } finally {
      if (audition.current === run) setPlayingLineId(null);
    }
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
    patch: { characterAssetId?: string | null; selectedTakeId?: string; settingsOverride?: { directionText: string } | null },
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

  const generateLine = async (lineId: string) => {
    setGeneratingLineId(lineId);
    try {
      const res = await apiJson<{ project: FilmProject }>(
        `/api/projects/${project.id}/voice-nodes/${node.id}/lines/${lineId}/generate`,
        {
          method: 'POST',
          errorToast: false,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ revision: projectRevision(project.id) || project.revision || 0 }),
        },
      );
      onUpdateProject(res.project);
    } finally {
      setGeneratingLineId(null);
    }
  };

  const handleGenerateLine = async (lineId: string) => {
    try {
      await generateLine(lineId);
      toast.success('Generated voice take');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Voice synthesis failed');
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
  const currentTake = (line: VoiceLineCue) => isCurrentLineTake(
    line, resolveLineVoiceSettings(controller.settings, line, project.assets),
  );
  const readyCount = dialogueLines.filter(currentTake).length;
  const linesToGenerate = dialogueLines.filter((line) => {
    const effective = resolveLineVoiceSettings(controller.settings, line, project.assets);
    return !line.takes.some((take) => isCurrentLineTake(line, effective, take));
  });
  const source = controller.source;
  const scene = source.mode === 'linked-scene' ? project.nodes[source.sceneNodeId] : undefined;
  const script = findSceneScript(project, scene);
  const screenplayScene = script?.artifacts.scenes?.find((entry) => entry.id === scene?.artifacts.scriptSceneId);
  const readScenes = screenplayScene ? [screenplayScene] : [];

  const generateMissing = async () => {
    setBatch(true);
    setBatchFailures([]);
    try {
      for (const line of linesToGenerate) {
        try {
          await generateLine(line.id);
        } catch (error) {
          setBatchFailures((previous) => [...previous, `${line.characterName}: ${error instanceof Error ? error.message : 'Generation failed'}`]);
        }
      }
    } finally {
      setBatch(false);
    }
  };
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
              disabled={busy !== null || batch || !!generatingLineId}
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
      <div data-inspector-scroll className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3.5">
      {/* Scene Table-Read Cue Sheet */}
      {isSceneMode ? (
        <div className="space-y-3">
          <section aria-label="Scene context" className="space-y-2 rounded-xl border border-subtle bg-card p-3">
            <div className="flex items-start justify-between gap-2">
              {screenplayScene ? (
                <p className="text-xs font-semibold">{screenplayScene.slugline}</p>
              ) : (
                <p role="status" className="text-xs text-text-muted">The linked screenplay scene is unavailable.</p>
              )}
              {navigation && scene && (
                <Button size="sm" variant="ghost" onClick={() => navigation.openEditor(scene.id)}>Open Scene</Button>
              )}
            </div>
            {screenplayScene?.objective && <p className="text-xs text-text-muted">{screenplayScene.objective}</p>}
            {screenplayScene && (
              <details ref={screenplayDetails} open={navigation?.restore?.screenplayExpanded} className="text-xs">
                <summary className="cursor-pointer font-medium">Screenplay</summary>
                <ol className="mt-2 space-y-2 border-l border-subtle pl-3">
                  {screenplayScene.elements.map((beat) => (
                    <li key={beat.id} className="whitespace-pre-wrap">
                      {beat.kind === 'dialogue' ? (
                        <><strong>{beat.speaker}{beat.channel === 'voice_over' ? ' (V.O.)' : beat.channel === 'off_screen' ? ' (O.S.)' : ''}</strong>
                          {beat.delivery && <span className="text-text-muted"> ({beat.delivery})</span>}
                          <p>{beat.line}</p></>
                      ) : beat.kind === 'cue' ? (
                        <><span className="capitalize font-medium">{beat.cueType}</span> · {beat.description}</>
                      ) : beat.kind === 'silence' ? (
                        <><span className="font-medium">Pause</span>{beat.beatNote && ` · ${beat.beatNote}`}</>
                      ) : <span className="text-text-muted">{beat.description}</span>}
                    </li>
                  ))}
                </ol>
              </details>
            )}
          </section>
          <TableReadControls project={project} scenes={readScenes}
            scriptId={script?.id ?? ''} voice={node} />
          <Button size="sm" variant="secondary" disabled={!screenplayScene || batch || !!generatingLineId || !linesToGenerate.length}
            onClick={() => void generateMissing()}>
            {batch ? 'Generating dialogue…' : 'Generate missing or outdated'}
          </Button>
          {batchFailures.length > 0 && <ul className="text-xs text-text-muted" role="status">
            {batchFailures.map((failure, index) => <li key={index}>{failure}</li>)}
          </ul>}

          {lines.length === 0 ? (
            <div className="rounded-xl border border-subtle bg-card p-4 text-center text-xs text-text-muted">
              No dialogue or silence beats found in this Scene yet. Add dialogue in Script.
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
                const activeTake = selectedLineTake(line);
                const effective = resolveLineVoiceSettings(controller.settings, line, project.assets);
                const isStale = !!activeTake && !currentTake(line);
                const hasCurrentAlternative = isStale && line.takes.some((take) => isCurrentLineTake(line, effective, take));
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
                          disabled={!screenplayScene || !!generatingLineId || batch}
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

                    <p className="text-xs leading-relaxed text-text-primary">{line.text}</p>
                    <p className="text-[11px] text-text-muted">
                      {effective.voiceId}{!linkedAsset?.voiceProfile && !linkedAsset?.voiceVariants?.length ? ' · Scene fallback' : ` · ${linkedAsset.name}`}
                      {!activeTake ? ' · Missing take' : isStale ? '' : ' · Ready'}
                      {hasCurrentAlternative ? ' · Select a current take for Cast Read' : ''}
                    </p>
                    <input
                      key={line.settingsOverride?.directionText ?? ''}
                      aria-label="Override line delivery"
                      placeholder="Override line delivery"
                      defaultValue={line.settingsOverride?.directionText ?? ''}
                      maxLength={1000}
                      onBlur={(event) => {
                        const directionText = event.target.value.trim();
                        if (directionText !== (line.settingsOverride?.directionText ?? '')) {
                          void handlePatchLine(line.id, { settingsOverride: directionText ? { directionText } : null });
                        }
                      }}
                      className="w-full rounded border border-subtle bg-surface px-2 py-1 text-xs"
                    />

                    {navigation && script && screenplayScene?.elements.some((beat) => beat.id === line.elementId && beat.kind === 'dialogue') && (
                      <button type="button" className="text-xs font-medium text-text-primary hover:underline"
                        onClick={() => navigation.openScript({
                          scriptNodeId: script.id, sceneId: screenplayScene.id, beatId: line.elementId, edit: true,
                        }, { screenplayExpanded: screenplayDetails.current?.open })}>
                        Edit in Script
                      </button>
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
                                <span>{take.label}{isCurrentLineTake(line, effective, take) ? '' : ' · Outdated'}</span>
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
                  <Button size="sm" variant="ghost" onClick={() => void handlePlaySingleTake(take.id, take.audioUrl)}>
                    {playingLineId === take.id ? 'Playing' : 'Audition'}
                  </Button>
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
