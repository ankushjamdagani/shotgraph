import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Check, ChevronDown, Headphones, Play, Square, X } from 'lucide-react';
import { playClip, startAudition, waitForPause } from '../../../../services/audioAudition';
import { Button, IconButton } from '../../../ui/button';
import { cn } from '../../../ui/cn';
import { GraphNodeCard } from '../../graph/GraphNodeCard';
import { lines, sampleAsset, sceneHeading, sceneName, sec } from './sceneFixture';

const takes = [
  [{ label: 'Take 1', voice: 'Samantha', duration: 1.895 }, { label: 'Take 2', voice: 'Moira', duration: 1.965 }],
  [{ label: 'Take 1', voice: 'Daniel', duration: 1.958 }, { label: 'Take 2', voice: 'Daniel', duration: 2.484 },
    { label: 'Take 3', voice: 'Fred', duration: 1.690 }],
  [{ label: 'Take 1', voice: 'Samantha', duration: 2.074 }, { label: 'Take 2', voice: 'Moira', duration: 2.233 }],
].map((options, index) => options.map((take, takeIndex) => ({
  ...take,
  file: index === 1 && takeIndex === 2 ? 'eli-fred.mp3' : lines[index].files[takeIndex],
})));

function DialogueWords({ text, progress, playing }: { text: string; progress: number; playing: boolean }) {
  const words = text.split(' ');
  const weight = (word: string) => Math.max(2, word.replace(/[^\p{L}\p{N}]/gu, '').length);
  const total = words.reduce((sum, word) => sum + weight(word), 0);
  let offset = 0;
  return <span aria-label={text}>
    {words.map((word, index) => {
      const start = offset / total;
      offset += weight(word);
      const end = offset / total;
      const current = playing && progress >= start && progress < end;
      const read = progress >= end;
      return <span key={index} aria-hidden="true">
        {index > 0 && ' '}
        <span data-word-state={current ? 'current' : read ? 'spoken' : 'unspoken'}
          className={cn('rounded-sm transition-colors duration-150 motion-reduce:transition-none',
            current ? 'bg-cyan-400/20 text-white' : read ? 'text-cyan-300' : 'text-zinc-400')}>{word}</span>
      </span>;
    })}
  </span>;
}

