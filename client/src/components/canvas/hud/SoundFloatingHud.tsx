import { MusicLibraryDialog } from './MusicLibraryDialog';
import { SoundItemList } from '../graph/SoundItemList';
import { findSceneScript, useScreenplayNavigation } from './ScreenplayNavigation';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  Play,
  Square,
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
import { getDefaultAudioSpec, resolveActiveSoundTake, SOUND_IMPORT_MAX_BYTES, type SoundItem } from '../../../../../server/src/domain/audio';
import { playClip, playMixedClip, startAudition } from '../../../services/audioAudition';
import { toast } from '../../../services/toastService';
import type { AudioSpec, FilmProject, SoundRole, VersionNode } from '../../../types';
import { Badge } from '../../ui/badge';
import { Button, IconButton } from '../../ui/button';
import { cn } from '../../ui/cn';
import { useHudDraft } from '../graph/HudDraftContext';

export interface SoundFloatingHudProps {
  node: VersionNode;
  project: FilmProject;
  onUpdateProject: (updated: FilmProject) => void;
  onClose: () => void;
  focusItemId?: string;
}

const ROLE_OPTIONS: Array<{ value: SoundRole; label: string }> = [
  { value: 'ambience', label: 'Ambience' },
  { value: 'sfx', label: 'SFX / Foley' },
  { value: 'music', label: 'Music' },
];

type SoundDraft = Partial<Pick<AudioSpec, 'role' | 'prompt' | 'loop' | 'gainDb' | 'fadeInSec' | 'fadeOutSec' | 'selectedTakeId'>> & {
  title?: string;
  trimStartSec?: string;
  trimEndSec?: string;
};

