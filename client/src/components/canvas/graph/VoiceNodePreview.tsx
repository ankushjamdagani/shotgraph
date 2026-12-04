import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Play, Square } from 'lucide-react';
import { resolveLineVoiceSettings, selectedLineTake } from '../../../../../server/src/domain/voiceContracts';
import type { FilmProject, VersionNode, VoiceLineCue } from '../../../types';
import { playClip, startAudition, waitForPause } from '../../../services/audioAudition';
import { Button } from '../../ui/button';
import { cn } from '../../ui/cn';
import { VoiceTakeStatus, voiceTakeStatus } from '../hud/VoiceTakeStatus';
import { findSceneScript } from '../hud/ScreenplayNavigation';

const clock = (seconds: number) => {
  const whole = Math.floor(seconds);
  return `${String(Math.floor(whole / 60)).padStart(2, '0')}:${String(whole % 60).padStart(2, '0')}`;
};

function describeLine(line: VoiceLineCue) {
  return line.kind === 'silence' ? 'Pause' : `${line.characterName ?? 'Speaker'}: ${line.text ?? ''}`;
}

export function VoiceNodePreview({ node, project, openVoice, renderCard }: {
  node: VersionNode;
  project: FilmProject;
  openVoice?: (beatId?: string) => void;
  renderCard: (body: ReactNode, footer?: ReactNode) => ReactNode;
}) {
  const controller = node.voiceController;
  const source = controller?.source;
  const scene = source?.mode === 'linked-scene' ? project.nodes[source.sceneNodeId] : undefined;
  const script = findSceneScript(project, scene);
  const screenplay = script?.artifacts.scenes?.find((entry) => entry.id === scene?.artifacts.scriptSceneId);
  const valid = !!screenplay && source?.mode === 'linked-scene' && screenplay.id === source.scriptSceneId && script?.id === source.scriptNodeId;

  let duration = 0;
  const entries = valid && controller ? (controller.lines ?? []).map((line) => {
    const settings = resolveLineVoiceSettings(controller.settings, line, project.assets);
    const state = voiceTakeStatus(line, settings);
    const take = state === 'ready' ? selectedLineTake(line) : undefined;
    const start = duration;
    const pause = line.pauseSec ?? (line.kind === 'silence' ? 1.5 : 0.35);
    duration += (take?.durationSec ?? 0) + pause;
    return { line, take, state, start, pause };
  }) : [];

  const [activeId, setActiveId] = useState<string>();
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [error, setError] = useState('');
  const runRef = useRef<AbortController | undefined>(undefined);
  const strip = useRef<HTMLDivElement>(null);
  const playbackKey = JSON.stringify(entries.map(({ line, take, pause }) => [line.id, take?.id, pause]));
  useEffect(() => () => runRef.current?.abort(), [playbackKey]);
  useEffect(() => {
    if (!activeId) return;
    const track = strip.current;
    const button = track?.querySelector<HTMLElement>(`[data-voice-line="${CSS.escape(activeId)}"]`);
    if (!track || !button) return;
    const top = button.offsetTop;
    const bottom = top + button.offsetHeight;
    if (top < track.scrollTop) track.scrollTop = top;
    else if (bottom > track.scrollTop + track.clientHeight) track.scrollTop = bottom - track.clientHeight;
  }, [activeId]);

  const ready = entries.filter((entry) => entry.state === 'ready');
  const skipped = entries.filter(({ state }) => state !== 'ready' && state !== 'pause').length;

  const play = async (startId?: string) => {
    const startIndex = startId ? entries.findIndex((entry) => entry.line.id === startId) : 0;
    if (startIndex < 0) return;
    const queue = entries.slice(startIndex);
    if (!queue.some((entry) => entry.take)) return;
    const run = startAudition();
    runRef.current = run;
    setPlaying(true);
    setError('');
    try {
      for (const entry of queue) {
        if (run.signal.aborted) break;
        setActiveId(entry.line.id);
        setPosition(entry.start);
        if (entry.take) {
          const url = `/api/projects/${project.id}/media/${entry.take.audioUrl.split('/').map(encodeURIComponent).join('/')}`;
          await playClip(url, run.signal, (time) => {
            if (!run.signal.aborted) setPosition(entry.start + time);
          });
        }
        if (run.signal.aborted) break;
        setPosition(entry.start + (entry.take?.durationSec ?? 0));
        await waitForPause(entry.pause, run.signal);
        if (!run.signal.aborted) setPosition(entry.start + (entry.take?.durationSec ?? 0) + entry.pause);
      }
    } catch {
      if (!run.signal.aborted) setError('A take could not be played. Check the take in the Voice HUD.');
    } finally {
      if (runRef.current === run) {
        setPlaying(false);
        setActiveId(undefined);
      }
    }
  };

  const body = <section aria-label="Voice audition" data-testid="voice-node-preview"
    className="nodrag nopan nowheel mt-2 space-y-2.5 border-t border-subtle pt-2.5"
    onClick={(event) => event.stopPropagation()}>
    {entries.length > 0 ? <>
      <div ref={strip} role="group" aria-label="Lines in screenplay order" className="relative max-h-48 space-y-0.5 overflow-y-auto">
        {entries.map(({ line, state }) => {
          return <button key={line.id} type="button" data-voice-line={line.id}
            aria-current={activeId === line.id ? 'true' : undefined}
            aria-label={`${state === 'ready' ? 'Play from' : state === 'pause' ? 'Pause' : 'Open'} ${describeLine(line)}${state === 'ready' || state === 'pause' ? '' : ` (${state === 'choose' ? 'take to choose' : state})`}`}
            disabled={state === 'pause' || (state !== 'ready' && !openVoice)}
            className={cn('grid w-full grid-cols-[1rem_4.5rem_minmax(0,1fr)] gap-1.5 rounded px-1.5 py-1 text-left text-xs focus-visible:outline focus-visible:outline-focus',
              activeId === line.id ? 'bg-hover' : 'hover:bg-hover')}
            onClick={() => {
              if (state === 'ready') void play(line.id);
              else { runRef.current?.abort(); openVoice?.(line.elementId); }
            }}>
            <VoiceTakeStatus state={state} />
            <span className="truncate font-semibold text-text-muted">{line.kind === 'silence' ? 'Pause' : line.characterName ?? 'Speaker'}</span>
            <span className={activeId === line.id ? 'text-cyan-600 dark:text-cyan-300' : 'text-text-primary'}>{line.text}
            </span>
          </button>;
        })}
      </div>
      {skipped > 0 && ready.length > 0 && <p className="text-[11px] text-text-muted">Scene playback skips {skipped} {skipped === 1 ? 'line' : 'lines'}.</p>}
      {error && <p role="alert" className="text-xs text-text-primary">{error}</p>}
    </> : <p className="text-xs text-text-muted">{valid ? 'This scene has no spoken lines.' : 'The linked screenplay scene is unavailable.'}</p>}
  </section>;

  const elapsed = Math.min(position, duration);
  const progress = duration > 0 ? elapsed / duration : 0;
  const footer = ready.length > 0 ? (
    <div aria-label="Voice playback" role="group" className="nodrag nopan flex items-center justify-between gap-2"
      onClick={(event) => event.stopPropagation()}>
      <div role="progressbar" aria-label="Scene playback progress" aria-valuenow={Math.round(progress * 100)}
        aria-valuetext={`${clock(elapsed)} of ${clock(duration)}`}
        className="pointer-events-none absolute inset-x-0 -top-px h-0.5 overflow-hidden bg-white/10">
        <div className="h-full bg-cyan-400" style={{ width: `${progress * 100}%` }} />
      </div>
      <span className="text-[11px] tabular-nums text-text-muted">{clock(elapsed)} / {clock(duration)}</span>
      {playing ? <Button size="sm" variant="secondary" onClick={() => runRef.current?.abort()}>
        <Square aria-hidden="true" /> Stop playback
      </Button> : <Button size="sm" variant="secondary" onClick={() => void play()}>
        <Play aria-hidden="true" /> Play scene
      </Button>}
    </div>
  ) : undefined;
  return renderCard(body, footer);
}
