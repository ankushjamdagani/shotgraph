import React, { useState } from 'react';
import { AudioLines, Loader2, Volume2 } from 'lucide-react';
import { apiJson, projectRevision } from '../../../services/api';
import { toast } from '../../../services/toastService';
import type { FilmProject, VersionNode } from '../../../types';
import { Button } from '../../ui/button';

interface SceneAudioTabProps {
  node: VersionNode;
  project: FilmProject;
  hasScreenplayBinding: boolean;
  onUpdateProject: (updated: FilmProject) => void;
  onFocusNode?: (nodeId: string) => void;
}

export const SceneAudioTab: React.FC<SceneAudioTabProps> = ({
  node,
  project,
  hasScreenplayBinding,
  onUpdateProject,
  onFocusNode,
}) => {
  const [creating, setCreating] = useState<'voice' | 'sound' | null>(null);
  const nodes = Object.values(project.nodes);
  const voice = nodes.find(
    (entry) =>
      entry.stage === 'voice' &&
      entry.voiceController?.source.mode === 'linked-scene' &&
      entry.voiceController.source.sceneNodeId === node.id,
  );
  const sound = nodes.find(
    (entry) => entry.stage === 'sound' && entry.audioSpec?.sceneNodeId === node.id,
  );

  const openAudio = async (kind: 'voice' | 'sound', existing?: VersionNode) => {
    if (existing) {
      onFocusNode?.(existing.id);
      return;
    }

    setCreating(kind);
    try {
      const endpoint = kind === 'voice' ? 'voice-nodes/scene' : 'sound-nodes';
      const result = await apiJson<{ node: VersionNode; project: FilmProject }>(
        `/api/projects/${project.id}/${endpoint}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            revision: projectRevision(project.id) || project.revision || 0,
            sceneNodeId: node.id,
          }),
        },
      );
      onUpdateProject(result.project);
      onFocusNode?.(result.node.id);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : `Could not create Scene ${kind}.`);
    } finally {
      setCreating(null);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3 rounded-xl border border-subtle bg-card p-3">
        <div className="flex items-center gap-2">
          <AudioLines aria-hidden="true" className="size-4 text-text-muted" />
          <div>
            <p className="text-xs font-semibold">Voice</p>
            {!voice && !hasScreenplayBinding && (
              <p className="text-[11px] text-text-muted">Apply a screenplay scene binding to create Voice.</p>
            )}
          </div>
        </div>
        <Button
          size="sm"
          variant="secondary"
          disabled={creating !== null || (!voice && !hasScreenplayBinding) || (!!voice && !onFocusNode)}
          onClick={() => void openAudio('voice', voice)}
        >
          {creating === 'voice' && <Loader2 aria-hidden="true" className="size-3 animate-spin" />}
          {voice ? 'Open Voice' : 'Create Voice'}
        </Button>
      </div>
      <div className="flex items-center justify-between gap-3 rounded-xl border border-subtle bg-card p-3">
        <div className="flex items-center gap-2">
          <Volume2 aria-hidden="true" className="size-4 text-text-muted" />
          <p className="text-xs font-semibold">Sound</p>
        </div>
        <Button
          size="sm"
          variant="secondary"
          disabled={creating !== null || (!!sound && !onFocusNode)}
          onClick={() => void openAudio('sound', sound)}
        >
          {creating === 'sound' && <Loader2 aria-hidden="true" className="size-3 animate-spin" />}
          {sound ? 'Open Sound' : 'Create Sound'}
        </Button>
      </div>
    </div>
  );
};
