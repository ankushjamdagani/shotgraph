import { findSceneScript, useScreenplayNavigation } from './ScreenplayNavigation';
import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Film,
  Loader2,
  Repeat,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import { apiJson, projectRevision } from '../../../services/api';
import { SOUND_IMPORT_MAX_BYTES, type SoundItem } from '../../../../../server/src/domain/audio';
import { playMixedClip, startAudition } from '../../../services/audioAudition';
import { toast } from '../../../services/toastService';
import type { AudioSpec, FilmProject, SoundRole, SoundTakeRecord, VersionNode } from '../../../types';
import { Badge } from '../../ui/badge';
import { Button, IconButton } from '../../ui/button';
import { cn } from '../../ui/cn';
import { useHudDraft } from '../graph/HudDraftContext';

export interface SoundFloatingHudProps {
  node: VersionNode;
  project: FilmProject;
  onUpdateProject: (updated: FilmProject) => void;
  onClose: () => void;
}

const ROLE_OPTIONS: Array<{ value: SoundRole; label: string }> = [
  { value: 'ambience', label: 'Ambience' },
  { value: 'sfx', label: 'SFX / Foley' },
  { value: 'music', label: 'Music' },
];

function buildInitialSpec(node: VersionNode): AudioSpec {
  if (node.audioSpec) return node.audioSpec;
  const legacyUrl = node.artifacts?.audioUrl;
  const durationSec = Number(node.artifacts?.metadata?.durationSec ?? 0);
  const waveform = Array.isArray(node.artifacts?.metadata?.waveform)
    ? (node.artifacts.metadata.waveform as number[])
    : [];
  const takes: SoundTakeRecord[] = legacyUrl
    ? [
        {
          id: 'legacy_1',
          label: 'Take 1',
          origin: 'imported',
          audioUrl: legacyUrl,
          durationSec,
          sampleRate: 24000,
          channels: 1,
          waveform,
          contentHash: 'legacy',
          createdAt: node.metadata?.createdAt ?? new Date().toISOString(),
        },
      ]
    : [];
  return {
    role: 'sfx',
    takes,
    selectedTakeId: takes[0]?.id,
    loop: false,
    gainDb: 0,
    fadeInSec: 0,
    fadeOutSec: 0,
  };
}

