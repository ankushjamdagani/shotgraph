import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  AudioLines,
  Check,
  Film,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import {
  DELIVERY_PRESET_DETAILS,
  type VoiceCatalogEntry,
  type VoiceController,
  type VoiceDeliveryPreset,
  type VoiceJob,
  type VoiceProviderDescriptor,
  type VoiceSettings,
  type VoiceSource,
  extractPreviewExcerpt,
  isTakeMatchingCurrentInputs,
  listControllerTakes,
  resolveScriptSpokenDialogue,
  resolveSelectedVoiceTake,
  resolveVoiceControllerTranscript,
} from '../../../../../server/src/domain/voiceContracts';
import { apiJson, projectRevision } from '../../../services/api';
import { useProjectEditor } from '../../../services/projectEditing';
import { toast } from '../../../services/toastService';
import type { FilmProject, VersionNode } from '../../../types';
import { Badge } from '../../ui/badge';
import { Button, IconButton } from '../../ui/button';
import { cn } from '../../ui/cn';
import { Input, Label, Textarea } from '../../ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select';
import { useHudDraft } from '../graph/HudDraftContext';

export interface VoiceFloatingHudProps {
  node: VersionNode;
  project: FilmProject;
  onUpdateProject: (updated: FilmProject) => void;
  onClose: () => void;
  initialProviders?: VoiceProviderDescriptor[];
  initialVoices?: VoiceCatalogEntry[];
  initialJob?: VoiceJob;
  initialPreviewAudioUrl?: string;
}

const DEFAULT_SETTINGS: VoiceSettings = {
  providerId: 'gemini',
  modelId: 'gemini-2.5-flash-preview-tts',
  voiceId: 'Kore',
  language: 'en-US',
  deliveryPreset: 'neutral',
  directionText: '',
};

const AVAILABILITY_LABEL: Record<string, { label: string; tone: string }> = {
  ready: { label: 'Ready', tone: 'text-emerald-600 dark:text-emerald-400' },
  missing_credentials: { label: 'Needs server key', tone: 'text-amber-600 dark:text-amber-400' },
  unsupported_platform: { label: 'Unsupported platform', tone: 'text-danger' },
  unavailable: { label: 'Unavailable', tone: 'text-danger' },
};

