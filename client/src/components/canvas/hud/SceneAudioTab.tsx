import React, { useMemo, useState } from 'react';
import { AudioLines, ExternalLink, Loader2, Plus, Sparkles, Volume2 } from 'lucide-react';
import type { ScreenplayScene } from '../../../../../server/src/domain/screenplay';
import { apiJson, projectRevision } from '../../../services/api';
import { toast } from '../../../services/toastService';
import type { FilmProject, SoundRole, VersionNode } from '../../../types';
import { Badge } from '../../ui/badge';
import { Button } from '../../ui/button';

interface SceneAudioTabProps {
  node: VersionNode;
  project: FilmProject;
  scriptScene?: ScreenplayScene;
  onUpdateProject: (updated: FilmProject) => void;
  onFocusNode?: (nodeId: string) => void;
}

export const SceneAudioTab: React.FC<SceneAudioTabProps> = ({
  node,
  project,
  scriptScene,
  onUpdateProject,
  onFocusNode,
}) => {
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const sceneVoiceNode = useMemo(
    () =>
      Object.values(project.nodes).find(
        (n) =>
          n.stage === 'voice' &&
          n.voiceController?.source.mode === 'linked-scene' &&
          n.voiceController.source.sceneNodeId === node.id,
      ),
    [project.nodes, node.id],
  );

  const sceneSoundNodes = useMemo(
    () =>
      Object.values(project.nodes).filter(
        (n) =>
          n.stage === 'sound' &&
          (n.audioSpec?.sceneNodeId === node.id ||
            (node.sceneId && n.sceneId === node.sceneId)),
      ),
    [project.nodes, node.id, node.sceneId],
  );

  const scriptCues = useMemo(() => {
    const elements = scriptScene?.elements ?? [];
    return elements.filter((el: any) => el.kind === 'cue');
  }, [scriptScene]);

  const handleCreateOrSyncVoice = async () => {
    setBusyKey('voice');
    try {
      const res = await apiJson<{ project: FilmProject; created: boolean }>(
        `/api/projects/${project.id}/voice-nodes/scene`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            revision: projectRevision(project.id) || project.revision || 0,
            sceneNodeId: node.id,
          }),
        },
      );
      onUpdateProject(res.project);
      toast.success(res.created ? 'Created Scene Voice node on canvas' : 'Synced Scene Voice lines');
    } catch (err: any) {
      toast.error(err?.message ?? 'Failed to open Scene Voice');
    } finally {
      setBusyKey(null);
    }
  };

  const handleCreateSound = async (opts: {
    key: string;
    title: string;
    role: SoundRole;
    prompt?: string;
    linkedCueId?: string;
  }) => {
    setBusyKey(opts.key);
    try {
      const res = await apiJson<{ project: FilmProject }>(
        `/api/projects/${project.id}/sound-nodes`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            revision: projectRevision(project.id) || project.revision || 0,
            title: opts.title,
            role: opts.role,
            prompt: opts.prompt,
            sceneNodeId: node.id,
            linkedCueId: opts.linkedCueId,
          }),
        },
      );
      onUpdateProject(res.project);
      toast.success(`Created sound node: ${opts.title}`);
    } catch (err: any) {
      toast.error(err?.message ?? 'Failed to create sound node');
    } finally {
      setBusyKey(null);
    }
  };

  const dialogueCount = (scriptScene?.elements ?? []).filter(
    (el: any) => el.kind === 'dialogue',
  ).length;
  const readyLines =
    sceneVoiceNode?.voiceController?.lines?.filter(
      (l) => l.kind === 'dialogue' && l.takes.length > 0,
    ).length ?? 0;

  return (
    <div className="space-y-4">
      {/* Scene Voice */}
      <div className="rounded-xl border border-subtle bg-card p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AudioLines className="size-4 text-text-muted" />
            <div>
              <p className="text-xs font-semibold text-text-primary">Scene Dialogue & Table-Read</p>
              <p className="text-[11px] text-text-muted">
                {sceneVoiceNode
                  ? `${readyLines}/${dialogueCount} dialogue lines ready`
                  : `${dialogueCount} dialogue line${dialogueCount === 1 ? '' : 's'} in Script`}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {sceneVoiceNode && onFocusNode && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => onFocusNode(sceneVoiceNode.id)}
              >
                <ExternalLink className="size-3" />
                <span>Open</span>
              </Button>
            )}
            <Button
              size="sm"
              variant="secondary"
              disabled={busyKey !== null}
              onClick={() => void handleCreateOrSyncVoice()}
            >
              {busyKey === 'voice' ? (
                <Loader2 className="size-3 animate-spin" />
              ) : (
                <Sparkles className="size-3" />
              )}
              <span>{sceneVoiceNode ? 'Sync Voice Node' : 'Create Voice Node'}</span>
            </Button>
          </div>
        </div>
      </div>

      {/* Script Sound Cues */}
      {scriptCues.length > 0 && (
        <div className="space-y-2">
          <p className="text-[11px] font-medium text-text-muted uppercase tracking-wider">
            Script Sound Cues
          </p>
          <div className="space-y-1.5">
            {scriptCues.map((cue: any) => {
              const existing = sceneSoundNodes.find(
                (n) => n.audioSpec?.linkedCueId === cue.id,
              );
              const label = cue.description || cue.cueType || 'Sound Cue';
              const role: SoundRole = cue.cueType === 'music' ? 'music' : 'sfx';
              return (
                <div
                  key={cue.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-subtle bg-card px-2.5 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-text-primary">{label}</p>
                    <p className="text-[10px] text-text-muted uppercase">{cue.cueType ?? 'sound'}</p>
                  </div>
                  {existing ? (
                    <Badge>Linked</Badge>
                  ) : (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busyKey !== null}
                      onClick={() =>
                        void handleCreateSound({
                          key: cue.id,
                          title: label.slice(0, 48),
                          role,
                          prompt: label,
                          linkedCueId: cue.id,
                        })
                      }
                    >
                      {busyKey === cue.id ? (
                        <Loader2 className="size-3 animate-spin" />
                      ) : (
                        <Plus className="size-3" />
                      )}
                      <span>Create Sound</span>
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Scene Sound Nodes */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <p className="text-[11px] font-medium text-text-muted uppercase tracking-wider">
            Scene Sound & Ambience ({sceneSoundNodes.length})
          </p>
          <Button
            size="sm"
            variant="ghost"
            disabled={busyKey !== null}
            onClick={() =>
              void handleCreateSound({
                key: 'new_sound',
                title: `${node.title} · Ambience`,
                role: 'ambience',
              })
            }
          >
            <Plus className="size-3" />
            <span>Add Sound</span>
          </Button>
        </div>

        {sceneSoundNodes.length === 0 ? (
          <p className="rounded-xl border border-subtle bg-card p-3 text-xs text-text-muted">
            No sound nodes linked to this scene yet. Add ambience, Foley, or music above.
          </p>
        ) : (
          <div className="space-y-2">
            {sceneSoundNodes.map((soundNode) => {
              const activeTake =
                soundNode.audioSpec?.takes.find(
                  (t) => t.id === soundNode.audioSpec?.selectedTakeId,
                ) ?? soundNode.audioSpec?.takes[soundNode.audioSpec.takes.length - 1];
              const audioUrl = activeTake?.audioUrl ?? soundNode.artifacts?.audioUrl;
              return (
                <div
                  key={soundNode.id}
                  className="rounded-xl border border-subtle bg-card p-2.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium truncate">
                      <Volume2 className="size-3.5 text-text-muted" />
                      {soundNode.title}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Badge>{soundNode.audioSpec?.role ?? 'sfx'}</Badge>
                      {onFocusNode && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => onFocusNode(soundNode.id)}
                        >
                          <ExternalLink className="size-3" />
                          <span>Open</span>
                        </Button>
                      )}
                    </div>
                  </div>
                  {audioUrl && (
                    <audio
                      controls
                      loop={Boolean(soundNode.audioSpec?.loop)}
                      src={`/api/projects/${project.id}/media/${audioUrl}`}
                      className="w-full h-8"
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
