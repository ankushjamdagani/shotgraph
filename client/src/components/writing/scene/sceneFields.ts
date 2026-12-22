import type { SoundItem } from '../../../../../server/src/domain/audio';
import type { SceneContinuity } from '../../../../../server/src/domain/scene';
import type { ScreenplayScene } from '../../../../../server/src/domain/screenplay';
import type { FilmProject, TreatmentFields, VersionNode } from '../../../types';
import type { SceneFlowEntry } from '../pipelineFlowModel';

export type SceneDraft = {
  weather: string;
  practicals: string[];
  continuity: SceneContinuity;
  sceneNotes: string;
  targetDurationSec: number;
  lookShift: Partial<TreatmentFields>;
};

export function readSceneDraft(node: VersionNode): SceneDraft {
  return {
    weather: node.artifacts?.environment?.weather ?? '',
    practicals: node.artifacts?.environment?.practicals ?? [],
    continuity: { enteringState: '', exitingState: '', ...(node.artifacts?.continuity ?? {}) },
    sceneNotes: node.artifacts?.sceneNotes ?? '',
    targetDurationSec: node.plannedDurationSec ?? 15,
    lookShift: node.lookShift ?? {},
  };
}

export function previousSceneNode(
  project: FilmProject,
  script: VersionNode | undefined,
  scriptScenes: ScreenplayScene[],
  index: number,
): VersionNode | undefined {
  if (!script || index <= 0) return undefined;
  const previousId = scriptScenes[index - 1]?.id;
  return Object.values(project.nodes).find(
    (candidate) =>
      candidate.stage === 'scene' &&
      candidate.parentId === script.id &&
      !candidate.orphaned &&
      candidate.artifacts?.scriptSceneId === previousId,
  );
}

export function approvedShotCount(scene: Pick<SceneFlowEntry, 'shots'>): number {
  return scene.shots.filter((shot) => shot.rehearsalState === 'approved').length;
}

export function soundSummary(items: readonly SoundItem[] | undefined): string {
  if (!items || items.length === 0) return 'No sounds yet';
  if (items.length === 1) return items[0].title;
  const preview = items
    .slice(0, 3)
    .map((item) => item.title)
    .join(', ');
  return `${items.length} sounds: ${preview}${items.length > 3 ? '…' : ''}`;
}