export const VoiceFloatingHud: React.FC<VoiceFloatingHudProps> = ({
  node,
  project,
  onUpdateProject,
  onClose,
  initialProviders,
  initialVoices,
  initialJob,
  initialPreviewAudioUrl,
}) => {
  const editor = useProjectEditor();
  const initialController: VoiceController = node.voiceController ?? {
    schemaVersion: 1,
    source: { mode: 'manual', text: '' },
    settings: DEFAULT_SETTINGS,
  };

  const [title, setTitle] = useState(node.title);
  const [source, setSource] = useState<VoiceSource>(initialController.source);
  const [settings, setSettings] = useState<VoiceSettings>(initialController.settings);
  const [providers, setProviders] = useState<VoiceProviderDescriptor[]>(initialProviders ?? []);
  const [voices, setVoices] = useState<VoiceCatalogEntry[]>(initialVoices ?? []);
  const [loadingCatalog, setLoadingCatalog] = useState(!initialProviders);
  const [saving, setSaving] = useState(false);

  const [activeJob, setActiveJob] = useState<VoiceJob | undefined>(initialJob);
  const [previewAudioUrl, setPreviewAudioUrl] = useState<string | undefined>(initialPreviewAudioUrl);
  const [jobError, setJobError] = useState<string>('');
  const [busyAction, setBusyAction] = useState<'select' | 'place' | null>(null);
  const [playingKey, setPlayingKey] = useState<string | null>(null);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);
  const mountedRef = useRef(true);
  const providerSwitchedRef = useRef(false);
  const previousCommittedRef = useRef({
    nodeId: node.id,
    title: node.title,
    source: initialController.source,
    settings: initialController.settings,
  });

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const audio = audioPlayerRef.current;
      if (audio) {
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
        audioPlayerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const prev = previousCommittedRef.current;
    const nextController: VoiceController = node.voiceController ?? {
      schemaVersion: 1,
      source: { mode: 'manual', text: '' },
      settings: DEFAULT_SETTINGS,
    };

    if (prev.nodeId !== node.id) {
      setTitle(node.title);
      setSource(nextController.source);
      setSettings(nextController.settings);
      setActiveJob(initialJob);
      setJobError('');
      setPreviewAudioUrl(initialPreviewAudioUrl);
    } else {
      setTitle((current) => (current === prev.title ? node.title : current));
      setSource((current) =>
        JSON.stringify(current) === JSON.stringify(prev.source)
          ? nextController.source
          : current,
      );
      setSettings((current) =>
        JSON.stringify(current) === JSON.stringify(prev.settings)
          ? nextController.settings
          : current,
      );
    }

    previousCommittedRef.current = {
      nodeId: node.id,
      title: node.title,
      source: nextController.source,
      settings: nextController.settings,
    };
  }, [node.id, node.title, node.voiceController, initialJob, initialPreviewAudioUrl]);

  useEffect(() => {
    if (initialProviders) return;
    let active = true;
    setLoadingCatalog(true);
    void apiJson<{ providers: VoiceProviderDescriptor[] }>('/api/voice/providers', {
      errorToast: false,
    })
      .then((res) => {
        if (!active) return;
        setProviders(res.providers ?? []);
      })
      .catch((err) => {
        if (active) setJobError(err instanceof Error ? err.message : 'Could not load voice providers.');
      })
      .finally(() => {
        if (active) setLoadingCatalog(false);
      });
    return () => {
      active = false;
    };
  }, [initialProviders]);

  useEffect(() => {
    if (initialVoices) return;
    let active = true;
    void apiJson<{ voices: VoiceCatalogEntry[] }>(
      `/api/voice/providers/${encodeURIComponent(settings.providerId)}/voices?modelId=${encodeURIComponent(settings.modelId)}`,
      { errorToast: false },
    )
      .then((res) => {
        if (!active) return;
        const fetched = res.voices ?? [];
        setVoices(fetched);
        if (
          providerSwitchedRef.current &&
          fetched.length > 0 &&
          !fetched.some((v) => v.id === settings.voiceId)
        ) {
          providerSwitchedRef.current = false;
          setSettings((s) => ({ ...s, voiceId: fetched[0].id }));
        } else {
          providerSwitchedRef.current = false;
        }
      })
      .catch(() => {
        if (active) setVoices([]);
      });
    return () => {
      active = false;
    };
  }, [settings.providerId, settings.modelId, settings.voiceId, initialVoices]);

  const activeProvider = useMemo(
    () => providers.find((p) => p.id === settings.providerId),
    [providers, settings.providerId],
  );
  const supportsDirection = activeProvider?.capabilities.direction ?? true;
  const previewMaxChars = activeProvider?.capabilities.previewMaxChars ?? 280;
  const supportedLanguages = activeProvider?.capabilities.supportedLanguages ?? [settings.language];

  const scriptNodes = useMemo(
    () => Object.values(project.nodes).filter((n) => n.stage === 'script'),
    [project.nodes],
  );

  const liveController: VoiceController = useMemo(
    () => ({
      ...initialController,
      source,
      settings,
    }),
    [initialController, source, settings],
  );

  const dialogueResolution = useMemo(
    () => resolveVoiceControllerTranscript(liveController, project.nodes),
    [liveController, project.nodes],
  );

  const linkedScriptResolution = useMemo(() => {
    if (source.mode !== 'linked-script') return undefined;
    return resolveScriptSpokenDialogue(project.nodes[source.scriptNodeId]);
  }, [source, project.nodes]);

  const previewExcerpt = useMemo(
    () => extractPreviewExcerpt(dialogueResolution.transcript, previewMaxChars),
    [dialogueResolution.transcript, previewMaxChars],
  );

  const takes = useMemo(() => listControllerTakes(project.nodes, node.id), [project.nodes, node.id]);
  const selectedTake = useMemo(
    () => resolveSelectedVoiceTake(project.nodes, node.id),
    [project.nodes, node.id],
  );
  const activeVideoCut = project.activeWorkingCutId
    ? project.nodes[project.activeWorkingCutId]
    : undefined;

  const isDirty =
    title !== node.title ||
    JSON.stringify(source) !== JSON.stringify(initialController.source) ||
    JSON.stringify(settings) !== JSON.stringify(initialController.settings);

  const saveController = useCallback(async (): Promise<boolean> => {
    setSaving(true);
    try {
      const revision = projectRevision(project.id) || project.revision || 0;
      const res = await apiJson<{ node: VersionNode; project: FilmProject }>(
        `/api/projects/${project.id}/voice-nodes/${node.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            revision,
            title: title.trim() || node.title,
            source,
            settings,
          }),
        },
      );
      onUpdateProject(res.project);
      return true;
    } catch {
      return false;
    } finally {
      if (mountedRef.current) setSaving(false);
    }
  }, [project.id, project.revision, node.id, node.title, title, source, settings, onUpdateProject]);

  useHudDraft(isDirty, saveController, {
    signature: JSON.stringify({ title, source, settings }),
  });

  const stopAudioPlayback = useCallback(() => {
    const audio = audioPlayerRef.current;
    if (audio) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
    setPlayingKey(null);
  }, []);

  const togglePlayAudio = useCallback(
    (key: string, url: string) => {
      if (playingKey === key) {
        stopAudioPlayback();
        return;
      }
      stopAudioPlayback();
      const audio = new Audio(url);
      audioPlayerRef.current = audio;
      setPlayingKey(key);
      audio.addEventListener('ended', () => {
        if (mountedRef.current) setPlayingKey(null);
      });
      audio.addEventListener('error', () => {
        if (mountedRef.current) {
          setPlayingKey(null);
          toast.error('Audio file could not be played.');
        }
      });
      void audio.play().catch(() => {
        if (mountedRef.current) {
          setPlayingKey(null);
          toast.error('Audio playback could not start.');
        }
      });
    },
    [playingKey, stopAudioPlayback],
  );

  const pollJobUntilSettled = useCallback(
    async (jobId: string): Promise<VoiceJob | undefined> => {
      for (let attempt = 0; attempt < 180; attempt++) {
        if (!mountedRef.current) return undefined;
        const result = await apiJson<{ job: VoiceJob; project: FilmProject }>(
          `/api/projects/${project.id}/voice-nodes/${node.id}/generations/${jobId}`,
          { errorToast: false },
        );
        if (!mountedRef.current) return undefined;
        setActiveJob(result.job);
        if (result.job.status === 'complete') {
          if (result.job.mode === 'preview' && result.job.previewUrl) {
            const url = `/api/projects/${project.id}/media/${result.job.previewUrl}`;
            setPreviewAudioUrl(url);
            togglePlayAudio('preview', url);
          } else if (result.job.mode === 'full') {
            onUpdateProject(result.project);
            toast.success(
              result.job.cached
                ? `Reused cached performance (${result.job.durationSec?.toFixed(2) ?? ''}s)`
                : `Voice take ready (${result.job.durationSec?.toFixed(2) ?? ''}s)`,
            );
          }
          return result.job;
        }
        if (
          result.job.status === 'failed' ||
          result.job.status === 'conflict' ||
          result.job.status === 'interrupted'
        ) {
          const message = result.job.error?.message || 'Voice generation did not complete.';
          setJobError(message);
          toast.error(message);
          return result.job;
        }
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      setJobError('Timed out waiting for voice generation status.');
      return undefined;
    },
    [project.id, node.id, onUpdateProject, togglePlayAudio],
  );

  // Reattach to an active job or surface a failed/interrupted latest job after reload
  useEffect(() => {
    if (initialJob || initialProviders) return;
    let active = true;
    void apiJson<{ job: VoiceJob | null; project: FilmProject }>(
      `/api/projects/${project.id}/voice-nodes/${node.id}/generations/latest`,
      { errorToast: false },
    )
      .then((res) => {
        if (!active || !res.job) return;
        setActiveJob(res.job);
        if (res.job.status === 'queued' || res.job.status === 'running') {
          void pollJobUntilSettled(res.job.id);
        } else if (
          res.job.status === 'failed' ||
          res.job.status === 'conflict' ||
          res.job.status === 'interrupted'
        ) {
          setJobError(res.job.error?.message || 'Previous voice generation did not complete.');
        }
      })
      .catch(() => {
        // Ignore non-fatal initial latest-job check errors
      });
    return () => {
      active = false;
    };
  }, [project.id, node.id, initialJob, initialProviders, pollJobUntilSettled]);

  const ensureControllerSaved = useCallback(async (): Promise<boolean> => {
    if (!isDirty) return true;
    return editor
      ? editor.save(async () => {
          if (!(await saveController())) throw new Error('Save failed');
        })
      : saveController();
  }, [isDirty, editor, saveController]);

  const startGeneration = async (mode: 'preview' | 'full', fresh = false) => {
    setJobError('');
    if (dialogueResolution.brokenSource) {
      setJobError(dialogueResolution.reason || 'Relink a Script or switch to manual text first.');
      return;
    }
    if (!dialogueResolution.transcript) {
      setJobError('Enter spoken dialogue before generating voice.');
      return;
    }
    const saved = await ensureControllerSaved();
    if (!saved) return;

    try {
      const revision = projectRevision(project.id) || project.revision || 0;
      const requestId = `vreq_${crypto.randomUUID()}`;
      const started = await apiJson<{ job: VoiceJob }>(
        `/api/projects/${project.id}/voice-nodes/${node.id}/generations`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          errorToast: false,
          body: JSON.stringify({ revision, requestId, mode, fresh }),
        },
      );
      setActiveJob(started.job);
      await pollJobUntilSettled(started.job.id);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Voice generation failed.';
      setJobError(msg);
      toast.error(msg);
    }
  };

  const handleSelectTake = async (takeNodeId: string) => {
    if (busyAction || saving) return;
    setBusyAction('select');
    setJobError('');
    try {
      const saved = await ensureControllerSaved();
      if (!saved) return;
      const revision = projectRevision(project.id) || project.revision || 0;
      const res = await apiJson<{ project: FilmProject }>(
        `/api/projects/${project.id}/voice-nodes/${node.id}/select-take`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ revision, takeNodeId }),
        },
      );
      onUpdateProject(res.project);
      toast.success('Selected active voice take');
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Could not select voice take.';
      setJobError(msg);
      toast.error(msg);
    } finally {
      if (mountedRef.current) setBusyAction(null);
    }
  };

  const handleAddToTimeline = async (sourceId: string) => {
    if (busyAction || saving) return;
    if (!activeVideoCut) {
      toast.warning('Create or select a Video node before placing audio on a timeline.');
      return;
    }
    setBusyAction('place');
    setJobError('');
    try {
      const saved = await ensureControllerSaved();
      if (!saved) return;
      const revision = projectRevision(project.id) || project.revision || 0;
      const res = await apiJson<{ project: FilmProject }>(
        `/api/projects/${project.id}/timelines/${activeVideoCut.id}/place-source`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ revision, sourceId, kind: 'layer' }),
        },
      );
      onUpdateProject(res.project);
      toast.success(`Placed audio take in ${activeVideoCut.title}`);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Could not place audio on timeline.';
      setJobError(msg);
      toast.error(msg);
    } finally {
      if (mountedRef.current) setBusyAction(null);
    }
  };

  const isRunning = activeJob?.status === 'queued' || activeJob?.status === 'running';
  const availabilityMeta = activeProvider
    ? AVAILABILITY_LABEL[activeProvider.availability.status] ?? AVAILABILITY_LABEL.unavailable
    : undefined;
  const providerBlocked =
    activeProvider && activeProvider.availability.status !== 'ready';

  return (
    <div
      data-testid="voice-floating-hud"
      className="w-[460px] max-w-[calc(100vw-2rem)] rounded-2xl border border-subtle bg-surface p-4 text-text-primary shadow-dialog space-y-3 z-40"
    >
      {/* Header */}
      <div className="sticky top-0 z-20 -mx-4 -mt-4 flex items-center justify-between gap-2 rounded-t-2xl border-b border-subtle bg-surface/95 px-4 pt-3.5 pb-2.5 backdrop-blur-xl">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-md border border-subtle bg-card text-text-primary">
            <AudioLines className="size-3.5" />
          </span>
          <div className="min-w-0">
            <Input
              aria-label="Voice node title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              borderTone="subtle"
              className="h-7 px-2 text-sm font-medium"
            />
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {availabilityMeta && (
            <Badge className={cn('text-[11px]', availabilityMeta.tone)}>
              {availabilityMeta.label}
            </Badge>
          )}
          <IconButton label="Close Voice HUD" size="icon-sm" variant="quiet" onClick={onClose}>
            <X className="size-3.5" />
          </IconButton>
        </div>
      </div>

      {/* Spoken Source */}
      <section className="space-y-2 rounded-xl border border-subtle bg-card p-3">
        <div className="flex items-center justify-between gap-2">
          <Label className="text-xs font-medium text-text-muted">Spoken source</Label>
          <div className="flex items-center gap-1">
            <Button
              size="sm"
              variant={source.mode === 'linked-script' ? 'secondary' : 'quiet'}
              disabled={!scriptNodes.length}
              onClick={() => {
                const targetId =
                  source.mode === 'linked-script' ? source.scriptNodeId : scriptNodes[0]?.id;
                if (targetId) setSource({ mode: 'linked-script', scriptNodeId: targetId });
              }}
            >
              Linked Script
            </Button>
            <Button
              size="sm"
              variant={source.mode === 'manual' ? 'secondary' : 'quiet'}
              onClick={() =>
                setSource({
                  mode: 'manual',
                  text:
                    source.mode === 'manual'
                      ? source.text
                      : dialogueResolution.transcript,
                })
              }
            >
              Manual text
            </Button>
          </div>
        </div>

        {source.mode === 'linked-script' ? (
          <div className="space-y-2">
            {scriptNodes.length > 0 && (
              <Select
                value={source.scriptNodeId}
                onValueChange={(scriptNodeId) =>
                  setSource({ mode: 'linked-script', scriptNodeId })
                }
              >
                <SelectTrigger aria-label="Linked Script node" className="h-control-sm text-xs">
                  <SelectValue placeholder="Choose Script" />
                </SelectTrigger>
                <SelectContent>
                  {scriptNodes.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            {dialogueResolution.brokenSource ? (
              <div
                role="alert"
                className="flex flex-col gap-2 rounded-lg border border-danger/40 bg-surface p-2.5 text-xs"
              >
                <div className="flex items-start gap-2 text-danger">
                  <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
                  <span>{dialogueResolution.reason}</span>
                </div>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setSource({ mode: 'manual', text: '' })}
                  >
                    Switch to manual text
                  </Button>
                </div>
              </div>
            ) : (
              <div className="rounded-lg border border-subtle bg-surface p-2.5 text-xs leading-relaxed text-text-primary max-h-24 overflow-y-auto">
                {dialogueResolution.transcript || (
                  <span className="text-text-muted">
                    Linked Script has no spoken dialogue yet. Edit the Script dialogue field first.
                  </span>
                )}
              </div>
            )}
            {linkedScriptResolution?.suggestedDirection && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-subtle bg-surface px-2.5 py-1.5 text-xs">
                <span className="truncate text-text-muted">
                  Script mood cue: {linkedScriptResolution.suggestedDirection}
                </span>
                <Button
                  size="sm"
                  variant="quiet"
                  onClick={() =>
                    setSettings((s) => ({
                      ...s,
                      directionText: linkedScriptResolution.suggestedDirection ?? s.directionText,
                    }))
                  }
                >
                  Apply cue
                </Button>
              </div>
            )}
          </div>
        ) : (
          <Textarea
            aria-label="Manual spoken text"
            rows={3}
            value={source.text}
            onChange={(e) => setSource({ mode: 'manual', text: e.target.value })}
            placeholder="Enter exact spoken lines..."
            className="min-h-20 text-xs"
          />
        )}
      </section>

      {/* Provider, Voice & Performance Controls */}
      <section className="space-y-2.5 rounded-xl border border-subtle bg-card p-3">
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <Label className="text-xs text-text-muted">Provider</Label>
            <Select
              value={settings.providerId}
              disabled={loadingCatalog || !providers.length}
              onValueChange={(providerId) => {
                const next = providers.find((p) => p.id === providerId);
                providerSwitchedRef.current = true;
                setSettings((s) => {
                  const nextLangs = next?.capabilities.supportedLanguages ?? [s.language];
                  const nextLang = nextLangs.includes(s.language) ? s.language : nextLangs[0];
                  return {
                    ...s,
                    providerId,
                    modelId: next?.defaultModelId ?? s.modelId,
                    language: nextLang,
                    ...(next && !next.capabilities.direction
                      ? { deliveryPreset: 'neutral' as VoiceDeliveryPreset, directionText: '' }
                      : {}),
                  };
                });
              }}
            >
              <SelectTrigger aria-label="Voice provider" className="h-control-sm text-xs">
                <SelectValue placeholder="Provider" />
              </SelectTrigger>
              <SelectContent>
                {providers.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <Label className="text-xs text-text-muted">Model</Label>
            <Select
              value={settings.modelId}
              disabled={!activeProvider}
              onValueChange={(modelId) => setSettings((s) => ({ ...s, modelId }))}
            >
              <SelectTrigger aria-label="Voice model" className="h-control-sm text-xs">
                <SelectValue placeholder="Model" />
              </SelectTrigger>
              <SelectContent>
                {(activeProvider?.models ?? [{ id: settings.modelId, label: settings.modelId }]).map(
                  (m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.label}
                      {m.freeTierEligible ? ' (Free tier)' : ''}
                    </SelectItem>
                  ),
                )}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div className="space-y-1">
            <Label className="text-xs text-text-muted">Voice</Label>
            <Select
              value={settings.voiceId}
              onValueChange={(voiceId) => setSettings((s) => ({ ...s, voiceId }))}
            >
              <SelectTrigger aria-label="Voice speaker" className="h-control-sm text-xs">
                <SelectValue placeholder="Voice" />
              </SelectTrigger>
              <SelectContent>
                {(voices.length ? voices : [{ id: settings.voiceId, name: settings.voiceId }]).map(
                  (v) => (
                    <SelectItem key={v.id} value={v.id}>
                      {v.name}
                      {v.description ? ` — ${v.description}` : ''}
                    </SelectItem>
                  ),
                )}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <Label className="text-xs text-text-muted">Delivery</Label>
            <Select
              value={settings.deliveryPreset}
              disabled={!supportsDirection}
              onValueChange={(val) =>
                setSettings((s) => ({ ...s, deliveryPreset: val as VoiceDeliveryPreset }))
              }
            >
              <SelectTrigger aria-label="Delivery preset" className="h-control-sm text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(DELIVERY_PRESET_DETAILS).map(([key, info]) => (
                  <SelectItem key={key} value={key}>
                    {info.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <Label className="text-xs text-text-muted">Language</Label>
            <Select
              value={settings.language}
              onValueChange={(language) => setSettings((s) => ({ ...s, language }))}
            >
              <SelectTrigger aria-label="Voice language" className="h-control-sm text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {supportedLanguages.map((lang) => (
                  <SelectItem key={lang} value={lang}>
                    {lang}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="space-y-1">
          <Label htmlFor={`voice-direction-${node.id}`} className="text-xs text-text-muted">
            Vocal direction notes
          </Label>
          <Input
            id={`voice-direction-${node.id}`}
            disabled={!supportsDirection}
            value={settings.directionText}
            onChange={(e) => setSettings((s) => ({ ...s, directionText: e.target.value }))}
            placeholder={
              supportsDirection
                ? 'e.g. Slight pause before the final line, intimate mic feel'
                : 'Direction is not supported by this provider'
            }
            className="h-control-sm text-xs"
          />
        </div>

        {activeProvider?.setupNote && (
          <p className="text-[11px] leading-snug text-text-muted">
            {activeProvider.availability.status !== 'ready' && activeProvider.availability.reason
              ? `${activeProvider.availability.reason} `
              : ''}
            {activeProvider.setupNote}
          </p>
        )}
      </section>

      {/* Preview Excerpt & Generation Actions */}
      <section className="space-y-2 rounded-xl border border-subtle bg-card p-3">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-medium text-text-muted">Preview excerpt</span>
          <span className="font-mono text-[11px] text-text-muted">
            {previewExcerpt.length} / {previewMaxChars} chars
          </span>
        </div>
        <p className="rounded-lg border border-subtle bg-surface px-2.5 py-1.5 text-xs text-text-primary line-clamp-2">
          {previewExcerpt || 'Add spoken dialogue to preview the opening sentence.'}
        </p>

        {previewAudioUrl && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-subtle bg-surface px-2.5 py-1.5 text-xs">
            <span className="text-text-muted">Preview audio (not saved as a take)</span>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => togglePlayAudio('preview', previewAudioUrl)}
            >
              {playingKey === 'preview' ? (
                <>
                  <Pause className="size-3" /> Pause preview
                </>
              ) : (
                <>
                  <Play className="size-3" /> Play preview
                </>
              )}
            </Button>
          </div>
        )}

        {(jobError || providerBlocked) && (
          <div role="alert" className="rounded-lg border border-danger/40 bg-surface p-2 text-xs text-danger">
            {jobError || activeProvider?.availability.reason}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-1.5">
            <Button
              size="sm"
              variant="secondary"
              disabled={
                isRunning ||
                saving ||
                Boolean(providerBlocked) ||
                !previewExcerpt ||
                dialogueResolution.brokenSource
              }
              onClick={() => void startGeneration('preview', false)}
            >
              {isRunning && activeJob?.mode === 'preview' ? (
                <Loader2 className="size-3 animate-spin" />
              ) : (
                <Volume2 className="size-3" />
              )}
              <span>Preview</span>
            </Button>

            {takes.length === 0 ? (
              <Button
                size="sm"
                variant="primary"
                disabled={
                  isRunning ||
                  saving ||
                  Boolean(providerBlocked) ||
                  !dialogueResolution.transcript ||
                  dialogueResolution.brokenSource
                }
                onClick={() => void startGeneration('full', false)}
              >
                {isRunning && activeJob?.mode === 'full' ? (
                  <Loader2 className="size-3 animate-spin" />
                ) : (
                  <Sparkles className="size-3" />
                )}
                <span>Generate take</span>
              </Button>
            ) : (
              <Button
                size="sm"
                variant="primary"
                disabled={
                  isRunning ||
                  saving ||
                  Boolean(providerBlocked) ||
                  !dialogueResolution.transcript ||
                  dialogueResolution.brokenSource
                }
                onClick={() => void startGeneration('full', true)}
              >
                {isRunning && activeJob?.mode === 'full' ? (
                  <Loader2 className="size-3 animate-spin" />
                ) : (
                  <RefreshCw className="size-3" />
                )}
                <span>Generate another take</span>
              </Button>
            )}
          </div>

          <Button
            size="sm"
            variant="secondary"
            disabled={!selectedTake || !activeVideoCut || saving || Boolean(busyAction)}
            onClick={() => selectedTake && void handleAddToTimeline(selectedTake.id)}
          >
            <Film className="size-3" />
            <span>Add to timeline</span>
          </Button>
        </div>
      </section>

      {/* Takes List */}
      <section className="space-y-2">
        <div className="flex items-center justify-between text-xs text-text-muted">
          <span className="font-medium">Takes ({takes.length})</span>
          {saving && <span className="font-mono text-[11px]">Saving…</span>}
        </div>
        {takes.length === 0 ? (
          <p className="rounded-xl border border-subtle bg-card px-3 py-2.5 text-xs text-text-muted">
            No takes generated yet. Preview the opening line or generate a full take.
          </p>
        ) : (
          <ul className="max-h-48 space-y-1.5 overflow-y-auto pr-0.5">
            {takes.map((take) => {
              const vt = take.voiceTake!;
              const isSelected = selectedTake?.id === take.id;
              const stale = !isTakeMatchingCurrentInputs(vt, {
                transcript: dialogueResolution.transcript,
                settings,
                supportsDirection,
                brokenSource: dialogueResolution.brokenSource,
              });
              const audioUrl = take.artifacts.audioUrl
                ? `/api/projects/${project.id}/media/${take.artifacts.audioUrl}`
                : '';

              return (
                <li
                  key={take.id}
                  data-testid={`voice-take-${take.id}`}
                  className={cn(
                    'flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-xs',
                    isSelected
                      ? 'border-control bg-card'
                      : 'border-subtle bg-surface',
                  )}
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate font-medium text-text-primary">
                        {take.versionLabel || take.title}
                      </span>
                      {isSelected && <Badge>Selected</Badge>}
                      {stale && (
                        <Badge className="text-amber-600 dark:text-amber-400">
                          Out of date
                        </Badge>
                      )}
                    </div>
                    <p className="truncate font-mono text-[11px] text-text-muted">
                      {vt.voiceId} · {vt.effectiveSettings.deliveryPreset} ·{' '}
                      {vt.durationSec.toFixed(2)}s
                    </p>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {audioUrl && (
                      <IconButton
                        label={playingKey === take.id ? `Pause ${take.title}` : `Play ${take.title}`}
                        size="icon-sm"
                        variant="quiet"
                        onClick={() => togglePlayAudio(take.id, audioUrl)}
                      >
                        {playingKey === take.id ? (
                          <Pause className="size-3.5" />
                        ) : (
                          <Play className="size-3.5" />
                        )}
                      </IconButton>
                    )}
                    {!isSelected && (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={saving || Boolean(busyAction)}
                        onClick={() => void handleSelectTake(take.id)}
                      >
                        <Check className="size-3" />
                        <span>Select</span>
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
};