export function SoundFloatingHud(props: SoundFloatingHudProps) {
  const { node, project, onUpdateProject } = props;
  const navigation = useScreenplayNavigation();
  const [selected, setSelected] = useState(navigation?.restore?.soundItemId);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const item = node.soundItems?.find((entry) => entry.id === selected) ?? node.soundItems?.[0];
  const scene = project.nodes[node.audioSpec?.sceneNodeId ?? ''];
  const script = findSceneScript(project, scene);
  const scriptScene = script?.artifacts.scenes?.find((entry) => entry.id === scene?.artifacts.scriptSceneId);
  const cues = scriptScene?.elements.flatMap((entry) =>
    entry.kind === 'cue' && (entry.cueType === 'sound' || entry.cueType === 'music') ? [entry] : []) ?? [];

  const add = async (cueId?: string) => {
    setAdding(true);
    try {
      const result = await apiJson<{ project: FilmProject; itemId: string }>(
        `/api/projects/${project.id}/sound-nodes/${node.id}/items`,
        {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(cueId ? { cueId } : { title: title.trim() }),
        },
      );
      onUpdateProject(result.project);
      setSelected(result.itemId);
      if (!cueId) setTitle('');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not add a sound item.');
    } finally {
      setAdding(false);
    }
  };

  const cueSource = (entry?: SoundItem) => {
    const cue = entry?.cue;
    const scriptNode = cue ? project.nodes[cue.scriptNodeId] : undefined;
    const screenplayScene = scriptNode?.stage === 'script'
      ? scriptNode.artifacts.scenes?.find((entry) => entry.id === cue?.scriptSceneId)
      : undefined;
    const beat = screenplayScene?.elements.find((entry) => entry.id === cue?.elementId);
    return {
      sceneId: screenplayScene?.id,
      scriptNodeId: scriptNode?.id,
      beat: beat?.kind === 'cue' && (beat.cueType === 'sound' || beat.cueType === 'music') ? beat : undefined,
    };
  };
  const source = cueSource(item);

  const itemsPanel = node.soundItems ? (disabled: boolean) => (
    <section className="space-y-2">
      <div className="flex flex-wrap gap-1">
        {node.soundItems?.map((entry) => {
          const currentCue = cueSource(entry).beat;
          const cueStatus = !entry.cue ? '' : !currentCue ? ' · Cue removed'
            : currentCue.description !== entry.cue.description || currentCue.cueType !== entry.cue.type ? ' · Cue edited' : '';
          return <Button key={entry.id} size="sm" variant={entry.id === item?.id ? 'primary' : 'secondary'}
            disabled={adding || disabled} onClick={() => setSelected(entry.id)}>{entry.title}{cueStatus}</Button>;
        })}
      </div>
      {navigation && source.sceneId && source.scriptNodeId && (
        <Button size="sm" variant="ghost" disabled={adding}
          onClick={() => navigation.openScript({
            scriptNodeId: source.scriptNodeId!, sceneId: source.sceneId!, beatId: source.beat?.id,
          }, { soundItemId: item?.id })}>
          {source.beat ? 'View cue in Script' : 'View source scene in Script'}
        </Button>
      )}
      {cues.length > 0 && <div className="space-y-1">
        <p className="text-xs font-medium">Screenplay cues</p>
        {cues.map((cue) => {
          const linked = node.soundItems?.find((entry) => entry.cue?.scriptNodeId === script?.id &&
            entry.cue?.scriptSceneId === scriptScene?.id && entry.cue?.elementId === cue.id);
          return <div key={cue.id} className="flex items-center justify-between gap-2 text-xs">
            <span className="min-w-0 flex-1">{cue.description}</span>
            {navigation && script && scriptScene && (
              <Button size="sm" variant="ghost" disabled={adding}
                onClick={() => navigation.openScript({
                  scriptNodeId: script.id, sceneId: scriptScene.id, beatId: cue.id,
                }, { soundItemId: item?.id })}>
                View cue in Script
              </Button>
            )}
            <Button size="sm" variant="ghost" disabled={adding || disabled}
              onClick={() => linked ? setSelected(linked.id) : void add(cue.id)}>{linked ? 'Open' : 'Add'}</Button>
          </div>;
        })}
      </div>}
      <div className="flex items-center gap-2">
        <input aria-label="Sound item name" placeholder="Sound item name" maxLength={200} value={title}
          onChange={(event) => setTitle(event.target.value)} className="min-w-0 flex-1 rounded border border-subtle bg-surface px-2 py-1 text-xs" />
        <Button size="sm" variant="secondary" disabled={adding || disabled || !title.trim()}
          onClick={() => void add()}>Add sound</Button>
      </div>
      {disabled && <p className="text-[11px] text-text-muted">Apply or cancel edits to switch sound items.</p>}
    </section>
  ) : undefined;

  return <SoundItemEditor key={item?.id ?? node.id} {...props} item={item} itemsPanel={itemsPanel} />;
}

