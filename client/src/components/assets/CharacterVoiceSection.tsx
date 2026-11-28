import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AudioLines, ChevronDown, Loader2, Play, Save } from 'lucide-react';
import { apiJson, projectRevision } from '../../services/api';
import { toast } from '../../services/toastService';
import type { FilmProject, ProjectAsset, VoiceSettings } from '../../types';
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
}

interface VoiceActorEntry {
  id: string;
  name?: string;
  label?: string;
  description?: string;
  genderHint?: string;
}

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

export const CharacterVoiceSection: React.FC<CharacterVoiceSectionProps> = ({
  projectId,
  projectRev,
  asset,
  onUpdateProject,
}) => {
  const [voices, setVoices] = useState<VoiceActorEntry[]>([]);
  const [settings, setSettings] = useState<VoiceSettings>(
    asset.voiceProfile?.settings ?? DEFAULT_SETTINGS,
  );
  const [sampleText, setSampleText] = useState<string>(
    asset.voiceProfile?.sampleText ?? `Hello, I am ${asset.name}.`,
  );
  const [busy, setBusy] = useState<'save' | 'audition' | null>(null);
  const [shouldAutoPlay, setShouldAutoPlay] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    setSettings(asset.voiceProfile?.settings ?? DEFAULT_SETTINGS);
    setSampleText(asset.voiceProfile?.sampleText ?? `Hello, I am ${asset.name}.`);
  }, [asset.id, asset.name, asset.voiceProfile]);

  useEffect(() => {
    let active = true;
    apiJson<{ voices: VoiceActorEntry[] }>(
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

  const sampleUrl = asset.voiceProfile?.sampleAudioUrl
    ? `/api/projects/${projectId}/media/${asset.voiceProfile.sampleAudioUrl}`
    : undefined;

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

  const handleSave = async () => {
    setBusy('save');
    try {
      const res = await apiJson<{ project: FilmProject }>(
        `/api/projects/${projectId}/assets/${asset.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            revision: projectRevision(projectId) || projectRev || 0,
            voiceProfile: {
              settings,
              sampleText,
              sampleAudioUrl: asset.voiceProfile?.sampleAudioUrl,
              updatedAt: new Date().toISOString(),
            },
          }),
        },
      );
      onUpdateProject(res.project);
      toast.success(`Saved voice cast for ${asset.name}`);
    } catch (err: any) {
      toast.error(err?.message ?? 'Failed to save character voice');
    } finally {
      setBusy(null);
    }
  };

  const handleAudition = async () => {
    setBusy('audition');
    try {
      const res = await apiJson<{ project: FilmProject }>(
        `/api/projects/${projectId}/assets/${asset.id}/voice-sample`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            revision: projectRevision(projectId) || projectRev || 0,
            sampleText,
            settings,
          }),
        },
      );
      setShouldAutoPlay(true);
      onUpdateProject(res.project);
    } catch (err: any) {
      toast.error(err?.message ?? 'Voice audition failed');
    } finally {
      setBusy(null);
    }
  };

  const voiceTitle = selectedVoiceMeta?.label ?? selectedVoiceMeta?.name ?? settings.voiceId;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
          <AudioLines className="w-3.5 h-3.5 text-purple-400" />
          Voice Casting
        </span>
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => void handleSave()}
          className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/5 hover:bg-white/10 px-2.5 py-1 text-[11px] font-medium text-zinc-200 disabled:opacity-50"
        >
          {busy === 'save' ? <Loader2 className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3" />}
          Save Cast
        </button>
      </div>

      {/* Custom Voice Actor & Emotion Dropdowns */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 rounded-xl border border-white/10 bg-black/30 p-3">
        <div className="space-y-1">
          <label className="block text-[10px] font-medium text-zinc-400">Voice Actor</label>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="flex w-full items-center justify-between gap-2 rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5 text-left text-xs text-zinc-100 hover:border-white/25 transition"
              >
                <div className="min-w-0">
                  <div className="truncate font-medium">{voiceTitle}</div>
                  {selectedVoiceMeta && (selectedVoiceMeta.description || selectedVoiceMeta.genderHint) && (
                    <div className="truncate text-[10px] text-zinc-400">
                      {[selectedVoiceMeta.description, selectedVoiceMeta.genderHint]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  )}
                </div>
                <ChevronDown className="w-3.5 h-3.5 shrink-0 text-zinc-400" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              className="z-[120] w-72 max-h-64 overflow-y-auto bg-zinc-950 border-white/15 text-zinc-100"
            >
              <DropdownMenuRadioGroup
                value={settings.voiceId}
                onValueChange={(val) => setSettings((s) => ({ ...s, voiceId: val }))}
              >
                {(voices.length > 0 ? voices : [{ id: settings.voiceId, name: settings.voiceId }]).map(
                  (v) => {
                    const label = v.label ?? v.name ?? v.id;
                    return (
                      <DropdownMenuRadioItem
                        key={v.id}
                        value={v.id}
                        className="items-start py-1.5 text-xs focus:bg-white/10"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="font-medium text-zinc-100">{label}</span>
                            {v.genderHint && (
                              <span className="rounded bg-white/10 px-1.5 py-0.5 text-[9px] text-zinc-300">
                                {v.genderHint}
                              </span>
                            )}
                          </div>
                          {v.description && (
                            <p className="text-[10px] text-zinc-400">{v.description}</p>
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

        <div className="space-y-1">
          <label className="block text-[10px] font-medium text-zinc-400">Emotion / Delivery</label>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="flex w-full items-center justify-between gap-2 rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5 text-left text-xs text-zinc-100 hover:border-white/25 transition"
              >
                <div className="min-w-0">
                  <div className="truncate font-medium">{selectedPresetMeta.label}</div>
                  <div className="truncate text-[10px] text-zinc-400">
                    {selectedPresetMeta.hint}
                  </div>
                </div>
                <ChevronDown className="w-3.5 h-3.5 shrink-0 text-zinc-400" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              className="z-[120] w-60 bg-zinc-950 border-white/15 text-zinc-100"
            >
              <DropdownMenuRadioGroup
                value={settings.deliveryPreset}
                onValueChange={(val) =>
                  setSettings((s) => ({
                    ...s,
                    deliveryPreset: val as VoiceSettings['deliveryPreset'],
                  }))
                }
              >
                {DELIVERY_PRESETS.map((p) => (
                  <DropdownMenuRadioItem
                    key={p.value}
                    value={p.value}
                    className="items-start py-1.5 text-xs focus:bg-white/10"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-zinc-100">{p.label}</div>
                      <p className="text-[10px] text-zinc-400">{p.hint}</p>
                    </div>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Prominent Test Line + Direction + Audition */}
      <div className="space-y-2.5 rounded-xl border border-white/10 bg-black/30 p-3">
        <div className="space-y-1">
          <label className="block text-[11px] font-medium text-zinc-300">
            Audition Test Line
          </label>
          <textarea
            rows={2}
            value={sampleText}
            onChange={(e) => setSampleText(e.target.value)}
            placeholder="Type a signature line for this character to audition..."
            className="w-full rounded-lg bg-black/50 border border-white/15 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-purple-500"
          />
        </div>

        <div className="space-y-1">
          <label className="block text-[10px] font-medium text-zinc-400">
            Vocal Direction
          </label>
          <div className="flex items-center gap-2">
            <input
              value={settings.directionText}
              onChange={(e) => setSettings((s) => ({ ...s, directionText: e.target.value }))}
              placeholder="Custom prompt (e.g., dry, measured, slight rasp)..."
              className="flex-1 rounded-lg bg-black/40 border border-white/10 px-2.5 py-1.5 text-xs focus:outline-none focus:border-purple-500"
            />
            <button
              type="button"
              disabled={busy !== null || !sampleText.trim()}
              onClick={() => void handleAudition()}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50 transition"
            >
              {busy === 'audition' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              <span>{busy === 'audition' ? 'Generating…' : 'Audition'}</span>
            </button>
          </div>
        </div>

        {sampleUrl && (
          <audio ref={audioRef} controls src={sampleUrl} className="w-full h-8 pt-1" />
        )}
      </div>
    </div>
  );
};
