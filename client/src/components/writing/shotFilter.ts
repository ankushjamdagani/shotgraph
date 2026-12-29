import type { SceneFlowEntry, SceneShotEntry } from './pipelineFlowModel';
import { needsCamera, needsTake } from './sceneSteps';
import { shotStages, type ShotStage } from './shotStages';

export type ShotFilter = 'all' | ShotStage;
type Scene = Pick<SceneFlowEntry, 'shots'>;

export function matches(shot: SceneShotEntry, filter: ShotFilter) {
  switch (filter) {
    case 'camera': return needsCamera(shot);
    case 'frame': return shotStages(shot).frame !== 'done';
    case 'take': return needsTake(shot);
    default: return true;
  }
}

export function filterCounts(scenes: readonly Scene[]) {
  const counts: Record<ShotFilter, number> = { all: 0, camera: 0, frame: 0, take: 0 };
  const filters = Object.keys(counts) as ShotFilter[];
  for (const scene of scenes) {
    for (const shot of scene.shots) {
      for (const filter of filters) if (matches(shot, filter)) counts[filter]++;
    }
  }
  return counts;
}

export function scenesShown(scenes: readonly Scene[], filter: ShotFilter): boolean[] {
  return scenes.map((scene) => filter === 'all' || scene.shots.some((shot) => matches(shot, filter)));
}