export function SoundFloatingHud(props: SoundFloatingHudProps) {
  const { node, project, onUpdateProject } = props;
  const navigation = useScreenplayNavigation();
  const [selected, setSelected] = useState(props.focusItemId ?? navigation?.restore?.soundItemId);
  useEffect(() => { if (props.focusItemId) setSelected(props.focusItemId); }, [props.focusItemId]);
  const [drafts, setDrafts] = useState<Record<string, SoundDraft>>({});
  const [applying, setApplying] = useState(false);
  const [editLocked, setEditLocked] = useState(false);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const item = node.soundItems?.find((entry) => entry.id === selected);
  const draftKey = item?.id ?? '';
  const draftCount = Object.keys(drafts).length;
  const apply = async () => {
    if (!draftCount) return true;
    if (applying || adding || editLocked) return false;
    setApplying(true);
    try {
      const edits = Object.entries(drafts).map(([itemId, { title, trimStartSec, trimEndSec, ...settings }]) => ({
        itemId: itemId || undefined,
        title,
        audioSpec: {
          ...settings,
          trimStartSec: trimStartSec === undefined ? undefined : trimStartSec === '' ? null : Number(trimStartSec),
          trimEndSec: trimEndSec === undefined ? undefined : trimEndSec === '' ? null : Number(trimEndSec),
        },
      }));
      const result = await apiJson<{ project: FilmProject }>(`/api/projects/${project.id}/sound-nodes/${node.id}/settings`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        errorToast: false,
        body: JSON.stringify({ revision: projectRevision(project.id) || project.revision || 0, edits }),
      });
      onUpdateProject(result.project);
      setDrafts({});
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not apply sound changes.');
      return false;
    } finally {
      setApplying(false);
    }
  };
  const valid = Object.values(drafts).every(({ title }) => title === undefined || Boolean(title.trim()));
  useHudDraft(draftCount > 0, apply, { valid });
  const disabled = adding || editLocked || applying;
  const footer = <div className="flex items-center justify-between gap-2">
    <span role="status" className="text-xs text-text-muted">{draftCount > 0
      ? `${draftCount} ${draftCount === 1 ? 'sound' : 'sounds'} with unsaved changes` : ''}</span>
    <div className="flex gap-1.5">
      <Button size="sm" variant="quiet" disabled={!draftCount || disabled} onClick={() => setDrafts({})}>Cancel</Button>
      <Button size="sm" disabled={!draftCount || disabled || !valid}
        onClick={() => void apply()}>{applying ? 'Applying…' : 'Apply'}</Button>
    </div>
  </div>;
  const renderEditor = (scriptLink?: React.ReactNode) => <SoundItemEditor key={draftKey} {...props} item={item} scriptLink={scriptLink}
    draft={drafts[draftKey]} disabled={applying || adding} onLockChange={setEditLocked}
    onDraftChange={(next) => setDrafts((previous) => {
      const updated = { ...previous };
      if (Object.keys(next).length) updated[draftKey] = next;
      else delete updated[draftKey];
      return updated;
    })} />;
  const scene = project.nodes[node.audioSpec?.sceneNodeId ?? ''];
  const script = findSceneScript(project, scene);
  const scriptScene = script?.artifacts.scenes?.find((entry) => entry.id === scene?.artifacts.scriptSceneId);
  const linkedCueIds = new Set(node.soundItems?.flatMap(({ cue }) =>
    cue && cue.scriptNodeId === script?.id && cue.scriptSceneId === scriptScene?.id ? [cue.elementId] : []));
  const cues = scriptScene?.elements.flatMap((entry) =>
    entry.kind === 'cue' && (entry.cueType === 'sound' || entry.cueType === 'music') && !linkedCueIds.has(entry.id)
      ? [entry] : []) ?? [];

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
  const placed = new Set((project.activeWorkingCutId ? project.timelines[project.activeWorkingCutId]?.layers : [])?.flatMap((layer) => {
    const reference = project.nodes[layer.nodeId]?.editorialAudio;
    return reference?.ownerId === node.id ? [reference.itemId] : [];
  }));

  if (!node.soundItems && node.artifacts.audioUrl && !node.audioSpec) {
    return <AudioSourcePreview {...props} audioUrl={node.artifacts.audioUrl} />;
  }

  const { scriptNodeId, sceneId, beat } = source;
  const scriptLink = navigation && scriptNodeId && sceneId ? (
    <IconButton size="icon-sm" variant="quiet" label={beat ? 'View cue in Script' : 'View source scene in Script'}
      onClick={() => navigation.openScript({ scriptNodeId, sceneId, beatId: beat?.id }, { soundItemId: item?.id })}>
      <BookOpen />
    </IconButton>
  ) : undefined;
  if (!node.soundItems) {
    return <SoundHudFrame node={node} onClose={props.onClose} footer={footer}>
      {renderEditor()}
    </SoundHudFrame>;
  }

  const cueRows = cues.length > 0 ? <>
    <li className="px-2 pt-1 text-xs font-semibold text-text-muted">Add from Script</li>
    {cues.map((cue) => (
      <li key={cue.id} className="flex items-center justify-between gap-3 rounded-lg border border-dashed border-subtle px-3 py-2.5 text-xs">
        <span className="min-w-0 break-words">{cue.description}</span>
        <Button size="sm" variant="secondary" disabled={disabled} className="shrink-0" aria-label={`Add ${cue.description}`}
          onClick={() => void add(cue.id)}>
          Add
        </Button>
      </li>
    ))}
  </> : undefined;

  return <SoundHudFrame node={node} onClose={props.onClose} footer={footer} top={
    <form className="flex items-center gap-2" onSubmit={(event) => {
      event.preventDefault();
      if (title.trim() && !disabled) void add();
    }}>
      <input aria-label="Sound item name" placeholder="Name a new sound" maxLength={200} value={title}
        onChange={(event) => setTitle(event.target.value)} className="h-7 min-w-0 flex-1 rounded-md border border-subtle bg-surface px-2 text-xs" />
      <Button size="sm" variant="primary" disabled={disabled || !title.trim()} type="submit">Add sound</Button>
    </form>
  }>
    <SoundItemList projectId={project.id} items={node.soundItems} selectedId={item?.id}
      disabled={disabled} onSelect={(id) => setSelected(item?.id === id ? undefined : id)}
      leadingRows={cueRows}
      cueStatus={(entry) => {
        const cue = cueSource(entry).beat;
        const placement = placed.has(entry.id) ? ' · On timeline' : '';
        if (!entry.cue) return placement;
        const status = !cue ? ' · Cue removed'
          : cue.description !== entry.cue.description || cue.cueType !== entry.cue.type ? ' · Cue edited' : '';
        return placement + status;
      }}
      expandedContent={item && renderEditor(scriptLink)}
    />
  </SoundHudFrame>;
}

