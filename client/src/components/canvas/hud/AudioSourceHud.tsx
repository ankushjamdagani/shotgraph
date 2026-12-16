import { useEffect, useRef, useState } from 'react';
import { playClip, startAudition } from '../../../services/audioAudition';
import { toast } from '../../../services/toastService';
import type { FilmProject, VersionNode } from '../../../types';
import { Button } from '../../ui/button';

/** A timeline audio source (a placed take or an imported file): audition only. */
export function AudioSourceHud({ node, project }: { node: VersionNode; project: FilmProject }) {
  const audioUrl = node.artifacts.audioUrl;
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
      if (audioUrl) await playClip(`/api/projects/${project.id}/media/${audioUrl}`, run.signal);
    } catch {
      if (!run.signal.aborted) toast.error('Could not play this audio source.');
    } finally {
      if (audition.current === run) setPlaying(false);
    }
  };
  return <section className="flex h-full min-h-0 w-full flex-col space-y-3 bg-surface p-4">
    <div className="flex items-center justify-between gap-2">
      <p className="text-sm font-medium">{node.title}</p>
    </div>
    <div>
      <Button size="sm" variant="secondary" onClick={() => void play()}>{playing ? 'Stop audition' : 'Audition audio'}</Button>
    </div>
  </section>;
}
