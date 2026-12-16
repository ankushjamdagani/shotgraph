import { useEffect, useState, type FormEvent } from 'react';
import { AudioLines, Plus } from 'lucide-react';
import { apiJson } from '../../../services/api';
import { SOUND_IMPORT_MAX_BYTES } from '../../../../../server/src/domain/audio';
import { Button } from '../../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '../../ui/dialog';
import { Input, Textarea } from '../../ui/input';

type Track = {
  id: string;
  title: string;
  durationSec: number;
  sourceUrl?: string;
  license?: string;
  attribution?: string;
};

const mimeByExtension: Record<string, string> = {
  mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', ogg: 'audio/ogg',
  flac: 'audio/flac', aac: 'audio/aac', webm: 'audio/webm',
};

export function MusicLibraryDialog({ disabled, onUse, open: openProp, onOpenChange, useLabel = 'Use in project' }: {
  disabled: boolean;
  onUse: (trackId: string) => Promise<void>;
  /** When given, the caller opens the dialog (from a menu) and no trigger button is drawn. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  useLabel?: string;
}) {
  const [openState, setOpenState] = useState(false);
  const open = openProp ?? openState;
  const setOpen = (next: boolean) => { onOpenChange?.(next); if (openProp === undefined) setOpenState(next); };
  const [tracks, setTracks] = useState<Track[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [file, setFile] = useState<File>();
  const [title, setTitle] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [license, setLicense] = useState('');
  const [attribution, setAttribution] = useState('');
  const [busy, setBusy] = useState<'load' | 'upload' | 'attach'>();
  const [error, setError] = useState('');
  const selected = tracks.find(track => track.id === selectedId);
  const filtered = tracks.filter(track => track.title.toLowerCase().includes(query.trim().toLowerCase()));

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setBusy('load');
    setError('');
    void apiJson<{ tracks: Track[] }>('/api/music-library', { signal: controller.signal, errorToast: false })
      .then(result => { if (!controller.signal.aborted) setTracks(result.tracks); })
      .catch(error => { if (!controller.signal.aborted) setError(error.message); })
      .finally(() => { if (!controller.signal.aborted) setBusy(undefined); });
    return () => controller.abort();
  }, [open]);

  function resetUpload() {
    setAdding(false);
    setFile(undefined);
    setTitle('');
    setSourceUrl('');
    setLicense('');
    setAttribution('');
  }

  async function upload(event: FormEvent) {
    event.preventDefault();
    if (!file || !title.trim()) return;
    if (file.size > SOUND_IMPORT_MAX_BYTES) { setError('Choose an audio file under 32 MB.'); return; }
    setError('');
    setBusy('upload');
    try {
      const mimeType = mimeByExtension[file.name.split('.').at(-1)?.toLowerCase() ?? ''] || file.type;
      if (!mimeType) throw new Error('Choose an audio file such as MP3, WAV, or M4A.');
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
        reader.onerror = () => reject(new Error('Could not read the audio file.'));
        reader.readAsDataURL(file);
      });
      const { track } = await apiJson<{ track: Track }>('/api/music-library', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, errorToast: false,
        body: JSON.stringify({ title: title.trim(), base64, mimeType,
          sourceUrl: sourceUrl.trim() || undefined, license: license.trim() || undefined, attribution: attribution.trim() || undefined }),
      });
      setTracks(previous => [...previous, track].sort((left, right) => left.title.localeCompare(right.title)));
      setSelectedId(track.id);
      setQuery('');
      resetUpload();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not save the track.');
    } finally {
      setBusy(undefined);
    }
  }

  async function attach() {
    if (!selected) return;
    setError('');
    setBusy('attach');
    try {
      await onUse(selected.id);
      setOpen(false);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not add the track.');
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <Dialog open={open} onOpenChange={next => {
      if (!next && (busy === 'upload' || busy === 'attach')) return;
      if (!next) resetUpload();
      setOpen(next);
    }}>
      {openProp === undefined && <DialogTrigger asChild><Button size="sm" variant="secondary" disabled={disabled}><AudioLines />Music library</Button></DialogTrigger>}
      <DialogContent className="max-w-xl">
        <DialogTitle>Music library</DialogTitle>
        <DialogDescription>Keep a copy of tracks you can use, then add them to any project.</DialogDescription>
        {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
        {adding ? (
          <form className="mt-5 space-y-3" onSubmit={upload}>
            <label className="block space-y-1 text-sm"><span>Audio file</span><Input type="file" accept="audio/*,.mp3,.wav,.m4a,.flac,.ogg" required
              onChange={event => {
                const next = event.target.files?.[0];
                setFile(next);
                if (next && !title) setTitle(next.name.replace(/\.[^.]+$/, '').slice(0, 160));
              }} /></label>
            <label className="block space-y-1 text-sm"><span>Track title</span><Input value={title} maxLength={160} required onChange={event => setTitle(event.target.value)} /></label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1 text-sm"><span>Source URL <span className="text-text-muted">(optional)</span></span>
                <Input type="url" value={sourceUrl} maxLength={2000} onChange={event => setSourceUrl(event.target.value)} /></label>
              <label className="block space-y-1 text-sm"><span>License <span className="text-text-muted">(optional)</span></span>
                <Input value={license} maxLength={200} onChange={event => setLicense(event.target.value)} /></label>
            </div>
            <label className="block space-y-1 text-sm"><span>Attribution <span className="text-text-muted">(optional)</span></span>
              <Textarea rows={2} className="min-h-16" maxLength={3000} value={attribution} onChange={event => setAttribution(event.target.value)} /></label>
            <div className="flex justify-end gap-2 border-t border-subtle pt-3">
              <Button variant="quiet" disabled={!!busy} onClick={() => { resetUpload(); setError(''); }}>Cancel</Button>
              <Button type="submit" loading={busy === 'upload'} disabled={!file || !title.trim()}>Save to library</Button>
            </div>
          </form>
        ) : (
          <div className="mt-5 space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Input aria-label="Search tracks" placeholder="Search tracks" value={query} onChange={event => setQuery(event.target.value)} className="min-w-28 flex-1" />
              <Button variant="secondary" disabled={!!busy} onClick={() => { setAdding(true); setError(''); }}><Plus />Add track</Button>
            </div>
            {busy === 'load' ? <p role="status" className="text-sm text-text-muted">Loading tracks…</p> :
              filtered.length ? <ul className="max-h-52 divide-y divide-subtle overflow-y-auto rounded-lg border border-subtle">
                {filtered.map(track => <li key={track.id}><Button variant={track.id === selectedId ? 'soft' : 'quiet'} aria-pressed={track.id === selectedId}
                  className="h-auto min-h-control w-full justify-between whitespace-normal rounded-none py-2 text-left" disabled={busy === 'attach'} onClick={() => setSelectedId(track.id)}>
                  <span className="min-w-0 break-words">{track.title}</span><span className="shrink-0 font-mono text-text-muted">{Math.floor(track.durationSec / 60)}:{String(Math.floor(track.durationSec % 60)).padStart(2, '0')}</span>
                </Button></li>)}
              </ul> : <p className="rounded-lg border border-subtle p-4 text-sm text-text-muted">{tracks.length ? 'No tracks match your search.' : 'Your library is empty. Add a downloaded audio file to get started.'}</p>}
            {selected && <div className="space-y-2">
              <audio key={selected.id} controls preload="none" aria-label={`Preview ${selected.title}`} className="h-9 w-full" src={`/api/music-library/${selected.id}/audio`} />
              {selected.license && <p className="text-xs text-text-muted">{selected.license}</p>}
              {selected.attribution && <p className="whitespace-pre-wrap break-words text-xs text-text-muted">{selected.attribution}</p>}
              {selected.sourceUrl && <a href={selected.sourceUrl} target="_blank" rel="noreferrer" className="text-xs underline">Track source</a>}
            </div>}
            <div className="flex justify-end border-t border-subtle pt-3">
              <Button disabled={!selected || !!busy} loading={busy === 'attach'} onClick={() => void attach()}>{useLabel}</Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
