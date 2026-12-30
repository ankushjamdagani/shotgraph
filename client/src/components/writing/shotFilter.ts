import type { SceneFlowEntry, SceneShotEntry } from './pipelineFlowModel';
import { needsCamera, needsTake } from './sceneSteps';
import { shotStages, type ShotStage } from './shotStages';
import { shotStatus, type ShotStatusKind } from './shotStatus';

export type ShotFilter = 'all' | 'waiting' | ShotStage;
type Scene = Pick<SceneFlowEntry, 'shots'>;

/** Something is there for a person to approve, pick or check. What only has to be made does not wait for them. */
const DECISIONS = new Set<ShotStatusKind>(['review', 'failed', 'pick_take', 'pick_frame', 'check_camera']);
export const waitsForYou = (shot: SceneShotEntry) => DECISIONS.has(shotStatus(shot).kind);

export function matches(shot: SceneShotEntry, filter: ShotFilter) {
  switch (filter) {
    case 'waiting': return waitsForYou(shot);
    case 'camera': return needsCamera(shot);
    case 'frame': return shotStages(shot).frame !== 'done';
    case 'take': return needsTake(shot);
    default: return true;
  }
}

export function filterCounts(scenes: readonly Scene[]) {
  const counts: Record<ShotFilter, number> = { all: 0, waiting: 0, camera: 0, frame: 0, take: 0 };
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
