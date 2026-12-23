import { startAudition } from '../../services/audioAudition';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLines,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Loader2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Star,
  Trash2,
} from 'lucide-react';
import { apiJson, projectRevision } from '../../services/api';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { toast } from '../../services/toastService';
import type { AssetSettings, CastResult } from '../cast/castApi';
import type {
  AssetVoiceVariant,
  FilmProject,
  ProjectAsset,
  VoiceSettings,
} from '../../types';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';

interface CharacterVoiceSectionProps {
  projectId: string;
  projectRev?: number;
  asset: ProjectAsset;
  onUpdateProject: (project: FilmProject) => void;
  onSave: (patch: AssetSettings) => Promise<CastResult>;
  /** Asked before this goes away: false when a change here could not be saved. */
  guard: { current: (() => Promise<boolean>) | null };
}

interface VoiceActorEntry {
  id: string;
  name?: string;
  label?: string;
  description?: string;
  genderHint?: string;
  languages?: string[];
}

type VoiceProviderOption = {
  id: string;
  label: string;
  defaultModelId: string;
  models: { id: string; label: string }[];
  availability: { status: string };
  capabilities: { direction: boolean };
};

const DEFAULT_SETTINGS: VoiceSettings = {
  providerId: 'gemini',
  modelId: 'gemini-2.5-flash-preview-tts',
  voiceId: 'Kore',
  language: 'en-US',
  deliveryPreset: 'neutral',
  directionText: '',
};

const DELIVERY_PRESETS: Array<{
  value: VoiceSettings['deliveryPreset'];
  label: string;
  hint: string;
}> = [
  { value: 'neutral', label: 'Neutral', hint: 'Steady, natural narrative pace' },
  { value: 'warm', label: 'Warm', hint: 'Welcoming, conversational tone' },
  { value: 'serious', label: 'Serious', hint: 'Grounded, measured authority' },
  { value: 'energetic', label: 'Energetic', hint: 'Crisp, upbeat momentum' },
  { value: 'calm', label: 'Calm', hint: 'Soft, unhurried with gentle pauses' },
  { value: 'dramatic', label: 'Dramatic', hint: 'Cinematic tension & weight' },
];

const buildSampleSig = (s: VoiceSettings, text: string) =>
  JSON.stringify({
    providerId: s.providerId,
    modelId: s.modelId,
    language: s.language,
    voiceId: s.voiceId,
    deliveryPreset: s.deliveryPreset,
    directionText: s.directionText.trim(),
    sampleText: text.trim(),
  });

const resolveInitialVariants = (asset: ProjectAsset): AssetVoiceVariant[] => {
  if (asset.voiceVariants && asset.voiceVariants.length > 0) {
    return asset.voiceVariants;
  }
  const now = new Date().toISOString();
  return [
    {
      id: 'voice-default',
      label: 'Default Voice',
      settings: asset.voiceProfile?.settings ?? DEFAULT_SETTINGS,
      sampleText: asset.voiceProfile?.sampleText ?? `Hello, I am ${asset.name}.`,
      sampleAudioUrl: asset.voiceProfile?.sampleAudioUrl,
      createdAt: asset.createdAt || now,
      updatedAt: asset.voiceProfile?.updatedAt ?? now,
    },
  ];
};

