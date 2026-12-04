import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../../../ui/dropdown-menu';
import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Headphones, MoreHorizontal, Play, Plus, Sparkles, Square, Trash2, Upload, X } from 'lucide-react';
import { playClip, startAudition } from '../../../../services/audioAudition';
import { Button, IconButton } from '../../../ui/button';
import { Input } from '../../../ui/input';
import { GraphNodeCard } from '../../graph/GraphNodeCard';
import { cues, sampleAsset, sceneName } from './sceneFixture';
import { cn } from '../../../ui/cn';

const sounds = {
  Ambience: 'rain.mp3',
  Foley: 'lever.mp3',
  SFX: 'train.mp3',
  Music: 'score.mp3',
};
type Kind = keyof typeof sounds;
type Sample = { id: string; label: string; url: string; prompt?: string };
type Sound = { id: string; name: string; kind: Kind; prompt: string; selected: string; takes: Sample[] };
const initial: Sound[] = cues.map((cue) => ({
  id: cue.id, name: cue.title, kind: cue.role === 'Effect' ? 'SFX' : cue.role, prompt: '',
  selected: cue.id, takes: [{ id: cue.id, label: 'Take 1', url: sampleAsset(cue.file) }],
}));

export function SoundListExperience() {
  const [items, setItems] = useState(initial);
  const [open, setOpen] = useState(true);
  const [expanded, setExpanded] = useState<string | undefined>('lever');
  const [generatingId, setGeneratingId] = useState<string>();
  const importInput = useRef<HTMLInputElement>(null);
  const [deleting, setDeleting] = useState<string>();
  const [playing, setPlaying] = useState<string>();
  const [error, setError] = useState('');
  const audio = useRef<AbortController | undefined>(undefined);
  const objectUrls = useRef<string[]>([]);
  useEffect(() => () => {
    audio.current?.abort();
    objectUrls.current.forEach(URL.revokeObjectURL);
  }, []);

  const update = (id: string, change: (item: Sound) => Sound) =>
    setItems((previous) => previous.map((item) => item.id === id ? change(item) : item));
  const add = () => {
    const id = crypto.randomUUID();
    setItems((previous) => [...previous, { id, name: 'New sound', kind: 'SFX', prompt: '', selected: '', takes: [] }]);
    setExpanded(id);
    setOpen(true);
  };
  const audition = async (item: Sound, take = item.takes.find((entry) => entry.id === item.selected)) => {
    if (!take) return;
    if (playing === take.id) {
      audio.current?.abort();
      return;
    }
    const run = startAudition();
    audio.current = run;
    setPlaying(take.id);
    setError('');
    try {
      await playClip(take.url, run.signal);
    } catch {
      if (!run.signal.aborted) setError('This sound could not play.');
    } finally {
      if (audio.current === run) setPlaying(undefined);
    }
  };
  const addTake = (id: string, url: string, prompt?: string) => {
    const takeId = crypto.randomUUID();
    update(id, (item) => ({ ...item, selected: item.selected || takeId,
      takes: [...item.takes, { id: takeId, label: `Take ${item.takes.length + 1}`, url, prompt }] }));
  };
  const remove = (item: Sound) => {
    if (item.takes.some((take) => take.id === playing)) audio.current?.abort();
    setItems((previous) => previous.filter((entry) => entry.id !== item.id));
    if (expanded === item.id) setExpanded(undefined);
    setDeleting(undefined);
  };

  return <div className="grid items-start gap-3 md:grid-cols-[minmax(0,280px)_minmax(0,420px)] lg:gap-5">
    <section aria-label="Sound canvas card" className="min-w-0">
      <GraphNodeCard stage="sound" type="source.audio" title={sceneName} isHudOpen={open} onEdit={() => setOpen(!open)}
        style={{ maxWidth: '100%' }}
        body={<div className="nodrag nopan mt-2 divide-y divide-white/10 border-t border-white/10">
          {items.map((item) => <div key={item.id} className="flex min-w-0 items-center gap-1 py-1">
            <button type="button" className="min-w-0 flex-1 rounded px-1 text-left outline-none hover:bg-white/5 focus-visible:ring-1 focus-visible:ring-blue-300"
              onClick={() => { setExpanded(item.id); setOpen(true); }}>
              <span className="block truncate text-xs text-zinc-100">{item.name || 'Untitled sound'}</span>
              <span className="block text-[11px] text-zinc-400">{item.kind}</span>
            </button>
            <IconButton size="icon-sm" label={playing === item.selected ? `Stop ${item.name}` : `Play ${item.name}`}
              disabled={!item.selected} onClick={() => void audition(item)}>{playing === item.selected ? <Square /> : <Play />}</IconButton>
          </div>)}
          {!items.length && <p className="py-2 text-xs text-zinc-400">No sounds yet.</p>}
        </div>}
        footer={<Button size="sm" variant="quiet" className="self-start" onClick={add}><Plus /> Add sound</Button>} />
    </section>
    {open ? <section aria-label="Sound HUD" className="flex max-h-[82vh] w-full max-w-[420px] flex-col overflow-hidden rounded-2xl border border-subtle bg-surface">
      <div className="flex shrink-0 items-center justify-between border-b border-subtle px-4 py-2">
        <p className="text-xs font-semibold">Scene sounds</p>
        <div className="flex gap-1">
          <IconButton size="icon-sm" label="Add sound" onClick={add}><Plus /></IconButton>
          <IconButton size="icon-sm" label="Close Sound HUD" onClick={() => setOpen(false)}><X /></IconButton>
        </div>
      </div>
      <div className="min-h-0 divide-y divide-subtle overflow-y-auto px-4">
        {error && <p className="py-2 text-xs" role="alert">{error}</p>}
        {items.map((item) => {
          const selectedTake = item.takes.find((take) => take.id === item.selected);
          const orderedTakes = selectedTake ? [selectedTake, ...item.takes.filter((take) => take.id !== item.selected)] : item.takes;
          return <article key={item.id} className="space-y-2.5 py-2.5">
            <div className="flex items-center gap-1">
              <button type="button" aria-expanded={expanded === item.id} onClick={() => setExpanded(expanded === item.id ? undefined : item.id)}
                className="flex min-w-0 flex-1 items-center gap-2 rounded px-1 py-1 text-left hover:bg-hover">
                <ChevronDown className={cn('size-3 shrink-0 transition-transform', expanded !== item.id && '-rotate-90')} />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold">{item.name || 'Untitled sound'}</span>
                  <span className="block text-xs text-text-muted">{item.kind} · {selectedTake?.label ?? 'No take selected'}</span>
                </span>
              </button>
              <IconButton size="icon-sm" label={playing === item.selected ? `Stop ${item.name}` : `Play ${item.name}`}
                disabled={!selectedTake} onClick={() => void audition(item)}>{playing === item.selected ? <Square /> : <Play />}</IconButton>
              <DropdownMenu>
                <DropdownMenuTrigger asChild><IconButton size="icon-sm" label={`Actions for ${item.name}`}><MoreHorizontal /></IconButton></DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem destructive onSelect={() => { setExpanded(item.id); setDeleting(item.id); }}><Trash2 /> Delete sound</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          {expanded === item.id && <>
            <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-2">
              <label className="min-w-0 space-y-1 text-xs text-text-muted">Name
                <Input value={item.name} onChange={(event) => {
                  const name = event.currentTarget.value;
                  update(item.id, (sound) => ({ ...sound, name }));
                }} />
              </label>
              <label className="space-y-1 text-xs text-text-muted">Type
                <select value={item.kind} onChange={(event) => {
                  const kind = event.currentTarget.value as Kind;
                  update(item.id, (sound) => ({ ...sound, kind }));
                }} className="block h-control w-full rounded-md border border-control bg-card px-2 text-xs text-text-primary">
                  {Object.keys(sounds).map((kind) => <option key={kind}>{kind}</option>)}
                </select>
              </label>
            </div>
            <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Sound takes">
              {orderedTakes.map((take) => <div key={take.id} className={cn('w-28 shrink-0 rounded-md border bg-card p-2',
                item.selected === take.id ? 'border-focus' : 'border-subtle')}>
                <p className="text-xs font-semibold" title={take.prompt}>{take.label}</p>
                <div className="mt-1 flex items-center gap-0.5">
                  <IconButton size="icon-sm" label={`Audition ${take.label.toLowerCase()}`} onClick={() => void audition(item, take)}>
                    {playing === take.id ? <Square /> : <Headphones />}
                  </IconButton>
                  {item.selected === take.id
                    ? <span className="flex items-center gap-1 text-[11px] font-medium"><Check className="size-3" /> Selected</span>
                    : <Button size="sm" variant="quiet" onClick={() => update(item.id, (sound) => ({ ...sound, selected: take.id }))}>Use take</Button>}
                </div>
              </div>)}
              {!item.takes.length && <p className="text-xs text-text-muted">Import audio or generate a sample take.</p>}
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button size="sm" variant="secondary"><Plus /> Add take</Button></DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuItem onSelect={() => importInput.current?.click()}><Upload /> Import audio</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setGeneratingId(item.id)}><Sparkles /> Generate from prompt</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <input ref={importInput} type="file" hidden accept="audio/*" aria-label="Import audio file" onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              if (!file) return;
              const url = URL.createObjectURL(file);
              objectUrls.current.push(url);
              addTake(item.id, url);
              event.currentTarget.value = '';
            }} />
            {generatingId === item.id && <div className="space-y-2">
              <label className="block space-y-1 text-xs text-text-muted">Generation prompt
                <textarea autoFocus value={item.prompt} placeholder="Describe the sound you want to hear…" onChange={(event) => {
                  const prompt = event.currentTarget.value;
                  update(item.id, (sound) => ({ ...sound, prompt }));
                }} className="block min-h-16 w-full rounded-md border border-control bg-card p-2 text-xs text-text-primary focus-visible:outline-focus" />
              </label>
              <div className="flex gap-1">
                <Button size="sm" variant="secondary" disabled={!item.prompt.trim()} onClick={() => {
                  addTake(item.id, sampleAsset(sounds[item.kind]), item.prompt.trim());
                  setGeneratingId(undefined);
                }}>Generate take</Button>
                <Button size="sm" variant="quiet" onClick={() => setGeneratingId(undefined)}>Cancel</Button>
              </div>
            </div>}
            {deleting === item.id ? <div className="flex flex-wrap items-center gap-1">
              <span className="mr-1 text-xs">Delete this sound and its takes?</span>
              <Button size="sm" variant="quiet" onClick={() => setDeleting(undefined)}>Cancel</Button>
              <Button size="sm" variant="destructive" onClick={() => remove(item)}>Delete sound</Button>
            </div> : null}
          </>}
        </article>;
        })}
      </div>
    </section> : <Button size="sm" variant="secondary" className="justify-self-start" onClick={() => setOpen(true)}>Open Sound HUD</Button>}
  </div>;
}