export function DialogueVoiceExperience() {
  const [open, setOpen] = useState(true);
  const [selected, setSelected] = useState(1);
  const [notes, setNotes] = useState<string[]>(lines.map((entry) => entry.direction));
  const [choices, setChoices] = useState([0, 0, 0]);
  const [lineTakes, setLineTakes] = useState(takes);
  const [expandedNotes, setExpandedNotes] = useState<number[]>([]);
  const [newTakes, setNewTakes] = useState<Record<number, string>>({});
  const [scrollLine, setScrollLine] = useState<number>();
  const strips = useRef<(HTMLDivElement | null)[]>([]);
  useEffect(() => {
    if (scrollLine === undefined) return;
    const strip = strips.current[scrollLine];
    if (strip) strip.scrollLeft = strip.scrollWidth;
    setScrollLine(undefined);
  }, [scrollLine, lineTakes]);
  const [voices, setVoices] = useState(takes.map((list) => list[0].voice));
  const [session, setSession] = useState<'read' | 'scene' | 'take'>();
  const [active, setActive] = useState<number>();
  const [progress, setProgress] = useState<Record<number, number>>({});
  const [position, setPosition] = useState(0);
  const [error, setError] = useState('');
  const runRef = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => runRef.current?.abort(), []);
  const select = (index: number) => {
    setSelected(index);
    setOpen(true);
    document.getElementById(`prototype-voice-${lines[index].id}`)?.scrollIntoView({ block: 'nearest' });
  };
  const generate = (index: number) => {
    const sample = takes[index].filter((take) => take.voice === voices[index]).at(-1);
    if (!sample || !notes[index].trim()) return;
    const label = `Take ${lineTakes[index].length + 1}`;
    setLineTakes((previous) => previous.map((list, i) => i === index
      ? [...list, { ...sample, label }] : list));
    setNewTakes((previous) => ({ ...previous, [index]: label }));
    setScrollLine(index);
  };

  const play = async (mode: 'read' | 'scene' | 'take', alternate = choices[selected], lineIndex = selected) => {
    const run = startAudition();
    runRef.current = run;
    setSession(mode);
    setActive(undefined);
    setProgress({});
    setPosition(0);
    setError('');
    const queue = mode === 'take' ? [lineIndex] : lines.map((_, index) => index);
    let cursor = 0;
    try {
      for (const index of queue) {
        const start = mode === 'scene' ? lines[index].start : cursor;
        if (start > cursor) {
          setActive(undefined);
          const gapStart = performance.now();
          const elapsed = window.setInterval(() => {
            setPosition(Math.min(start, cursor + (performance.now() - gapStart) / 1000));
          }, 80);
          try {
            await waitForPause(start - cursor, run.signal);
          } finally {
            window.clearInterval(elapsed);
          }
          if (!run.signal.aborted) setPosition(start);
        }
        if (run.signal.aborted) break;
        const take = lineTakes[index][mode === 'take' ? alternate : choices[index]];
        setActive(index);
        await playClip(sampleAsset(take.file), run.signal, (seconds) => {
          if (run.signal.aborted) return;
          setProgress((previous) => ({ ...previous, [index]: Math.min(1, seconds / take.duration) }));
          setPosition(start + seconds);
        });
        if (run.signal.aborted) break;
        setProgress((previous) => ({ ...previous, [index]: 1 }));
        cursor = start + take.duration;
        setPosition(cursor);
        if (mode === 'read' && index < lines.length - 1) {
          setActive(undefined);
          await waitForPause(0.35, run.signal);
          cursor += 0.35;
        }
      }
    } catch {
      if (!run.signal.aborted) setError('The sample couldn’t play. Try again.');
    } finally {
      if (runRef.current === run) {
        setSession(undefined);
        setActive(undefined);
      }
    }
  };

  return <div className="grid items-start gap-3 md:grid-cols-[minmax(0,320px)_minmax(0,460px)] lg:gap-5">
    <section aria-label="Voice canvas card" className="min-w-0">
      <GraphNodeCard stage="voice" type="gen.voice" title={sceneName} isHudOpen={open} onEdit={() => setOpen(!open)}
        style={{ maxWidth: "100%" }}
        summary={<span className="font-mono text-[10px]">{sceneHeading}</span>}
        body={<div className="nodrag nopan mt-2 divide-y divide-white/10 border-t border-white/10">
          {lines.map((entry, index) => (
            <button type="button" key={entry.id} onClick={() => select(index)} aria-pressed={selected === index}
              aria-label={`${entry.name}: ${entry.text}`}
              aria-current={active === index ? 'true' : undefined}
              className={cn('grid w-full grid-cols-[2.8rem_minmax(0,1fr)] gap-2 rounded px-1.5 py-2 text-left outline-none focus-visible:ring-1 focus-visible:ring-cyan-300',
                selected === index ? 'bg-white/[0.07]' : 'hover:bg-white/5')}>
              <span className={cn('text-[11px] font-semibold', active === index ? 'text-cyan-200' : 'text-zinc-300')}>{entry.name}</span>
              <span className="text-xs leading-relaxed"><DialogueWords text={entry.text} progress={progress[index] ?? 0} playing={active === index} /></span>
            </button>
          ))}
        </div>}
        footer={<div className="nodrag nopan space-y-1">
          <div className="flex flex-wrap items-center gap-1">
            {session ? <Button size="sm" variant="secondary" onClick={() => runRef.current?.abort()}><Square /> Stop</Button> : <>
              <Button size="sm" variant="secondary" onClick={() => void play('read')}><Play /> Play read</Button>
              <Button size="sm" variant="quiet" onClick={() => void play('scene')}>Play at scene timing</Button>
            </>}
            <IconButton size="icon-sm" className="ml-auto" label="Open line direction" onClick={() => setOpen(true)}><ArrowUpRight /></IconButton>
          </div>
          <div className="flex justify-between gap-2 text-[11px] text-zinc-400">
            <span>{session === 'scene' ? 'Following scene timing' : session === 'read' ? 'Reading dialogue in order' : session === 'take' ? 'Auditioning take' : '3 lines · 2 actors'}</span>
            {session && <span className="font-mono tabular-nums">{sec(position)}</span>}
          </div>
          {!session && <p className="text-[11px] text-zinc-400">Read uses short pauses. Scene uses the sample placements.</p>}
          {error && <p role="alert" className="text-xs text-zinc-200">{error}</p>}
        </div>} />
    </section>

    {open ? <section aria-label="Voice HUD" className="flex max-h-[82vh] w-full max-w-[460px] flex-col overflow-hidden rounded-2xl border border-subtle bg-surface">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-subtle px-4 py-2">
        <p className="text-xs font-semibold">Line direction & takes</p>
        <IconButton size="icon-sm" label="Close Voice HUD" onClick={() => setOpen(false)}><X /></IconButton>
      </div>
      <div className="min-h-0 divide-y divide-subtle overflow-y-auto px-4">
        {lines.map((line, index) => <article key={line.id} id={`prototype-voice-${line.id}`} className="space-y-2.5 py-3">
          <div className={cn('grid grid-cols-[3.2rem_minmax(0,1fr)] items-baseline gap-2 rounded-md px-2 py-2',
            active === index ? 'bg-cyan-400/10 ring-1 ring-cyan-400/40' : selected === index ? 'bg-hover' : 'bg-card')}>
            <span className="text-xs font-semibold text-text-muted">{line.name}</span>
            <p className="font-serif text-[17px] leading-snug">{line.text}</p>
          </div>
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(78px,0.42fr)] gap-2">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center justify-between gap-1">
                <label htmlFor={`voice-note-${index}`} className="text-xs text-text-muted">Delivery notes</label>
                <button type="button" aria-label={`${expandedNotes.includes(index) ? 'Collapse' : 'Expand'} delivery notes for line ${index + 1}`}
                  aria-expanded={expandedNotes.includes(index)}
                  className="rounded text-text-muted hover:text-text-primary focus-visible:outline-focus"
                  onClick={() => setExpandedNotes((previous) => previous.includes(index)
                    ? previous.filter((i) => i !== index) : [...previous, index])}><ChevronDown className={cn('size-3', expandedNotes.includes(index) && 'rotate-180')} /></button>
              </div>
              {expandedNotes.includes(index) ? <textarea id={`voice-note-${index}`} value={notes[index]} onChange={(event) => {
                const note = event.currentTarget.value;
                setNotes((previous) => previous.map((value, i) => i === index ? note : value));
              }} className="block min-h-16 w-full rounded-md border border-control bg-card px-2 py-1.5 text-xs text-text-primary focus-visible:outline-focus" />
              : <input id={`voice-note-${index}`} value={notes[index]} onChange={(event) => {
                const note = event.currentTarget.value;
                setNotes((previous) => previous.map((value, i) => i === index ? note : value));
              }} className="block h-control w-full rounded-md border border-control bg-card px-2 text-xs text-text-primary focus-visible:outline-focus" />}
            </div>
            <label className="min-w-0 space-y-1 text-xs text-text-muted">Voice
              <select value={voices[index]} onChange={(event) => {
                const voice = event.currentTarget.value;
                setVoices((previous) => previous.map((value, i) => i === index ? voice : value));
              }} className="block h-control w-full rounded-md border border-control bg-card px-2 text-xs text-text-primary">
                {[...new Set(takes[index].map((take) => take.voice))].map((voice) => <option key={voice}>{voice}</option>)}
              </select>
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="secondary" disabled={!notes[index].trim()} onClick={() => generate(index)}>Generate take</Button>
            {newTakes[index] && <span className="text-xs text-text-muted" role="status">{newTakes[index]} ready to audition</span>}
          </div>
          <div ref={(element) => { strips.current[index] = element; }} className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label={`Takes for line ${index + 1}`}>
            {lineTakes[index].map((take, takeIndex) => {
              const chosen = choices[index] === takeIndex;
              return <div key={take.label} className={cn('w-36 shrink-0 space-y-1 rounded-md border bg-card p-2', chosen ? 'border-focus' : 'border-subtle')}>
                <p className="text-xs font-semibold">{take.label}</p>
                <p className="text-[11px] text-text-muted">{take.voice}</p>
                <div className="flex items-center gap-0.5">
                  <IconButton size="icon-sm" label={`Audition ${take.label.toLowerCase()}`} onClick={() => void play('take', takeIndex, index)}><Headphones /></IconButton>
                  {chosen ? <span className="flex items-center gap-1 text-[11px] font-medium"><Check className="size-3" /> Used in read</span>
                    : <Button size="sm" variant="quiet" onClick={() =>
                      setChoices((previous) => previous.map((value, i) => i === index ? takeIndex : value))}>Use take</Button>}

                </div>
              </div>;
            })}
          </div>
        </article>)}
      </div>
    </section> : <Button className="justify-self-start" size="sm" variant="secondary" onClick={() => setOpen(true)}>Open Voice HUD</Button>}
  </div>;
}