function SoundHudFrame({ node, onClose, children, top, footer }: Pick<SoundFloatingHudProps, 'node' | 'onClose'> & {
  children: React.ReactNode;
  top?: React.ReactNode;
  footer: React.ReactNode;
}) {
  return <div data-testid="sound-floating-hud"
    className="z-40 flex max-h-[82vh] w-[460px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-subtle bg-surface text-text-primary shadow-dialog">
    <header className="flex shrink-0 items-center gap-2 border-b border-subtle px-4 py-3">
      <span className="flex size-7 shrink-0 items-center justify-center rounded-md border border-subtle bg-card">
        <Volume2 className="size-3.5" aria-hidden="true" />
      </span>
      <h2 className="min-w-0 flex-1 truncate text-sm font-medium">{node.title}</h2>
      <IconButton label="Close audio HUD" size="icon-sm" variant="quiet" onClick={onClose}><X /></IconButton>
    </header>
    {top && <div role="region" aria-label="Add a sound" className="shrink-0 border-b border-subtle px-3 py-2.5">{top}</div>}
    <div data-inspector-scroll className="min-h-0 flex-1 overflow-y-auto px-3 py-3">{children}</div>
    <footer aria-label="Sound changes" className="shrink-0 border-t border-subtle bg-surface px-3 py-2.5">{footer}</footer>
  </div>;
}

function AudioSourcePreview({ node, project, onClose, audioUrl }: SoundFloatingHudProps & { audioUrl: string }) {
  const [playing, setPlaying] = useState(false);
  const audition = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => audition.current?.abort(), []);
  const play = async () => {
    if (playing) {
      audition.current?.abort();
      return;
    }
    const run = startAudition();
    audition.current = run;
    setPlaying(true);
    try {
      await playClip(`/api/projects/${project.id}/media/${audioUrl}`, run.signal);
    } catch {
      if (!run.signal.aborted) toast.error('Could not play this audio source.');
    } finally {
      if (audition.current === run) setPlaying(false);
    }
  };
  return <section className="w-80 space-y-3 rounded-xl border border-subtle bg-surface p-4">
    <div className="flex items-center justify-between gap-2">
      <p className="text-sm font-medium">{node.title}</p>
      <IconButton size="icon-sm" label="Close audio HUD" onClick={onClose}><X /></IconButton>
    </div>
    <Button size="sm" variant="secondary" onClick={() => void play()}>{playing ? 'Stop audition' : 'Audition audio'}</Button>
  </section>;
}

