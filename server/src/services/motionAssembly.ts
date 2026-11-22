import { effectiveDirection } from './directorSequence.js';
import { motionSequenceSchema, type MotionPlacement } from '../domain/motionComposition.js';
export { motionSequenceSchema } from '../domain/motionComposition.js';
import type { FilmProject, VersionNode } from './projectService.js';
import { motionCompositionSchema } from '../domain/motionComposition.js';

export function motionSegments(project: FilmProject, node: VersionNode) {
  const placements = motionSequenceSchema.parse(node.artifacts.metadata?.motionSequence);
  const ids = new Set<string>(); let startSec = 0;
  return placements.map(placement => {
    if (ids.has(placement.id)) throw new Error('Motion placement IDs must be unique.');
    ids.add(placement.id);
    const take = project.nodes[placement.takeId], shot = project.nodes[take?.shotId ?? ''];
    if (take?.type !== 'source.motion' || take.stage !== 'motion_take' || shot?.stage !== 'shot' || take.parentId !== shot.id || take.sceneId !== shot.sceneId)
      throw new Error('Motion accepts Motion Takes owned by a planned Shot.');
    const config = motionCompositionSchema.parse(take.artifacts.metadata?.motion);
    if (placement.trimStartSec + placement.durationSec > config.durationSec + 0.00001) throw new Error('Motion trim exceeds its Take duration.');
    const result = { ...placement, shotId: shot.id, sceneId: shot.sceneId!, startSec };
    startSec += placement.durationSec;
    return result;
  });
}
/** Identity of editable content and inherited planning, independent of temporary render files. */
export function motionIdentity(project: FilmProject, node: VersionNode): string {
  if (node.type === 'editor.motion') return JSON.stringify([node.artifacts.metadata?.motion, motionSegments(project, node).map(segment => [segment, motionIdentity(project, project.nodes[segment.takeId])])]);
  const plan: unknown[] = []; let ancestor: VersionNode | undefined = project.nodes[node.shotId ?? ''];
  while (ancestor) { plan.push([ancestor.id, ancestor.prompt, ancestor.artifacts.textContent, ancestor.plannedDurationSec, ancestor.shotContextOverrides, ancestor.storyboardPanels, ancestor.direction]); ancestor = project.nodes[ancestor.parentId ?? '']; }
  return JSON.stringify([node.artifacts.metadata?.motionSourceRoot, node.artifacts.metadata?.motion, node.prompt, plan,
    effectiveDirection(project, project.nodes[node.shotId!]),
    Object.values(project.nodes).filter(n => n.stage === 'storyboard' && n.sceneId === node.sceneId).map(n => [n.id, n.prompt, n.storyboardPanels])]);
}
export function setMotionSequence(project: FilmProject, node: VersionNode, sequence: MotionPlacement[]) {
  node.artifacts.metadata = { ...node.artifacts.metadata, motionSequence: motionSequenceSchema.parse(sequence) };
  const segments = motionSegments(project, node), config = motionCompositionSchema.parse(node.artifacts.metadata.motion);
  node.artifacts.metadata.motion = { ...config, runtime: 'web', durationSec: Math.max(1 / config.fps, segments.reduce((sum, s) => sum + s.durationSec, 0)) };
}
export function syncMotionUsage(project: FilmProject) {
  project.edges ??= {};
  for (const id of Object.keys(project.edges)) if (id.startsWith('motion_usage:')) delete project.edges[id];
  for (const node of Object.values(project.nodes).filter(n => n.type === 'editor.motion')) {
    if (node.stage !== 'motion' || node.parentId !== null || node.shotId || node.sceneId) throw new Error('Motion is an independent composition node.');
    const segments = motionSegments(project, node);
    for (const { takeId } of segments) {
      const id = `motion_usage:${takeId}:${node.id}`;
      project.edges[id] = { id, sourceNodeId: takeId, sourcePortId: 'out_code', targetNodeId: node.id, targetPortId: 'in_code', type: 'primary' };
    }
    if (node.artifacts.mediaUrl && node.artifacts.metadata?.renderInputIdentity !== motionIdentity(project, node)) {
      node.isStale = true; node.staleReason = 'The Motion sequence or a source Take changed. Render again to update its output.';
    }
  }
}
