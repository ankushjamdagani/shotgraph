import { useEffect, useRef, useState } from 'react';
import { apiFetch } from '../../../../services/api';
import { toast } from '../../../../services/toastService';
import { activeTake } from '../../../../../../server/src/domain/activeChoices';
import type { FilmProject, VersionNode } from '../../../../types';

export function useShotTakes({
  project,
  node,
  onUpdateProject,
  focusTakeId,
  onOpenCodeTake,
}: {
  project: FilmProject;
  node: VersionNode;
  onUpdateProject: (updated: FilmProject) => void;
  focusTakeId?: string;
  onOpenCodeTake?: (id: string) => void;
}) {
  const [takeId, setTakeId] = useState<string | undefined>(focusTakeId);
  const [showArchived, setShowArchived] = useState(false);
  const [takeBusy, setTakeBusy] = useState(false);
  const [pendingImportId, setPendingImportId] = useState<string>();

  const pickedTakeId = activeTake(project, node.id)?.id;
  const takes = Object.values(project.nodes).filter((entry) => entry.stage === 'footage' && entry.parentId === node.id);
  const visibleTakes = takes.filter((take) => showArchived || !take.videoTakeArchived);
  const archivedCount = takes.filter((take) => take.videoTakeArchived).length;
  const currentTake =
    visibleTakes.find((take) => take.id === takeId) ??
    visibleTakes.find((take) => take.id === pickedTakeId) ??
    visibleTakes
      .slice()
      .reverse()
      .find((take) => take.artifacts.mediaUrl) ??
    visibleTakes.at(-1);
  const otherTakes = visibleTakes.filter((t) => t.id !== currentTake?.id && t.artifacts.mediaUrl);

  const previousCount = useRef(takes.length);
  useEffect(() => {
    if (takes.length > previousCount.current) {
      setTakeId(takes.at(-1)?.id);
    }
    previousCount.current = takes.length;
  }, [takes.length]);

  const updateTakes = async (
    operation: 'add' | 'code' | 'prefer' | 'archive' | 'pull' | 'keep',
    id?: string,
    archivedValue?: boolean,
  ) => {
    setTakeBusy(true);
    try {
      const root = `/api/projects/${project.id}/nodes`;
      const url =
        operation === 'add' || operation === 'code'
          ? root
          : operation === 'archive'
            ? `${root}/${id}/archive-video-take`
            : operation === 'keep'
              ? `${root}/${id}/keep-video-take`
              : `${root}/${node.id}/${operation === 'pull' ? 'pull-rehearsal' : 'prefer-video-take'}`;
      const input =
        operation === 'add'
          ? { stage: 'footage', parentId: node.id, title: `Take ${takes.length + 1}` }
          : operation === 'code'
            ? {
                stage: 'footage',
                parentId: node.id,
                source: 'code',
                title: `Code take ${takes.filter((take) => take.type === 'source.motion').length + 1}`,
              }
            : operation === 'archive'
              ? { archived: archivedValue ?? !currentTake?.videoTakeArchived }
              : operation === 'pull'
                ? { rehearsalId: id }
                : operation === 'keep'
                  ? undefined
                  : { takeId: id };
      const response = await apiFetch(url, {
        method: 'POST',
        ...(input ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) } : {}),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not update the take.');
      onUpdateProject(result.project);
      if (operation === 'add') {
        setTakeId(result.node.id);
        setPendingImportId(result.node.id);
      }
      if (operation === 'code') {
        setTakeId(result.node.id);
        onOpenCodeTake?.(result.node.id);
      }
      return result;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not update the take.');
      return undefined;
    } finally {
      setTakeBusy(false);
    }
  };

  return {
    takes,
    visibleTakes,
    archivedCount,
    currentTake,
    pickedTakeId,
    otherTakes,
    takeId,
    setTakeId,
    showArchived,
    setShowArchived,
    takeBusy,
    setTakeBusy,
    pendingImportId,
    setPendingImportId,
    updateTakes,
  };
}