function SoundItemEditor({
  node, project, onUpdateProject, item, scriptLink, onLockChange, draft = {}, onDraftChange, disabled,
}: SoundFloatingHudProps & { item?: SoundItem; scriptLink?: React.ReactNode; onLockChange?: (locked: boolean) => void; draft?: SoundDraft; onDraftChange: (draft: SoundDraft) => void; disabled: boolean }) {
  const endpoint = `/api/projects/${project.id}/sound-nodes/${node.id}`;
  const itemQuery = item ? `?itemId=${encodeURIComponent(item.id)}` : '';
  const [playing, setPlaying] = useState<{ takeId: string; mixed: boolean }>();
  const audition = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => audition.current?.abort(), []);
  const spec = item?.spec ?? node.audioSpec ?? getDefaultAudioSpec();
  const baseline = {
    role: spec.role, prompt: spec.prompt ?? '', loop: spec.loop, gainDb: spec.gainDb,
    fadeInSec: spec.fadeInSec ?? 0, fadeOutSec: spec.fadeOutSec ?? 0,
    trimStartSec: spec.trimStartSec?.toString() ?? '', trimEndSec: spec.trimEndSec?.toString() ?? '',
    title: item?.title ?? '', selectedTakeId: spec.selectedTakeId,
  };
  const { role, prompt, loop, gainDb, fadeInSec, fadeOutSec, trimStartSec, trimEndSec,
    title: itemName, selectedTakeId } = { ...baseline, ...draft };
  const stage = <K extends keyof SoundDraft>(field: K, value: SoundDraft[K]) => {
    const next = { ...draft };
    if (value === baseline[field]) delete next[field];
    else next[field] = value;
    onDraftChange(next);
  };
  const [durationSec, setDurationSec] = useState(5);
  const [busy, setBusy] = useState<'import' | 'generate' | 'place' | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [savingName, setSavingName] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const isDirty = Object.keys(draft).length > 0;

  const activeTake = resolveActiveSoundTake({ ...spec, selectedTakeId });
  const audioSrc = activeTake ? `/api/projects/${project.id}/media/${activeTake.audioUrl}` : undefined;
  const activeWaveform = activeTake?.waveform ?? [];
  const waveformPeak = Math.max(0, ...activeWaveform);

  const removeItem = async () => {
    if (!item) return;
    setSavingName(true);
    try {
      const { project: updated } = await apiJson<{ project: FilmProject }>(
        `${endpoint}/items/${encodeURIComponent(item.id)}`, { method: 'DELETE' },
      );
      onUpdateProject(updated);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not remove sound.');
    } finally {
      setSavingName(false);
    }
  };

  const auditionSound = (take: NonNullable<typeof activeTake>, mixed: boolean) => {
    if (playing?.takeId === take.id && playing.mixed === mixed) {
      audition.current?.abort();
      return;
    }
    const run = startAudition();
    audition.current = run;
    setPlaying({ takeId: take.id, mixed });
    const path = take.audioUrl.split('/').map(encodeURIComponent).join('/');
    const url = `/api/projects/${project.id}/media/${path}`;
    const playback = mixed ? playMixedClip(url, run.signal, {
      loop, gainDb, fadeInSec, fadeOutSec,
      trimStartSec: trimStartSec === '' ? undefined : Number(trimStartSec),
      trimEndSec: trimEndSec === '' ? undefined : Number(trimEndSec),
    }) : playClip(url, run.signal);
    void playback.catch((error) => {
      if (!run.signal.aborted) toast.error(`Could not play ${take.label}: ${error.message}`);
    }).finally(() => {
      if (audition.current === run) setPlaying(undefined);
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

  const useMusicTrack = async (musicTrackId: string) => {
    setBusy('import');
    try {
      const result = await apiJson<{ project: FilmProject }>(`${endpoint}/import${itemQuery}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, errorToast: false,
        body: JSON.stringify({ revision: projectRevision(project.id) || project.revision || 0, musicTrackId }),
      });
      onUpdateProject(result.project);
      toast.success('Added music from your library');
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
    if (role !== 'sfx' || isDirty) return;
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

  const activeVideoCut = project.activeWorkingCutId
    ? project.nodes[project.activeWorkingCutId]
    : undefined;

  const handlePlaceInTimeline = async () => {
    if (!activeVideoCut) {
      toast.warning('Create a Video timeline before placing audio.');
      return;
    }
    setBusy('place');
    try {
      const res = await apiJson<{ project: FilmProject }>(
        `/api/projects/${project.id}/timelines/${activeVideoCut.id}/place-source`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            revision: projectRevision(project.id) || project.revision || 0,
            sourceId: node.id,
            kind: 'layer',
            ...(item ? { itemId: item.id, takeId: activeTake?.id } : {}),
          }),
        },
      );
      onUpdateProject(res.project);
      toast.success(`Placed ${node.title} in ${activeVideoCut.title}`);
    } catch { /* The API client reports failed placements. */ }
    finally { setBusy(null); }
  };

  const locked = busy !== null || savingName;
  useLayoutEffect(() => {
    onLockChange?.(locked);
    return () => onLockChange?.(false);
  }, [locked, onLockChange]);

  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex items-center gap-2 text-xs text-text-muted">
          Sound type
          <select value={role} onChange={(event) => stage('role', event.target.value as SoundRole)}
            className="h-7 rounded-md border border-subtle bg-surface px-2 text-xs text-text-primary">
            {ROLE_OPTIONS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        {item && <div className="flex items-center gap-1">
          {scriptLink}
          <Button size="sm" variant="quiet" aria-expanded={renaming} disabled={savingName || busy !== null}
            onClick={() => setRenaming(!renaming)}>Rename</Button>
          <IconButton size="icon-sm" variant="quiet" label="Delete sound item" disabled={isDirty || savingName || busy !== null}
            onClick={() => setConfirmDelete(!confirmDelete)}><Trash2 /></IconButton>
        </div>}
      </div>
      {item && (renaming || confirmDelete) && <div className="space-y-2">
        {renaming && <form className="flex items-center gap-2" onSubmit={(event) => {
          event.preventDefault();
          if (itemName.trim()) setRenaming(false);
        }}>
          <input aria-label="Rename sound item" maxLength={200} value={itemName} autoFocus
            onChange={(event) => stage('title', event.currentTarget.value)}
            className="h-7 min-w-0 flex-1 rounded-md border border-subtle bg-surface px-2 text-xs" />
        </form>}
        {confirmDelete && <div className="flex flex-wrap items-center gap-2 text-xs">
          <span>Remove {item.title} from this Sound node?</span>
          <Button size="sm" variant="destructive" disabled={savingName || busy !== null || isDirty}
            onClick={() => void removeItem()}>Remove sound</Button>
          <Button size="sm" variant="quiet" onClick={() => setConfirmDelete(false)}>Keep sound</Button>
        </div>}
      </div>}
      {activeTake?.musicCredit && (activeTake.musicCredit.license || activeTake.musicCredit.attribution || activeTake.musicCredit.sourceUrl) &&
        <details className="rounded-lg border border-subtle p-2 text-xs text-text-muted">
          <summary className="cursor-pointer font-medium text-text-primary">Music credits</summary>
          {activeTake.musicCredit.license && <p className="mt-2">{activeTake.musicCredit.license}</p>}
          {activeTake.musicCredit.attribution && <p className="mt-2 whitespace-pre-wrap break-words">{activeTake.musicCredit.attribution}</p>}
          {activeTake.musicCredit.sourceUrl && <a className="mt-2 inline-block underline" href={activeTake.musicCredit.sourceUrl} target="_blank" rel="noreferrer">Track source</a>}
        </details>}
      {/* Prompt / Foley Generator + Import */}
      <section aria-label="Add take" className="space-y-2 border-t border-subtle pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-semibold">Add take</h3>
          <div className="flex flex-wrap items-center gap-1">
            {role === 'music' && <MusicLibraryDialog disabled={busy !== null || isDirty} onUse={useMusicTrack} />}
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
        </div>

        {role === 'sfx' && <p className="text-xs text-text-muted">Procedural Foley uses cue keywords to synthesize a rough preview.</p>}
        {role === 'sfx' && <textarea
          rows={2}
          aria-label="Foley description"
          value={prompt}
          onChange={(e) => stage('prompt', e.target.value)}
          placeholder="Describe sound cue (e.g., Rain on tin roof, distant thunder, heavy wooden door creak)..."
          className="w-full rounded-lg border border-subtle bg-surface px-2.5 py-2 text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-1 focus:ring-primary"
        />}

        {role === 'sfx' && <div className="flex flex-wrap items-center justify-between gap-2">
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
            disabled={busy !== null || isDirty || !prompt.trim()}
            title={isDirty ? "Apply changes before generating a take" : undefined}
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
      </section>

      {/* Waveform & Player */}
      {waveformPeak > 0 && (
        <div
          aria-hidden="true"
          className="flex h-9 items-center gap-px px-1 text-text-muted"
        >
          {activeWaveform.map((peak, index) => (
            <span
              key={index}
              className="flex-1 rounded-sm bg-current"
              style={{ height: `${Math.max(4, Math.min(100, Math.round(peak / waveformPeak * 100)))}%` }}
            />
          ))}
        </div>
      )}

      {/* Takes List */}
      {spec.takes.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[11px] font-medium text-text-muted uppercase tracking-wider">
            Takes ({spec.takes.length})
          </p>
          <ul className="divide-y divide-subtle rounded-lg bg-card px-2">
            {spec.takes.map((take) => {
              const isSelected = activeTake?.id === take.id;
              const isPlaying = playing?.takeId === take.id && !playing.mixed;
              return (
                <li
                  key={take.id}
                  className={cn(
                    'flex min-w-0 items-center gap-1.5 py-1 text-xs',
                    isSelected && 'text-text-primary',
                  )}
                >
                  <button
                    type="button"
                    aria-label={`Select ${take.label}`}
                    aria-pressed={isSelected}
                    disabled={busy !== null || savingName}
                    onClick={() => stage('selectedTakeId', take.id)}
                    className="flex min-h-7 min-w-0 flex-1 items-center gap-2 rounded px-1 text-left hover:bg-hover"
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
                    <span className="truncate font-medium" title={take.label}>{take.label}</span>
                    <Badge>{take.origin}</Badge>
                    <span className="ml-auto shrink-0 text-[11px] tabular-nums text-text-muted">{take.durationSec.toFixed(1)}s</span>
                    <span className="w-12 shrink-0 text-right text-[11px] text-text-muted">
                      {isSelected ? 'Selected' : 'Select'}
                    </span>
                  </button>
                  <IconButton size="icon-sm" variant="quiet" label={`${isPlaying ? 'Stop' : 'Play'} ${take.label}`}
                    onClick={() => auditionSound(take, false)}>
                    {isPlaying ? <Square /> : <Play />}
                  </IconButton>
                  <IconButton
                    size="icon-sm"
                    disabled={isDirty || busy !== null}
                    variant="quiet"
                    label="Delete take"
                    onClick={() => void handleDeleteTake(take.id)}
                  >
                    <Trash2 className="size-3 text-text-muted hover:text-destructive" />
                  </IconButton>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Mix & Trim Controls */}
      <section aria-label="Audition settings" className="space-y-2.5 border-t border-subtle pt-3">
        <h3 className="text-xs font-semibold">Audition settings</h3>
        <div className="flex items-center justify-between">
          <span className="text-xs text-text-muted">Playback</span>
          <button
            type="button"
            onClick={() => stage('loop', !loop)}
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
            onChange={(e) => stage('gainDb', Number(e.target.value))}
            className="w-full accent-primary"
          />
        </label>

        <div className="grid grid-cols-2 gap-2 text-[11px] sm:grid-cols-4">
          <label className="space-y-1">
            <span className="text-text-muted">Fade in</span>
            <input
              type="number"
              min={0}
              max={30}
              step={0.1}
              value={fadeInSec}
              onChange={(e) => stage('fadeInSec', Number(e.target.value) || 0)}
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
              onChange={(e) => stage('fadeOutSec', Number(e.target.value) || 0)}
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
              onChange={(e) => stage('trimStartSec', e.target.value)}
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
              onChange={(e) => stage('trimEndSec', e.target.value)}
              className="w-full rounded-md border border-subtle bg-surface px-2 py-1 font-mono text-xs"
            />
          </label>
        </div>

      </section>

        <footer aria-label="Sound actions" className="border-t border-subtle pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button size="sm" variant="secondary" disabled={!activeTake && !playing?.mixed}
              onClick={() => playing?.mixed ? audition.current?.abort() : activeTake && auditionSound(activeTake, true)}>
              {playing?.mixed ? 'Stop audition' : 'Audition sound'}
            </Button>
            {activeVideoCut && <Button size="sm" variant="secondary"
              disabled={!audioSrc || isDirty || busy !== null}
              onClick={() => void handlePlaceInTimeline()}>
              <Film />
              {busy === 'place' ? 'Placing…' : 'Place on timeline'}
            </Button>}
          </div>
        </footer>
    </fieldset>
  );
};