export const CharacterVoiceSection: React.FC<CharacterVoiceSectionProps> = ({
  projectId,
  projectRev,
  asset,
  onUpdateProject,
  onSave,
  guard,
}) => {
  const [voices, setVoices] = useState<VoiceActorEntry[]>([]);
  const [openMenu, setOpenMenu] = useState<'actor' | 'emotion' | null>(null);
  const [variants, setVariants] = useState<AssetVoiceVariant[]>(() => resolveInitialVariants(asset));
  const [defaultVariantId, setDefaultVariantId] = useState<string>(
    () => asset.defaultVoiceVariantId ?? resolveInitialVariants(asset)[0].id,
  );
  const [selectedVariantId, setSelectedVariantId] = useState<string>(
    () => asset.defaultVoiceVariantId ?? resolveInitialVariants(asset)[0].id,
  );

  const selectedVariant = useMemo(
    () => variants.find((v) => v.id === selectedVariantId) ?? variants[0],
    [variants, selectedVariantId],
  );

  const [variantLabel, setVariantLabel] = useState<string>(selectedVariant?.label ?? 'Default Voice');
  const [settings, setSettings] = useState<VoiceSettings>(
    selectedVariant?.settings ?? DEFAULT_SETTINGS,
  );
  const [sampleText, setSampleText] = useState<string>(
    selectedVariant?.sampleText ?? `Hello, I am ${asset.name}.`,
  );
  const [busy, setBusy] = useState<'save' | 'audition' | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [shouldAutoPlay, setShouldAutoPlay] = useState(false);
  const auditionRef = useRef<AbortController | undefined>(undefined);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const seekerRef = useRef<HTMLDivElement | null>(null);
  const seekingRef = useRef(false);

  const [generatedSig, setGeneratedSig] = useState<string | null>(() =>
    selectedVariant?.sampleAudioUrl
      ? buildSampleSig(
          selectedVariant.settings,
          selectedVariant.sampleText ?? `Hello, I am ${asset.name}.`,
        )
      : null,
  );

  useEffect(() => {
    const nextList = resolveInitialVariants(asset);
    setVariants(nextList);
    const nextDef = asset.defaultVoiceVariantId ?? nextList[0].id;
    setDefaultVariantId(nextDef);
    setSelectedVariantId((prev) => (nextList.some((v) => v.id === prev) ? prev : nextDef));
  }, [asset.id, asset.voiceVariants, asset.voiceProfile, asset.defaultVoiceVariantId]);

  useEffect(() => {
    if (!selectedVariant) return;
    setVariantLabel(selectedVariant.label);
    setSettings(selectedVariant.settings);
    const text = selectedVariant.sampleText ?? `Hello, I am ${asset.name}.`;
    setSampleText(text);
    setGeneratedSig(
      selectedVariant.sampleAudioUrl ? buildSampleSig(selectedVariant.settings, text) : null,
    );
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
  }, [selectedVariant?.id, selectedVariant?.sampleAudioUrl, asset.name]);

  const [providers, setProviders] = useState<VoiceProviderOption[]>([]);
  const [voiceListError, setVoiceListError] = useState('');
  const provider = providers.find(option => option.id === settings.providerId);
  const supportsDirection = provider?.capabilities.direction ?? settings.providerId !== 'elevenlabs';

  useEffect(() => {
    const controller = new AbortController();
    void apiJson<{ providers: VoiceProviderOption[] }>('/api/voice/providers', { signal: controller.signal, errorToast: false })
      .then(result => { if (!controller.signal.aborted) setProviders(result.providers); }).catch(() => {});
    return () => controller.abort();
  }, []);

  useEffect(() => {
    let active = true;
    setVoices([]);
    setVoiceListError('');
    apiJson<{ voices: VoiceActorEntry[] }>(
      `/api/voice/providers/${encodeURIComponent(settings.providerId)}/voices?modelId=${encodeURIComponent(settings.modelId)}`,
    )
      .then((res) => {
        if (!active) return;
        setVoices(res.voices ?? []);
        const first = res.voices?.[0];
        if (first) setSettings(current => current.providerId === settings.providerId && current.modelId === settings.modelId && !current.voiceId
          ? { ...current, voiceId: first.id, language: first.languages?.[0] ?? current.language } : current);
      })
      .catch(error => { if (active) setVoiceListError(error.message); });
    return () => {
      active = false;
    };
  }, [settings.providerId, settings.modelId]);

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
    };
  }, []);

  const sampleUrl = selectedVariant?.sampleAudioUrl
    ? `/api/projects/${projectId}/media/${selectedVariant.sampleAudioUrl}`
    : undefined;
  const currentSig = buildSampleSig(settings, sampleText);
  const canPlaySample = Boolean(sampleUrl && generatedSig === currentSig);
  const progress = canPlaySample && duration > 0 ? Math.min(1, Math.max(0, currentTime / duration)) : 0;

  useEffect(() => {
    if (shouldAutoPlay && sampleUrl && audioRef.current) {
      audioRef.current.currentTime = 0;
      audioRef.current.play().catch(() => {});
      setShouldAutoPlay(false);
    }
  }, [shouldAutoPlay, sampleUrl]);

  const selectedVoiceMeta = useMemo(
    () => voices.find((v) => v.id === settings.voiceId),
    [voices, settings.voiceId],
  );
  const selectedPresetMeta = useMemo(
    () =>
      DELIVERY_PRESETS.find((p) => p.value === settings.deliveryPreset) ?? DELIVERY_PRESETS[0],
    [settings.deliveryPreset],
  );

  const isDirty = useMemo(() => {
    if (!selectedVariant) return false;
    const savedText = selectedVariant.sampleText ?? `Hello, I am ${asset.name}.`;
    return (
      variantLabel !== selectedVariant.label ||
      sampleText !== savedText ||
      settings.providerId !== selectedVariant.settings.providerId ||
      settings.modelId !== selectedVariant.settings.modelId ||
      settings.language !== selectedVariant.settings.language ||
      settings.voiceId !== selectedVariant.settings.voiceId ||
      settings.deliveryPreset !== selectedVariant.settings.deliveryPreset ||
      settings.directionText !== selectedVariant.settings.directionText
    );
  }, [selectedVariant, variantLabel, sampleText, settings, asset.name]);

  const handleReset = () => {
    if (!selectedVariant) return;
    setVariantLabel(selectedVariant.label);
    setSettings(selectedVariant.settings);
    setSampleText(selectedVariant.sampleText ?? `Hello, I am ${asset.name}.`);
  };

  const persistVariants = async (
    nextVariants: AssetVoiceVariant[],
    nextDefaultId: string,
    toastMsg?: string,
  ) => {
    setBusy('save');
    try {
      const def = nextVariants.find((v) => v.id === nextDefaultId) ?? nextVariants[0];
      const result = await onSave({
            voiceVariants: nextVariants,
            defaultVoiceVariantId: def.id,
            voiceProfile: {
              settings: def.settings,
              sampleText: def.sampleText,
              sampleAudioUrl: def.sampleAudioUrl,
              updatedAt: def.updatedAt,
            },
      });
      if (!result.ok) throw new Error(result.message);
      if (toastMsg) toast.success(toastMsg);
      return true;
    } catch (err: any) {
      toast.error(err?.message ?? 'Failed to save character voice');
      return false;
    } finally {
      setBusy(null);
    }
  };

  const leave = useRef(async () => true);
  // Without a voice there is nothing to save yet.
  leave.current = async () => !isDirty || !settings.voiceId || handleSave();
  useEffect(() => {
    guard.current = () => leave.current();
    return () => { guard.current = null; };
  }, [guard]);

  const handleSave = async (): Promise<boolean> => {
    if (!settings.voiceId) return false;
    const now = new Date().toISOString();
    const nextVariants = variants.map((v) =>
      v.id === selectedVariant.id
        ? {
            ...v,
            label: variantLabel.trim() || v.label,
            settings,
            sampleText,
            updatedAt: now,
          }
        : v,
    );
    setVariants(nextVariants);
    const saved = await persistVariants(nextVariants, defaultVariantId, `Saved voice cast for ${asset.name}`);
    // Still counts as a change, so leaving asks again.
    if (!saved) setVariants(variants);
    return saved;
  };

  const handleAddVoiceVariant = async (sourceId?: string) => {
    const source = sourceId ? variants.find((v) => v.id === sourceId) : undefined;
    const now = new Date().toISOString();
    const newVariant: AssetVoiceVariant = {
      id: `voice_${Date.now().toString(36)}`,
      label: source ? `${source.label} Copy` : `Voice ${variants.length + 1}`,
      settings: source ? { ...source.settings } : { ...settings },
      sampleText: source?.sampleText ?? sampleText,
      sampleAudioUrl: source?.sampleAudioUrl,
      createdAt: now,
      updatedAt: now,
    };
    const nextVariants = [...variants, newVariant];
    setVariants(nextVariants);
    setSelectedVariantId(newVariant.id);
    await persistVariants(nextVariants, defaultVariantId);
  };

  const handleDeleteVoiceVariant = async (id: string) => {
    if (variants.length <= 1) return;
    const nextVariants = variants.filter((v) => v.id !== id);
    const nextDefault = id === defaultVariantId ? nextVariants[0].id : defaultVariantId;
    setVariants(nextVariants);
    setDefaultVariantId(nextDefault);
    if (selectedVariantId === id) {
      setSelectedVariantId(nextVariants[0].id);
    }
    await persistVariants(nextVariants, nextDefault);
  };

  const handleSetDefaultVoice = async (id: string) => {
    setDefaultVariantId(id);
    await persistVariants(variants, id, 'Default voice updated');
  };

  const handleGenerateSample = async () => {
    if (!settings.voiceId) { toast.warning('Select a voice before auditioning.'); return; }
    if (!sampleText.trim()) {
      toast.warning('Enter an audition test line first.');
      return;
    }
    setBusy('audition');
    try {
      const res = await apiJson<{ project: FilmProject }>(
        `/api/projects/${projectId}/assets/${asset.id}/voice-sample`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            revision: projectRevision(projectId) || projectRev || 0,
            voiceVariantId: selectedVariant.id,
            label: variantLabel.trim() || selectedVariant.label,
            sampleText,
            settings,
          }),
        },
      );
      setGeneratedSig(buildSampleSig(settings, sampleText));
      setShouldAutoPlay(true);
      onUpdateProject(res.project);
    } catch (err: any) {
      toast.error(err?.message ?? 'Voice audition failed');
    } finally {
      setBusy(null);
    }
  };

  const handleThumbnailAction = () => {
    if (!canPlaySample) {
      void handleGenerateSample();
      return;
    }
    const audio = audioRef.current;
    if (!audio) return;
    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
    } else {
      if (duration > 0 && audio.currentTime >= duration) {
        audio.currentTime = 0;
      }
      audio.play().catch(() => {});
    }
  };

  const seekAtClientX = (clientX: number) => {
    const audio = audioRef.current;
    const bar = seekerRef.current;
    if (!audio || !bar || !canPlaySample || duration <= 0) return;
    const rect = bar.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    audio.currentTime = ratio * duration;
    setCurrentTime(audio.currentTime);
  };

  const voiceTitle = selectedVoiceMeta?.label ?? selectedVoiceMeta?.name ?? (settings.voiceId || 'Select a voice');

  return (
    <div className="grid grid-cols-1 md:grid-cols-12 gap-4 h-full min-h-0">
      {/* Left Panel: Voice Stage + Voice Variants Strip */}
      <div className="md:col-span-6 flex flex-col gap-2.5 min-h-0 h-full">
        <div className="relative flex-1 min-h-[140px] flex flex-col items-center justify-center rounded-xl border border-subtle bg-card p-5 text-center gap-3 overflow-hidden">
          {/* Left-to-right playback progress fill */}
          {canPlaySample && progress > 0 && (
            <div
              className="absolute inset-y-0 left-0 bg-text-primary/10 pointer-events-none transition-[width] duration-75"
              style={{ width: `${progress * 100}%` }}
            />
          )}

          <button
            type="button"
            disabled={busy !== null}
            onClick={handleThumbnailAction}
            className="relative z-10 group flex flex-col items-center justify-center w-28 h-28 rounded-2xl border border-subtle bg-surface hover:border-text-primary transition shadow-sm disabled:opacity-50 gap-2"
          >
            {busy === 'audition' ? (
              <>
                <Loader2 className="w-7 h-7 animate-spin text-text-primary" />
                <span className="text-xs font-medium text-text-muted">Generating</span>
              </>
            ) : canPlaySample ? (
              isPlaying ? (
                <>
                  <Pause className="w-7 h-7 text-text-primary" />
                  <span className="text-xs font-semibold text-text-primary">Pause</span>
                </>
              ) : (
                <>
                  <Play className="w-7 h-7 text-text-primary translate-x-0.5" />
                  <span className="text-xs font-semibold text-text-primary">Play</span>
                </>
              )
            ) : (
              <>
                <Sparkles className="w-7 h-7 text-text-primary" />
                <span className="text-xs font-semibold text-text-primary">Generate</span>
              </>
            )}
          </button>

          <div className="relative z-10 space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-text-primary">
              <AudioLines className="w-3.5 h-3.5 text-text-muted" />
              <span>{voiceTitle}</span>
              <span className="text-text-muted">({selectedPresetMeta.label})</span>
            </div>
            {selectedVoiceMeta?.description && (
              <p className="text-xs text-text-muted">{selectedVoiceMeta.description}</p>
            )}
          </div>

          {variants.length > 1 && selectedVariant && (
            <>
              <button
                type="button"
                aria-label="Previous voice variant"
                title="Previous voice variant"
                onClick={() => {
                  const idx = variants.findIndex((v) => v.id === selectedVariant.id);
                  const prevIdx = (idx - 1 + variants.length) % variants.length;
                  setSelectedVariantId(variants[prevIdx].id);
                }}
                className="relative z-10 absolute left-2 top-1/2 -translate-y-1/2 p-1.5 rounded-full border border-subtle bg-surface/90 text-text-primary hover:border-text-primary transition-colors"
                style={{ position: 'absolute' }}
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="Next voice variant"
                title="Next voice variant"
                onClick={() => {
                  const idx = variants.findIndex((v) => v.id === selectedVariant.id);
                  const nextIdx = (idx + 1) % variants.length;
                  setSelectedVariantId(variants[nextIdx].id);
                }}
                className="relative z-10 absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-full border border-subtle bg-surface/90 text-text-primary hover:border-text-primary transition-colors"
                style={{ position: 'absolute' }}
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </>
          )}

          {/* Bottom-border playback seeker */}
          {canPlaySample && (
            <div
              ref={seekerRef}
              role="slider"
              aria-label="Audio playback seeker"
              aria-valuemin={0}
              aria-valuemax={Math.round(duration || 0)}
              aria-valuenow={Math.round(currentTime)}
              tabIndex={0}
              onPointerDown={(e) => {
                seekingRef.current = true;
                e.currentTarget.setPointerCapture(e.pointerId);
                seekAtClientX(e.clientX);
              }}
              onPointerMove={(e) => {
                if (seekingRef.current) seekAtClientX(e.clientX);
              }}
              onPointerUp={() => {
                seekingRef.current = false;
              }}
              onPointerCancel={() => {
                seekingRef.current = false;
              }}
              className="absolute inset-x-0 bottom-0 h-1.5 bg-subtle/50 hover:h-2 transition-all cursor-pointer z-20"
            >
              <div
                className="h-full bg-text-primary transition-[width] duration-75"
                style={{ width: `${progress * 100}%` }}
              />
            </div>
          )}

          {sampleUrl && (
            <audio
              ref={audioRef}
              src={sampleUrl}
              onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
              onDurationChange={(e) => setDuration(e.currentTarget.duration || 0)}
              onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
              onPlay={(event) => {
                const audio = event.currentTarget;
                auditionRef.current = undefined;
                const run = startAudition();
                auditionRef.current = run;
                run.signal.addEventListener('abort', () => {
                  if (auditionRef.current === run) audio.pause();
                }, { once: true });
                setIsPlaying(true);
              }}
              onPause={() => setIsPlaying(false)}
              onEnded={() => {
                setIsPlaying(false);
                setCurrentTime(duration);
              }}
              className="hidden"
            />
          )}
        </div>

        {/* Voice Variants Strip */}
        <div className="space-y-1.5 shrink-0">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-text-muted">Voice Variants</span>
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handleAddVoiceVariant()}
              className="shrink-0 w-24 rounded-lg border border-dashed border-subtle hover:border-text-primary bg-card/40 hover:bg-card p-1.5 flex flex-col items-center justify-center gap-1 text-xs font-medium text-text-muted hover:text-text-primary transition"
            >
              <Plus className="w-4 h-4" />
              <span>New Voice</span>
            </button>

            {variants.map((v) => {
              const isSelected = v.id === selectedVariant?.id;
              const isDefault = v.id === defaultVariantId;
              return (
                <div
                  key={v.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedVariantId(v.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedVariantId(v.id);
                    }
                  }}
                  className={`group relative shrink-0 w-28 rounded-lg border p-1.5 cursor-pointer transition ${
                    isSelected
                      ? 'border-text-primary bg-card shadow-sm'
                      : 'border-subtle bg-card/40 hover:border-text-muted'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <span className="inline-flex items-center gap-1 text-xs text-text-muted truncate">
                      <AudioLines className="w-3 h-3 shrink-0" />
                      <span className="truncate">{v.settings.voiceId}</span>
                    </span>
                    <div className="flex gap-0.5 opacity-0 group-hover:opacity-100 transition shrink-0">
                      {!isDefault && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleSetDefaultVoice(v.id);
                          }}
                          title="Mark Default"
                          className="p-0.5 rounded bg-zinc-950/85 border border-white/25 text-amber-300 hover:bg-zinc-900"
                        >
                          <Star className="w-2.5 h-2.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleAddVoiceVariant(v.id);
                        }}
                        title="Duplicate Voice"
                        className="p-0.5 rounded bg-zinc-950/85 border border-white/25 text-white hover:bg-zinc-900"
                      >
                        <Copy className="w-2.5 h-2.5" />
                      </button>
                      {variants.length > 1 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleDeleteVoiceVariant(v.id);
                          }}
                          title="Delete Voice"
                          className="p-0.5 rounded bg-zinc-950/85 border border-white/25 text-rose-400 hover:bg-zinc-900"
                        >
                          <Trash2 className="w-2.5 h-2.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-1 text-xs">
                    <span className="truncate font-medium text-text-primary">{v.label}</span>
                    {isDefault && <Star className="w-2.5 h-2.5 text-amber-400 fill-amber-400 shrink-0" />}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Right Panel: Voice Casting Controls */}
      <div className="md:col-span-6 flex flex-col justify-between gap-3 min-h-0 overflow-y-auto">
        <div className="space-y-3">
          <div className="space-y-1">
            <label className="block text-xs font-medium text-text-muted">
              Voice Variant Name
            </label>
            <input
              value={variantLabel}
              onChange={(e) => setVariantLabel(e.target.value)}
              placeholder="e.g., Default Voice, Whispered, Angry..."
              className="w-full rounded-lg border border-subtle bg-card px-2.5 py-1.5 text-xs text-text-primary focus:outline-none focus:border-text-primary"
            />
          </div>

          {providers.length > 0 && <div className="grid gap-2.5 sm:grid-cols-2">
            <div className="space-y-1">
              <p className="text-xs text-text-muted">Voice provider</p>
              <Select value={settings.providerId} disabled={busy !== null} onValueChange={id => {
                const next = providers.find(option => option.id === id);
                if (next) setSettings(current => ({ ...current, providerId: id, modelId: next.defaultModelId, voiceId: '',
                  deliveryPreset: 'neutral', directionText: '' }));
              }}>
                <SelectTrigger aria-label="Voice provider" className="w-full min-w-0"><SelectValue /></SelectTrigger>
                <SelectContent className="z-[120]">
                  {providers.map(option => <SelectItem key={option.id} value={option.id} disabled={option.availability.status !== 'ready'}>
                    {option.label}{option.availability.status === 'ready' ? '' : ' · needs setup'}
                  </SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            {provider && <div className="space-y-1">
              <p className="text-xs text-text-muted">Voice model</p>
              <Select value={settings.modelId} disabled={busy !== null} onValueChange={modelId => setSettings(current => ({ ...current, modelId }))}>
                <SelectTrigger aria-label="Voice model" className="w-full min-w-0"><SelectValue /></SelectTrigger>
                <SelectContent className="z-[120]">
                  {provider.models.map(model => <SelectItem key={model.id} value={model.id}>{model.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>}
          </div>}
          {voiceListError && <p role="alert" className="text-xs text-danger">{voiceListError}</p>}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label className="block text-xs font-medium text-text-muted">Voice Actor</label>
              <DropdownMenu
                open={openMenu === 'actor'}
                onOpenChange={(o) => setOpenMenu(o ? 'actor' : null)}
              >
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="flex w-full items-center justify-between gap-2 rounded-lg border border-subtle bg-card px-2.5 py-1.5 text-left text-xs text-text-primary hover:border-text-muted transition"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium">{voiceTitle}</div>
                      {selectedVoiceMeta && (selectedVoiceMeta.description || selectedVoiceMeta.genderHint) && (
                        <div className="truncate text-xs text-text-muted">
                          {[selectedVoiceMeta.description, selectedVoiceMeta.genderHint]
                            .filter(Boolean)
                            .join(', ')}
                        </div>
                      )}
                    </div>
                    <ChevronDown className="w-3.5 h-3.5 shrink-0 text-text-muted" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="z-[120] w-72 max-h-64 overflow-y-auto">
                  <DropdownMenuRadioGroup
                    value={settings.voiceId}
                    onValueChange={(val) => {
                      setSettings((s) => ({ ...s, voiceId: val, language: voices.find(voice => voice.id === val)?.languages?.[0] ?? s.language }));
                      setOpenMenu(null);
                    }}
                  >
                    {(voices.length > 0 ? voices : [{ id: settings.voiceId, name: settings.voiceId }]).map(
                      (v) => {
                        const label = v.label ?? v.name ?? v.id;
                        return (
                          <DropdownMenuRadioItem
                            key={v.id}
                            value={v.id}
                            className="items-start py-1.5 text-xs"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span className="font-medium">{label}</span>
                                {v.genderHint && (
                                  <span className="rounded border border-subtle bg-card px-1.5 py-0.5 text-xs text-text-muted">
                                    {v.genderHint}
                                  </span>
                                )}
                              </div>
                              {v.description && (
                                <p className="text-xs text-text-muted">{v.description}</p>
                              )}
                            </div>
                          </DropdownMenuRadioItem>
                        );
                      },
                    )}
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>

            {supportsDirection && <div className="space-y-1">
              <label className="block text-xs font-medium text-text-muted">Emotion / Delivery</label>
              <DropdownMenu
                open={openMenu === 'emotion'}
                onOpenChange={(o) => setOpenMenu(o ? 'emotion' : null)}
              >
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="flex w-full items-center justify-between gap-2 rounded-lg border border-subtle bg-card px-2.5 py-1.5 text-left text-xs text-text-primary hover:border-text-muted transition"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium">{selectedPresetMeta.label}</div>
                      <div className="truncate text-xs text-text-muted">
                        {selectedPresetMeta.hint}
                      </div>
                    </div>
                    <ChevronDown className="w-3.5 h-3.5 shrink-0 text-text-muted" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="z-[120] w-60">
                  <DropdownMenuRadioGroup
                    value={settings.deliveryPreset}
                    onValueChange={(val) => {
                      setSettings((s) => ({
                        ...s,
                        deliveryPreset: val as VoiceSettings['deliveryPreset'],
                      }));
                      setOpenMenu(null);
                    }}
                  >
                    {DELIVERY_PRESETS.map((p) => (
                      <DropdownMenuRadioItem
                        key={p.value}
                        value={p.value}
                        className="items-start py-1.5 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="font-medium">{p.label}</div>
                          <p className="text-xs text-text-muted">{p.hint}</p>
                        </div>
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>}
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-medium text-text-primary">
              Audition Test Line
            </label>
            <textarea
              rows={2}
              value={sampleText}
              onChange={(e) => setSampleText(e.target.value)}
              placeholder="Type a signature line for this character to audition..."
              className="block w-full resize-none rounded-lg border border-subtle bg-card px-3 py-2 text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:border-text-primary"
            />
          </div>

          {supportsDirection && <div className="space-y-1">
            <label className="block text-xs font-medium text-text-muted">
              Vocal Direction
            </label>
            <input
              value={settings.directionText}
              onChange={(e) => setSettings((s) => ({ ...s, directionText: e.target.value }))}
              placeholder="Custom prompt (e.g., dry, measured, slight rasp)..."
              className="w-full rounded-lg border border-subtle bg-card px-2.5 py-1.5 text-xs text-text-primary focus:outline-none focus:border-text-primary"
            />
          </div>}
        </div>

        <div className="flex justify-end gap-2">
          <button
            type="button"
            disabled={!isDirty || busy !== null}
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 rounded-lg border border-subtle bg-card hover:border-text-primary px-3 py-1.5 text-xs font-medium text-text-primary disabled:opacity-40 transition"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
          <button
            type="button"
            disabled={!isDirty || !settings.voiceId || busy !== null}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-subtle bg-card hover:border-text-primary px-3 py-1.5 text-xs font-medium text-text-primary disabled:opacity-40 transition"
          >
            {busy === 'save' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            Save Cast
          </button>
        </div>
      </div>
    </div>
  );
};