function SoundItemEditor({
  node, project, onUpdateProject, onClose, item, itemsPanel,
}: SoundFloatingHudProps & { item?: SoundItem; itemsPanel?: (disabled: boolean) => React.ReactNode }) {
  const endpoint = `/api/projects/${project.id}/sound-nodes/${node.id}`;
  const itemQuery = item ? `?itemId=${encodeURIComponent(item.id)}` : '';
  const [playing, setPlaying] = useState(false);
  const audition = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => audition.current?.abort(), []);
  const spec = item?.spec ?? buildInitialSpec(node);
  const [role, setRole] = useState<SoundRole>(spec.role);
  const [prompt, setPrompt] = useState<string>(spec.prompt ?? '');
  const [durationSec, setDurationSec] = useState<number>(5);
  const [loop, setLoop] = useState<boolean>(spec.loop);
  const [gainDb, setGainDb] = useState<number>(spec.gainDb);
  const [fadeInSec, setFadeInSec] = useState<number>(spec.fadeInSec ?? 0);
  const [fadeOutSec, setFadeOutSec] = useState<number>(spec.fadeOutSec ?? 0);
  const [trimStartSec, setTrimStartSec] = useState<string>(
    spec.trimStartSec !== undefined ? String(spec.trimStartSec) : '',
  );
  const [trimEndSec, setTrimEndSec] = useState<string>(
    spec.trimEndSec !== undefined ? String(spec.trimEndSec) : '',
  );
  const [busy, setBusy] = useState<'import' | 'generate' | 'save' | null>(null);
  const [isSaved, setIsSaved] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const { role: savedRole, prompt: savedPrompt, loop: savedLoop, gainDb: savedGain,
    fadeInSec: savedFadeIn, fadeOutSec: savedFadeOut, trimStartSec: savedStart, trimEndSec: savedEnd } = spec;
  useEffect(() => {
    setRole(savedRole);
    setPrompt(savedPrompt ?? '');
    setLoop(savedLoop);
    setGainDb(savedGain);
    setFadeInSec(savedFadeIn ?? 0);
    setFadeOutSec(savedFadeOut ?? 0);
    setTrimStartSec(savedStart === undefined ? '' : String(savedStart));
    setTrimEndSec(savedEnd === undefined ? '' : String(savedEnd));
  }, [node.id, savedRole, savedPrompt, savedLoop, savedGain, savedFadeIn, savedFadeOut, savedStart, savedEnd]);

  const activeTake =
    spec.takes.find((t) => t.id === spec.selectedTakeId) ?? spec.takes[spec.takes.length - 1];
  const audioRel = activeTake?.audioUrl ?? (item ? undefined : node.artifacts?.audioUrl);
  const audioSrc = audioRel ? `/api/projects/${project.id}/media/${audioRel}` : undefined;
  const activeWaveform = activeTake?.waveform?.length
    ? activeTake.waveform
    : Array.isArray(node.artifacts?.metadata?.waveform)
      ? (node.artifacts.metadata.waveform as number[])
      : [];
  const activeDurationSec =
    activeTake?.durationSec ?? Number(node.artifacts?.metadata?.durationSec ?? 0);

  const patchSpec = async (partial: Partial<Omit<AudioSpec, 'trimStartSec' | 'trimEndSec'>> & { trimStartSec?: number | null; trimEndSec?: number | null }, quiet = false): Promise<boolean> => {
    setBusy('save');
    try {
      const res = await apiJson<{ project: FilmProject }>(
        `${endpoint}${itemQuery}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            revision: projectRevision(project.id) || project.revision || 0,
            audioSpec: partial,
          }),
        },
      );
      onUpdateProject(res.project);
      if (!quiet) {
        setIsSaved(true);
        setTimeout(() => setIsSaved(false), 2000);
      }
      return true;
    } catch (err: any) {
      toast.error(err?.message ?? 'Failed to update sound settings');
      return false;
    } finally {
      setBusy(null);
    }
  };

  const savedTrimStart = spec.trimStartSec !== undefined ? String(spec.trimStartSec) : '';
  const savedTrimEnd = spec.trimEndSec !== undefined ? String(spec.trimEndSec) : '';
  const isDirty =
    role !== spec.role || loop !== spec.loop ||
    prompt !== (spec.prompt ?? '') ||
    gainDb !== spec.gainDb ||
    fadeInSec !== (spec.fadeInSec ?? 0) ||
    fadeOutSec !== (spec.fadeOutSec ?? 0) ||
    trimStartSec !== savedTrimStart ||
    trimEndSec !== savedTrimEnd;

  const handleSaveMix = () =>
    patchSpec({
      role, loop, prompt,
      gainDb,
      fadeInSec,
      fadeOutSec,
      trimStartSec: trimStartSec === '' ? null : Number(trimStartSec),
      trimEndSec: trimEndSec === '' ? null : Number(trimEndSec),
    });

  const handleCancelMix = () => {
    setRole(spec.role);
    setLoop(spec.loop);
    setPrompt(spec.prompt ?? '');
    setGainDb(spec.gainDb);
    setFadeInSec(spec.fadeInSec ?? 0);
    setFadeOutSec(spec.fadeOutSec ?? 0);
    setTrimStartSec(savedTrimStart);
    setTrimEndSec(savedTrimEnd);
  };

  useHudDraft(isDirty, handleSaveMix);

  const auditionSound = (url: string) => {
    const run = startAudition();
    audition.current = run;
    setPlaying(true);
    void playMixedClip(url, run.signal, {
      loop, gainDb, fadeInSec, fadeOutSec,
      trimStartSec: trimStartSec === '' ? undefined : Number(trimStartSec),
      trimEndSec: trimEndSec === '' ? undefined : Number(trimEndSec),
    }).catch((error) => {
      if (!run.signal.aborted) toast.error(error.message);
    }).finally(() => {
      if (audition.current === run) setPlaying(false);
    });
  };

  const handleImportFile = async (file: File) => {
    if (file.size > SOUND_IMPORT_MAX_BYTES) {
      toast.error('Audio file exceeds the 32 MB import limit.');
      return;
    }
    setBusy('import');
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ''));
        reader.onerror = () => reject(new Error('Failed to read audio file'));
        reader.readAsDataURL(file);
      });
      const res = await apiJson<{ project: FilmProject }>(
        `${endpoint}/import${itemQuery}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            revision: projectRevision(project.id) || project.revision || 0,
            base64: dataUrl,
            mimeType: file.type || 'audio/wav',
            label: file.name.replace(/\.[^.]+$/, '').slice(0, 60) || 'Imported',
          }),
        },
      );
      onUpdateProject(res.project);
      toast.success(`Imported ${file.name}`);
    } catch (err: any) {
      toast.error(err?.message ?? 'Failed to import audio');
    } finally {
      setBusy(null);
    }
  };

  const handleGenerateFoley = async () => {
    const cleanPrompt = prompt.trim();
    if (!cleanPrompt) {
      toast.warning('Describe the sound or Foley cue first.');
      return;
    }
    if (role !== 'sfx' || (isDirty && !(await handleSaveMix()))) return;
    setBusy('generate');
    try {
      const res = await apiJson<{ project: FilmProject }>(
        `${endpoint}/generate${itemQuery}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            revision: projectRevision(project.id) || project.revision || 0,
            prompt: cleanPrompt,
            role,
            durationSec,
          }),
        },
      );
      onUpdateProject(res.project);
      toast.success('Generated sound take');
    } catch (err: any) {
      toast.error(err?.message ?? 'Failed to generate sound');
    } finally {
      setBusy(null);
    }
  };

  const handleDeleteTake = async (takeId: string) => {
    try {
      const res = await apiJson<{ project: FilmProject }>(
        `${endpoint}/takes/${takeId}${itemQuery}`,
        { method: 'DELETE' },
      );
      onUpdateProject(res.project);
      toast.success('Deleted sound take');
    } catch (err: any) {
      toast.error(err?.message ?? 'Failed to delete take');
    }
  };

  const activeVideoCut = !item && project.activeWorkingCutId
    ? project.nodes[project.activeWorkingCutId]
    : undefined;

  const handlePlaceInTimeline = async () => {
    if (!activeVideoCut) {
      toast.warning('Create a Video timeline before placing audio.');
      return;
    }
    const res = await apiJson<{ project: FilmProject }>(
      `/api/projects/${project.id}/timelines/${activeVideoCut.id}/place-source`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          revision: projectRevision(project.id) || project.revision || 0,
          sourceId: node.id,
          kind: 'layer',
        }),
      },
    );
    onUpdateProject(res.project);
    toast.success(`Placed ${node.title} in ${activeVideoCut.title}`);
  };

  return (
    <div
      data-testid="sound-floating-hud"
      className="w-[420px] max-w-[calc(100vw-2rem)] max-h-[82vh] flex flex-col overflow-hidden rounded-2xl border border-subtle bg-surface text-text-primary shadow-dialog z-40"
    >
      <div className="shrink-0 flex items-center justify-between gap-2 border-b border-subtle bg-surface/95 px-4 pt-3.5 pb-2.5 backdrop-blur-xl">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-md border border-subtle bg-card text-text-primary">
            <Volume2 className="size-3.5" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{node.title}</p>
            <p className="font-mono text-[11px] text-text-muted">
              {ROLE_OPTIONS.find((r) => r.value === role)?.label ?? 'Sound'}
              {activeDurationSec > 0 ? ` · ${activeDurationSec.toFixed(2)}s` : ''}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {loop && <Badge>Loop</Badge>}
          <IconButton label="Close audio HUD" size="icon-sm" variant="quiet" onClick={onClose}>
            <X className="size-3.5" />
          </IconButton>
        </div>
      </div>

      {/* Scrollable Body */}
      <div data-inspector-scroll className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3.5">
      {itemsPanel?.(isDirty || busy !== null)}
      {(!itemsPanel || item) && <>
      {/* Role Selector */}
      <div className="grid grid-cols-3 gap-1 rounded-xl border border-subtle bg-card p-1">
        {ROLE_OPTIONS.map((opt) => (
          <button
            key={opt.value}
            type="button"
            onClick={() => setRole(opt.value)}
            className={cn(
              'rounded-lg px-2 py-1.5 text-xs font-medium transition',
              role === opt.value
                ? 'bg-surface text-text-primary shadow-sm border border-subtle'
                : 'text-text-muted hover:text-text-primary',
            )}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {/* Prompt / Foley Generator + Import */}
      <div className="space-y-2 rounded-xl border border-subtle bg-card p-3">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium text-text-muted uppercase tracking-wider">
            Create or Import Audio
          </span>
          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleImportFile(f);
              e.target.value = '';
            }}
          />
          <Button
            size="sm"
            variant="ghost"
            disabled={busy !== null || isDirty}
            onClick={() => fileInputRef.current?.click()}
          >
            {busy === 'import' ? <Loader2 className="size-3 animate-spin" /> : <Upload className="size-3" />}
            <span>Import audio (32 MB max)</span>
          </Button>
        </div>

        <textarea
          rows={2}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Describe sound cue (e.g., Rain on tin roof, distant thunder, heavy wooden door creak)..."
          className="w-full rounded-lg border border-subtle bg-surface px-2.5 py-2 text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-1 focus:ring-primary"
        />

        {role === 'sfx' && <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            {[2, 5, 10, 15].map((sec) => (
              <button
                key={sec}
                type="button"
                onClick={() => setDurationSec(sec)}
                className={cn(
                  'rounded-md px-2 py-1 text-[11px] font-mono border transition',
                  durationSec === sec
                    ? 'border-primary bg-primary/15 text-text-primary'
                    : 'border-subtle bg-surface text-text-muted hover:text-text-primary',
                )}
              >
                {sec}s
              </button>
            ))}
          </div>
          <Button
            size="sm"
            variant="primary"
            disabled={busy !== null || !prompt.trim()}
            onClick={() => void handleGenerateFoley()}
          >
            {busy === 'generate' ? (
              <Loader2 className="size-3 animate-spin" />
            ) : (
              <Sparkles className="size-3" />
            )}
            <span>Generate Foley</span>
          </Button>
        </div>}
      </div>

      {/* Waveform & Player */}
      {activeWaveform.length > 0 && (
        <div
          aria-hidden="true"
          className="flex h-10 items-end gap-[2px] rounded-xl border border-subtle bg-card px-2.5 py-2"
        >
          {activeWaveform.slice(0, 64).map((peak, index) => (
            <span
              key={index}
              className="flex-1 rounded-sm bg-text-muted/60"
              style={{ height: `${Math.max(12, Math.min(100, Math.round(peak * 100)))}%` }}
            />
          ))}
        </div>
      )}

      {audioSrc ? (
        <Button size="sm" variant="secondary" onClick={() =>
          playing ? audition.current?.abort() : auditionSound(audioSrc)
        }>{playing ? 'Stop audition' : 'Audition sound'}</Button>
      ) : (
        <p className="rounded-xl border border-subtle bg-card p-3 text-xs text-text-muted">
          No audio take yet. {role === 'sfx' ? 'Import audio or generate Foley.' : 'Import audio to get started.'}
        </p>
      )}

      {/* Takes List */}
      {spec.takes.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[11px] font-medium text-text-muted uppercase tracking-wider">
            Takes ({spec.takes.length})
          </p>
          <div className="space-y-1 max-h-36 overflow-y-auto">
            {spec.takes.map((take) => {
              const isSelected = activeTake?.id === take.id;
              return (
                <div
                  key={take.id}
                  className={cn(
                    'flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs',
                    isSelected
                      ? 'border-primary/50 bg-primary/10'
                      : 'border-subtle bg-card',
                  )}
                >
                  <button
                    type="button"
                    disabled={isDirty || busy !== null}
                    onClick={() => void patchSpec({ selectedTakeId: take.id }, true)}
                    className="flex items-center gap-2 min-w-0 flex-1 text-left"
                  >
                    <span
                      className={cn(
                        'inline-flex size-4 shrink-0 items-center justify-center rounded-full border',
                        isSelected
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-subtle',
                      )}
                    >
                      {isSelected && <Check className="size-2.5" />}
                    </span>
                    <span className="truncate font-medium">{take.label}</span>
                    <Badge>{take.origin}</Badge>
                    <span className="font-mono text-[10px] text-text-muted ml-auto">
                      {take.durationSec.toFixed(1)}s
                    </span>
                  </button>
                  <Button size="sm" variant="ghost" onClick={() => auditionSound(
                    `/api/projects/${project.id}/media/${take.audioUrl}`,
                  )}>Audition</Button>
                  <IconButton
                    size="icon-sm"
                    disabled={isDirty || busy !== null}
                    variant="quiet"
                    label="Delete take"
                    onClick={() => void handleDeleteTake(take.id)}
                  >
                    <Trash2 className="size-3 text-text-muted hover:text-destructive" />
                  </IconButton>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Mix & Trim Controls */}
      <div className="space-y-2.5 rounded-xl border border-subtle bg-card p-3">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium text-text-muted uppercase tracking-wider">
            Mix & Trim
          </span>
          <button
            type="button"
            onClick={() => setLoop(!loop)}
            className={cn(
              'inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition',
              loop
                ? 'border-primary bg-primary/15 text-text-primary'
                : 'border-subtle bg-surface text-text-muted',
            )}
          >
            <Repeat className="size-3" />
            <span>Loop</span>
          </button>
        </div>

        <label className="block space-y-1">
          <div className="flex justify-between text-[11px] text-text-muted">
            <span>Gain</span>
            <span className="font-mono">{gainDb > 0 ? `+${gainDb}` : gainDb} dB</span>
          </div>
          <input
            type="range"
            min={-40}
            max={6}
            step={1}
            value={gainDb}
            onChange={(e) => setGainDb(Number(e.target.value))}
            onMouseUp={() => void patchSpec({ gainDb }, true)}
            onTouchEnd={() => void patchSpec({ gainDb }, true)}
            onKeyUp={() => void patchSpec({ gainDb }, true)}
            className="w-full accent-primary"
          />
        </label>

        <div className="grid grid-cols-4 gap-2 text-[11px]">
          <label className="space-y-1">
            <span className="text-text-muted">Fade in</span>
            <input
              type="number"
              min={0}
              max={30}
              step={0.1}
              value={fadeInSec}
              onChange={(e) => setFadeInSec(Number(e.target.value) || 0)}
              className="w-full rounded-md border border-subtle bg-surface px-2 py-1 font-mono text-xs"
            />
          </label>
          <label className="space-y-1">
            <span className="text-text-muted">Fade out</span>
            <input
              type="number"
              min={0}
              max={30}
              step={0.1}
              value={fadeOutSec}
              onChange={(e) => setFadeOutSec(Number(e.target.value) || 0)}
              className="w-full rounded-md border border-subtle bg-surface px-2 py-1 font-mono text-xs"
            />
          </label>
          <label className="space-y-1">
            <span className="text-text-muted">Trim in</span>
            <input
              type="number"
              min={0}
              step={0.1}
              placeholder="0.0"
              value={trimStartSec}
              onChange={(e) => setTrimStartSec(e.target.value)}
              className="w-full rounded-md border border-subtle bg-surface px-2 py-1 font-mono text-xs"
            />
          </label>
          <label className="space-y-1">
            <span className="text-text-muted">Trim out</span>
            <input
              type="number"
              min={0}
              step={0.1}
              placeholder="end"
              value={trimEndSec}
              onChange={(e) => setTrimEndSec(e.target.value)}
              className="w-full rounded-md border border-subtle bg-surface px-2 py-1 font-mono text-xs"
            />
          </label>
        </div>

        {activeVideoCut && (
          <div className="flex items-center justify-end pt-1">
            <Button
              size="sm"
              variant="secondary"
              disabled={!audioSrc}
              onClick={() => void handlePlaceInTimeline()}
            >
              <Film className="size-3" />
              <span>Add to timeline</span>
            </Button>
          </div>
        )}
      </div>
      </>}
      </div>

      {/* Sticky Footer */}
      {(!itemsPanel || item) && <div className="shrink-0 flex items-center justify-between gap-2 border-t border-subtle bg-surface px-4 py-2.5">
        <span className="text-[11px] font-mono text-text-muted">
          {isDirty ? 'Unsaved changes' : isSaved ? '✓ Applied' : 'Up to date'}
        </span>
        {isDirty && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={busy !== null}
              onClick={handleCancelMix}
              className="h-7 px-2.5 rounded-lg bg-card hover:bg-surface border border-subtle text-[11px] font-mono text-text-muted hover:text-text-primary transition disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handleSaveMix()}
              className="h-7 px-2.5 rounded-lg bg-text-primary hover:opacity-90 text-surface text-[11px] font-mono font-medium inline-flex items-center gap-1 transition disabled:opacity-50"
            >
              {busy === 'save' ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" />}
              <span>{busy === 'save' ? 'Applying…' : 'Apply'}</span>
            </button>
          </div>
        )}
      </div>}
    </div>
  );
};
