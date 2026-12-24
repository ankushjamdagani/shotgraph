import { lookPreset } from '../../../../server/src/domain/lookPresets';
import { framesToSeconds, timelineFrames, type TimelineDocument } from '../../../../server/src/domain/timeline';
import { BLACK_AND_WHITE } from '../../../../server/src/domain/treatment';
import type { VersionNode } from '../../types';

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

export function storyLook({ artifacts, isStale }: Pick<VersionNode, 'artifacts' | 'isStale'>) {
  const synopsis = artifacts.synopsis?.trim() || artifacts.textContent?.trim();
  return {
    line: artifacts.angle?.trim() || synopsis?.slice(0, 300),
    warning: isStale ? 'Idea changed' : undefined,
  };
}

export function scriptLook({ artifacts, isStale }: Pick<VersionNode, 'artifacts' | 'isStale'>) {
  const scenes = artifacts.scenes ?? [];
  return {
    line: [scenes[0]?.slugline, count(scenes.length, 'scene')].filter(Boolean).join(' · '),
    warning: isStale ? 'Story updated' : undefined,
  };
}

export function treatmentLook({ treatment }: Pick<VersionNode, 'treatment'>) {
  const { lookPresetId, palette, lookWords } = treatment ?? {};
  const colours = palette === BLACK_AND_WHITE ? 'Black and white' : palette?.join(' · ');
  return { line: lookPreset(lookPresetId)?.name || lookWords?.trim() || colours };
}

export function cutLook(doc: TimelineDocument) {
  const seconds = framesToSeconds(timelineFrames(doc), doc.fps);
  return { line: `${count(doc.sequence.length, 'clip')} · ${seconds.toFixed(1)}s` };
}

export function sceneLook({ shotList, isStale }: Pick<VersionNode, 'shotList' | 'isStale'>) {
  return { line: count(shotList?.length ?? 0, 'shot'), warning: isStale ? 'Out of date' : undefined };
}

export function previsLook(node: Pick<VersionNode, 'previsShots' | 'isStale'>, scene?: Pick<VersionNode, 'shotList'>) {
  // Plans belong to the scene. A previs may only have records for the shots already staged.
  const shots = scene?.shotList?.length ?? Object.keys(node.previsShots ?? {}).length;
  return { line: count(shots, 'shot'), warning: node.isStale ? 'Out of date' : undefined };
}

export function takeLook(node: Pick<VersionNode, 'modelName' | 'artifacts' | 'plannedDurationSec' | 'isStale'>) {
  const seconds = Number(node.artifacts.metadata?.durationSec ?? node.plannedDurationSec);
  return {
    line: node.modelName?.trim() || (seconds > 0 ? `${seconds.toFixed(1)}s` : undefined),
    warning: node.isStale ? 'Out of date' : undefined,
  };
}
