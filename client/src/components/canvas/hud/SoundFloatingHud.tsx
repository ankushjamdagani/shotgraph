import React from 'react';
import { Film, Volume2, X } from 'lucide-react';
import { apiJson, projectRevision } from '../../../services/api';
import { toast } from '../../../services/toastService';
import type { FilmProject, VersionNode } from '../../../types';
import { Badge } from '../../ui/badge';
import { Button, IconButton } from '../../ui/button';

export interface SoundFloatingHudProps {
  node: VersionNode;
  project: FilmProject;
  onUpdateProject: (updated: FilmProject) => void;
  onClose: () => void;
}

export const SoundFloatingHud: React.FC<SoundFloatingHudProps> = ({
  node,
  project,
  onUpdateProject,
  onClose,
}) => {
  const audioRel = node.artifacts?.audioUrl;
  const audioSrc = audioRel ? `/api/projects/${project.id}/media/${audioRel}` : undefined;
  const durationSec = Number(node.artifacts?.metadata?.durationSec ?? node.voiceTake?.durationSec ?? 0);
  const waveform: number[] = Array.isArray(node.artifacts?.metadata?.waveform)
    ? node.artifacts.metadata.waveform
    : [];
  const activeVideoCut = project.activeWorkingCutId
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
      className="w-[380px] max-w-[calc(100vw-2rem)] rounded-2xl border border-subtle bg-surface p-4 text-text-primary shadow-dialog space-y-3 z-40"
    >
      <div className="sticky top-0 z-20 -mx-4 -mt-4 flex items-center justify-between gap-2 rounded-t-2xl border-b border-subtle bg-surface/95 px-4 pt-3.5 pb-2.5 backdrop-blur-xl">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-md border border-subtle bg-card text-text-primary">
            <Volume2 className="size-3.5" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{node.title}</p>
            <p className="font-mono text-[11px] text-text-muted">
              {node.type === 'source.voice' ? 'Immutable Voice Take' : 'Audio Source'}
              {durationSec > 0 ? ` · ${durationSec.toFixed(2)}s` : ''}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <Badge>{node.type === 'source.voice' ? 'Take' : 'Sound'}</Badge>
          <IconButton label="Close audio HUD" size="icon-sm" variant="quiet" onClick={onClose}>
            <X className="size-3.5" />
          </IconButton>
        </div>
      </div>

      {waveform.length > 0 && (
        <div
          aria-hidden="true"
          className="flex h-10 items-end gap-[2px] rounded-xl border border-subtle bg-card px-2.5 py-2"
        >
          {waveform.slice(0, 64).map((peak, index) => (
            <span
              key={index}
              className="flex-1 rounded-sm bg-text-muted/60"
              style={{ height: `${Math.max(12, Math.min(100, Math.round(peak * 100)))}%` }}
            />
          ))}
        </div>
      )}

      {audioSrc ? (
        <audio controls src={audioSrc} className="w-full h-9" />
      ) : (
        <p className="rounded-xl border border-subtle bg-card p-3 text-xs text-text-muted">
          No audio file attached yet. Import audio in the timeline workspace or connect an audio source.
        </p>
      )}

      <div className="flex justify-end">
        <Button
          size="sm"
          variant="secondary"
          disabled={!audioSrc || !activeVideoCut}
          onClick={() => void handlePlaceInTimeline()}
        >
          <Film className="size-3" />
          <span>Add to timeline</span>
        </Button>
      </div>
    </div>
  );
};
