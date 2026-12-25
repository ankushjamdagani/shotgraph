import { useId, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { Loader2, Play, Square, TriangleAlert } from 'lucide-react';
import { resolveActiveSoundTake } from '../../../../server/src/domain/audio';
import type { ScriptBeat, ScriptDialogueBeat } from '../../../../server/src/domain/screenplay';
import { LINE_GAP_SEC } from '../../services/readAloud';
import { AiModelMenu } from '../ai/AiActionButton';
import type { AiActionState } from '../ai/useAiAction';
import { MusicLibraryDialog } from '../canvas/hud/MusicLibraryDialog';
import { cn } from '../ui/cn';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { saysOldCue, soundMix } from './sceneRead';
import { ROUGH_SOUND_COST, type SoundCost } from './soundCost';
import type { ScriptSound } from './useScriptSound';

type ScriptCueBeat = Extract<ScriptBeat, { kind: 'cue' }>;

/** Leaving the line being written would move the button away from under the click. */
const keepFocus = (event: MouseEvent) => event.preventDefault();
export const SOUND_BUTTON =
  'flex h-[22px] shrink-0 items-center gap-1 whitespace-nowrap rounded px-1 font-sans text-xs text-text-secondary transition-colors duration-fast hover:bg-hover hover:text-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-50 motion-reduce:transition-none [&_svg]:size-3 [&_svg]:shrink-0';
const LINK = 'shrink-0 rounded font-medium underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-50';

export const Making = () => (
  <span role="status" className="flex h-[22px] items-center gap-1 px-1 font-sans text-xs text-text-muted">
    <Loader2 aria-hidden="true" className="size-3 animate-spin motion-reduce:animate-none" />Making
  </span>
);

export function PlaySound({ name, seconds, playing, onPlay, onStop }: {
  name: string; seconds: number; playing: boolean; onPlay: () => void; onStop: () => void;
}) {
  return (
    <button type="button" className={SOUND_BUTTON} onMouseDown={keepFocus} onClick={playing ? onStop : onPlay}
      aria-label={playing ? `Stop the ${name}` : `Play the ${name}, ${seconds.toFixed(1)} seconds`}>
      {playing ? <Square aria-hidden="true" /> : <Play aria-hidden="true" />}
      <span className="tabular-nums">{seconds.toFixed(1)}s</span>
    </button>
  );
}

/** The cost of a press. A warning has a sign, so colour is not all that tells it. */
export function CostNote({ id, cost }: { id: string; cost: SoundCost }) {
  return (
    <span id={id} className={cn('min-w-0 break-words font-sans text-xs', cost.warns ? 'font-medium text-warning' : 'text-text-muted')}>
      {cost.warns && <TriangleAlert aria-hidden="true" className="mr-1 inline size-3 align-[-1px]" />}
      {cost.text}
    </span>
  );
}

/** One press makes it, so what it costs stands beside it. `models` lets a line without its own voice change the engine. */
export function GenerateSound({ label, cost, models, onMake }: {
  label: string; cost: SoundCost; models?: AiActionState; onMake: () => void;
}) {
  const note = useId();
  const [choosing, setChoosing] = useState(false);
  return (
    <>
      <button type="button" className={cn(LINK, 'text-text-primary')} aria-describedby={note} disabled={Boolean(cost.unavailable)}
        onMouseDown={keepFocus} onClick={onMake}>
        {label}
      </button>
      <CostNote id={note} cost={cost} />
      {models && cost.follows && (
        <AiModelMenu action={models} open={choosing} onOpenChange={setChoosing}>
          <button type="button" className={cn(LINK, 'text-text-muted')} aria-label="Change voice model">Change</button>
        </AiModelMenu>
      )}
    </>
  );
}

/** The row under a line or cue. It wraps, so the note drops below its button where the page is narrow. */
export const SoundRow = ({ className, children }: { className?: string; children: ReactNode }) => (
  <div className={cn('flex min-h-[22px] flex-wrap items-center gap-x-2 gap-y-0.5 px-1 font-sans text-xs', className)}>{children}</div>
);

/** Beside a line's type: the voice it has. */
export function LineVoiceControl({ beat, sound }: { beat: ScriptDialogueBeat; sound: ScriptSound }) {
  const voice = sound.voiceOf(beat);
  if (voice.kind === 'make') return null;
  const { take } = voice;
  return (
    <PlaySound name="voice" seconds={take.durationSec} playing={sound.sounding?.id === beat.id && !sound.sounding.reading}
      onStop={sound.stop}
      onPlay={() => void sound.play([{ kind: 'dialogue', elementId: beat.id, audioUrl: take.audioUrl, gapAfterSec: LINE_GAP_SEC }], false)} />
  );
}

/** Under a line without a voice, or with one that no longer fits it. */
export function LineVoiceRow({ beat, sound }: { beat: ScriptDialogueBeat; sound: ScriptSound }) {
  const className = 'ml-[10%] sm:ml-[17%]';
  if (sound.making.has(beat.id)) return <SoundRow className={className}><Making /></SoundRow>;
  if (!beat.line.trim()) return null;
  const voice = sound.voiceOf(beat);
  const make = (label: string) => (
    <GenerateSound label={label} cost={sound.costOf(beat)} models={sound.action} onMake={() => void sound.makeVoice(beat)} />
  );
  if (voice.kind === 'make') return <SoundRow className={cn(className, 'quiet-line-tool')}>{make('Make voice')}</SoundRow>;
  if (!voice.old) return null;
  const { fits } = voice;
  return (
    <SoundRow className={className}>
      <span className="text-text-secondary">
        {voice.old === 'words' ? 'The voice still says the old words.' : 'The voice is from before who speaks, or how, was changed.'}
      </span>
      {fits
        ? <button type="button" className={LINK} onMouseDown={keepFocus} onClick={() => void sound.useTake(beat.id, fits)}>Use the take that fits</button>
        : make('Make again')}
    </SoundRow>
  );
}

type SoundCue = ScriptCueBeat & { cueType: 'sound' | 'music' };
/** Titles and visual effects make no sound. */
export const isSoundCue = (beat: ScriptBeat): beat is SoundCue =>
  beat.kind === 'cue' && (beat.cueType === 'sound' || beat.cueType === 'music');

export function CueSoundControl({ beat, sound }: { beat: SoundCue; sound: ScriptSound }) {
  const [library, setLibrary] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const ids = useId();
  const item = sound.itemOf(beat);
  const take = resolveActiveSoundTake(item?.spec);
  if (sound.making.has(beat.id)) return <Making />;
  if (item && take) {
    const mix = soundMix(item.spec, take);
    return (
      <PlaySound name="sound" seconds={(mix.trimEndSec ?? take.durationSec) - (mix.trimStartSec ?? 0)}
        playing={sound.sounding?.id === beat.id && !sound.sounding.reading} onStop={sound.stop}
        onPlay={() => void sound.play([{ kind: 'sound', elementId: beat.id, audioUrl: take.audioUrl, mix }], false)} />
    );
  }
  const music = (item?.spec.role ?? beat.cueType) === 'music';
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger className={cn(SOUND_BUTTON, 'quiet-line-tool')} disabled={!beat.description.trim()}>Add sound</DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {music
            ? <DropdownMenuItem onSelect={() => setLibrary(true)}>From the music library</DropdownMenuItem>
            : (
              <DropdownMenuItem className="flex-col items-start gap-0.5" aria-labelledby={`${ids}-make`} aria-describedby={`${ids}-cost`}
                onSelect={() => void sound.addSound(beat, { kind: 'words', prompt: beat.description })}>
                <span id={`${ids}-make`}>Make a sound from these words</span>
                <CostNote id={`${ids}-cost`} cost={ROUGH_SOUND_COST} />
              </DropdownMenuItem>
            )}
          <DropdownMenuItem onSelect={() => file.current?.click()}>From a file</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <input ref={file} type="file" accept="audio/*" className="hidden" aria-label="Sound file" onChange={(event) => {
        const chosen = event.target.files?.[0];
        event.target.value = '';
        if (chosen) void sound.addSound(beat, { kind: 'file', file: chosen });
      }} />
      <MusicLibraryDialog disabled={false} open={library} onOpenChange={setLibrary} useLabel="Use for this cue"
        onUse={async (musicTrackId) => { await sound.addSound(beat, { kind: 'track', musicTrackId }); }} />
    </>
  );
}

/** Under a cue whose rough sound was made from other words. */
export function OldCueSound({ beat, sound }: { beat: SoundCue; sound: ScriptSound }) {
  const item = sound.itemOf(beat);
  const take = resolveActiveSoundTake(item?.spec);
  if (!item || !take || !beat.description.trim() || sound.making.has(beat.id) || !saysOldCue(take, item, beat.description)) return null;
  return (
    <SoundRow className="justify-end">
      <span className="text-text-secondary">The sound was made from the old words.</span>
      <GenerateSound label="Make again" cost={ROUGH_SOUND_COST}
        onMake={() => void sound.addSound(beat, { kind: 'words', prompt: beat.description })} />
    </SoundRow>
  );
}
