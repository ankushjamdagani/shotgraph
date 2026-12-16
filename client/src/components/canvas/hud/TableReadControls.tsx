import { useEffect, useRef, useState } from 'react';
import { Loader2, Play, Square } from 'lucide-react';
import type { TableReadPlaylistItem } from '../../../../../server/src/services/voiceGenerationService';
import { apiJson, projectRevision } from '../../../services/api';
import { playClip, startAudition, waitForPause } from '../../../services/audioAudition';
import { toast } from '../../../services/toastService';
import type { FilmProject } from '../../../types';
import { parseVoiceModelId, type AiActionState } from '../../ai/useAiAction';
import { Button } from '../../ui/button';

export type TableReadStep =
  | { kind: 'dialogue'; elementId: string; audioUrl: string; gapAfterSec: number }
  | { kind: 'pause'; elementId: string; pauseSec: number };

export function buildTableReadSteps(
  playlist: readonly TableReadPlaylistItem[],
): TableReadStep[] {
  const steps: TableReadStep[] = [];
  for (const item of playlist) {
    if (item.kind === 'dialogue' && item.audioUrl) {
      steps.push({
        kind: 'dialogue',
        elementId: item.elementId,
        audioUrl: item.audioUrl,
        gapAfterSec: 0.4,
      });
    } else if (item.kind === 'action' || item.kind === 'silence') {
      steps.push({
        kind: 'pause',
        elementId: item.elementId,
        pauseSec: item.pauseSec,
      });
    }
  }
  return steps;
}

interface Props {
  project: FilmProject;
  scriptId: string;
  sceneId?: string;
  scenesCount?: number;
  disabled?: boolean;
  voiceAction?: AiActionState;
  onUpdateProject: (updated: FilmProject) => void;
  onActiveLineChange?: (elementId: string | undefined) => void;
}

export function TableReadControls({
  project,
  scriptId,
  sceneId,
  scenesCount = 1,
  disabled,
  voiceAction,
  onUpdateProject,
  onActiveLineChange,
}: Props) {
  const [phase, setPhase] = useState<'idle' | 'generating' | 'playing'>('idle');
  const current = useRef<AbortController | undefined>(undefined);

  useEffect(() => () => current.current?.abort(), []);

  const refreshAuthoritativeProject = async () => {
    try {
      const fresh = await apiJson<FilmProject>(`/api/projects/${project.id}`, {
        errorToast: false,
      });
      if (fresh?.id === project.id) onUpdateProject(fresh);
    } catch {
      // Ignore refresh failure if project is unavailable
    }
  };

  const handleStop = () => {
    const wasGenerating = phase === 'generating';
    current.current?.abort();
    onActiveLineChange?.(undefined);
    setPhase('idle');
    if (wasGenerating) {
      void refreshAuthoritativeProject();
    }
  };

  const handleRead = async (wholeScript = false) => {
    if (phase !== 'idle' || disabled) return;
    const run = startAudition();
    current.current = run;
    setPhase('generating');

    try {
      const voiceModel = parseVoiceModelId(voiceAction?.model?.id);
      const res = await apiJson<{
        playlist: TableReadPlaylistItem[];
        project: FilmProject;
      }>(`/api/projects/${project.id}/scripts/${scriptId}/read`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: run.signal,
        body: JSON.stringify({
          revision: projectRevision(project.id) || project.revision || 0,
          ...(!wholeScript && sceneId ? { sceneId } : {}),
          ...(voiceModel ?? {}),
        }),
      });
      if (run.signal.aborted) {
        await refreshAuthoritativeProject();
        return;
      }
      onUpdateProject(res.project);

      const steps = buildTableReadSteps(res.playlist ?? []);
      if (steps.length === 0) {
        setPhase('idle');
        return;
      }

      setPhase('playing');
      for (const step of steps) {
        if (run.signal.aborted) break;
        if (step.kind === 'dialogue') {
          onActiveLineChange?.(step.elementId);
          const mediaUrl = `/api/projects/${project.id}/media/${step.audioUrl
            .split('/')
            .map(encodeURIComponent)
            .join('/')}`;
          await playClip(mediaUrl, run.signal);
          if (run.signal.aborted) break;
          await waitForPause(step.gapAfterSec, run.signal);
        } else {
          await waitForPause(step.pauseSec, run.signal);
        }
      }
    } catch (error) {
      await refreshAuthoritativeProject();
      if (!run.signal.aborted) {
        toast.error(error instanceof Error ? error.message : 'Table read failed.');
      }
    } finally {
      if (current.current === run) {
        onActiveLineChange?.(undefined);
        setPhase('idle');
      }
    }
  };

  if (phase !== 'idle') {
    return (
      <Button
        type="button"
        size="sm"
        variant="secondary"
        onClick={handleStop}
        title={phase === 'generating' ? 'Stop preparing read' : 'Stop table read'}
      >
        {phase === 'generating' ? (
          <Loader2 className="size-3 animate-spin" />
        ) : (
          <Square className="size-3" />
        )}
        <span>Stop</span>
      </Button>
    );
  }

  return (
    <div className="flex items-center gap-1">
      <Button
        type="button"
        size="sm"
        variant="secondary"
        disabled={disabled}
        onClick={() => void handleRead(false)}
        title={sceneId ? 'Generate missing lines and read current scene' : 'Generate missing lines and read script'}
      >
        <Play className="size-3" />
        <span>Read</span>
      </Button>
      {scenesCount > 1 && (
        <Button
          type="button"
          size="sm"
          variant="quiet"
          disabled={disabled}
          onClick={() => void handleRead(true)}
          title="Generate missing lines and read entire script"
        >
          <span>All</span>
        </Button>
      )}
    </div>
  );
}
