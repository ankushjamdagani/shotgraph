import { activeChildren, voiceForScreenplayScene } from '../../../utils/screenplayScenes';
import { useEffect, useRef, useState } from 'react';
import type { ScreenplayScene } from '../../../../../server/src/domain/screenplay';
import { isCurrentLineTake, resolveLineVoiceSettings, selectedLineTake } from '../../../../../server/src/domain/voiceContracts';
import type { FilmProject, VersionNode } from '../../../types';
import { apiJson } from '../../../services/api';
import { playClip, startAudition, waitForPause } from '../../../services/audioAudition';
import { Button } from '../../ui/button';

interface Props {
  project: FilmProject;
  scenes: ScreenplayScene[];
  scriptId: string;
  castScenes?: ScreenplayScene[];
  voice?: VersionNode;
}

function speak(text: string, voice: SpeechSynthesisVoice, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) return resolve();
    const line = new SpeechSynthesisUtterance(text);
    line.voice = voice;
    const finish = (error?: Error) => {
      signal.removeEventListener('abort', stop);
      if (error) reject(error);
      else resolve();
    };
    const stop = () => { window.speechSynthesis.cancel(); finish(); };
    line.onend = () => finish();
    line.onerror = () => finish(signal.aborted ? undefined : new Error('Device speech playback failed.'));
    signal.addEventListener('abort', stop, { once: true });
    window.speechSynthesis.speak(line);
  });
}

export function TableReadControls({ project, scenes, castScenes = scenes, scriptId, voice }: Props) {
  const [readActions, setReadActions] = useState(false);
  const [mode, setMode] = useState<'draft' | 'cast'>();
  const [status, setStatus] = useState('');
  const [gaps, setGaps] = useState<string[]>([]);
  const current = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => current.current?.abort(), []);

  const sceneVoice = (scene: ScreenplayScene) => {
    if (voice) return voice.voiceController;
    const owner = activeChildren(project, scriptId, 'scene').find((node) => node.artifacts.scriptSceneId === scene.id);
    return voiceForScreenplayScene(project, owner?.id, scene.id)?.voiceController;
  };

  const hasPlayableTake = castScenes.some((scene) => {
    const controller = sceneVoice(scene);
    return controller?.lines?.some((line) => line.kind === 'dialogue' &&
      isCurrentLineTake(line, resolveLineVoiceSettings(controller.settings, line, project.assets)));
  });

  const play = async (next: 'draft' | 'cast') => {
    const voices = next === 'draft' ? window.speechSynthesis?.getVoices() ?? [] : [];
    if (next === 'draft' && voices.length === 0) {
      setStatus('Draft Read is unavailable. This device has no speech voices available.');
      return;
    }
    const run = startAudition();
    current.current = run;
    setMode(next);
    setGaps([]);
    const assignments = new Map<string, SpeechSynthesisVoice>();
    const media = (url: string) => `/api/projects/${project.id}/media/${url}`;
    try {
      for (const scene of (next === 'cast' ? castScenes : scenes)) {
        const controller = sceneVoice(scene);
        if (next === 'cast' && !controller && scene.elements.some((element) => element.kind === 'dialogue')) {
          setGaps((previous) => [...previous, `${scene.slugline} · Voice unprepared`]);
        }
        for (const element of scene.elements) {
          if (run.signal.aborted) return;
          const line = controller?.lines?.find((entry) => entry.elementId === element.id);
          if (element.kind === 'silence') {
            await waitForPause(line?.pauseSec ?? 1.5, run.signal);
          } else if (element.kind === 'dialogue') {
            setStatus(`${scene.slugline} · ${element.speaker}`);
            if (next === 'draft') {
              const key = element.speaker.trim().toLowerCase();
              if (!assignments.has(key)) assignments.set(key, voices[assignments.size % voices.length]);
              await speak(element.line, assignments.get(key)!, run.signal);
            } else if (controller) {
              const take = line && selectedLineTake(line);
              if (line && controller && take && isCurrentLineTake(line, resolveLineVoiceSettings(controller.settings, line, project.assets), take)) {
                await playClip(media(take.audioUrl), run.signal);
              } else {
                setGaps((previous) => [...previous, `${scene.slugline} · ${element.speaker}: ${take ? 'Outdated' : 'Missing'} · ${element.line}`]);
              }
            }
            await waitForPause(line?.pauseSec ?? 0.35, run.signal);
          } else if (readActions && element.kind === 'action' && element.description.trim()) {
            setStatus(`${scene.slugline} · Action`);
            if (next === 'draft') await speak(element.description, voices.at(-1)!, run.signal);
            else {
              try {
                const result = await apiJson<{ audioUrl: string }>(`/api/projects/${project.id}/voice/rehearsal`, {
                  method: 'POST', errorToast: false, headers: { 'Content-Type': 'application/json' }, signal: run.signal,
                  body: JSON.stringify({ scriptId, sceneId: scene.id, elementId: element.id }),
                });
                await playClip(media(result.audioUrl), run.signal);
              } catch {
                if (!run.signal.aborted) setGaps((previous) => [...previous, `${scene.slugline} · Action reader unavailable`]);
              }
            }
          }
        }
      }
      if (!run.signal.aborted) setStatus('Read complete');
    } catch (error) {
      if (!run.signal.aborted) setStatus(error instanceof Error ? error.message : 'Playback failed.');
    } finally {
      if (current.current === run) {
        setMode(undefined);
        if (run.signal.aborted) setStatus('Read stopped');
      }
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {mode ? <Button size="sm" onClick={() => current.current?.abort()}>{voice ? 'Stop playback' : mode === 'draft' ? 'Stop Draft Read' : 'Stop Cast Read'}</Button> : <>
          {!voice && <Button size="sm" variant="secondary" disabled={!scenes.length}
            onClick={() => void play('draft')}>Draft Read</Button>}
          <Button size="sm" variant="secondary" disabled={voice ? !hasPlayableTake : !castScenes.some((scene) => sceneVoice(scene)?.lines?.some((line) => line.takes.length))}
            onClick={() => void play('cast')}>{voice ? 'Play' : 'Cast Read'}</Button>
        </>}
        <label className="flex items-center gap-1 text-xs">
          <input type="checkbox" checked={readActions} disabled={!!mode} onChange={(event) => setReadActions(event.target.checked)} />
          {voice ? 'Include action narration' : 'Read action'}
        </label>
      </div>
      {status && <p role="status" className="text-xs text-text-muted">{status}</p>}
      {gaps.length > 0 && <ul className="max-h-24 overflow-auto text-xs text-text-muted">
        {gaps.map((gap, index) => <li key={index}>{gap}</li>)}
      </ul>}
    </div>
  );
}
