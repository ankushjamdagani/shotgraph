import type { SceneFlowEntry, SceneShotEntry } from './pipelineFlowModel';
import { needsCamera, needsTake } from './sceneSteps';

export type ShotFilter = 'all' | 'camera' | 'take';
type Scene = Pick<SceneFlowEntry, 'shots'>;

export function matches(shot: SceneShotEntry, filter: ShotFilter) {
  return filter === 'camera' ? needsCamera(shot) : filter === 'take' ? needsTake(shot) : true;
}

export function filterCounts(scenes: readonly Scene[]) {
  const counts = { all: 0, camera: 0, take: 0 };
  for (const scene of scenes) {
    for (const shot of scene.shots) {
      counts.all++;
      if (needsCamera(shot)) counts.camera++;
      if (needsTake(shot)) counts.take++;
    }
  }
  return counts;
}

export function scenesShown(scenes: readonly Scene[], filter: ShotFilter): boolean[] {
  return scenes.map((scene) => filter === 'all' || scene.shots.some((shot) => matches(shot, filter)));
}
