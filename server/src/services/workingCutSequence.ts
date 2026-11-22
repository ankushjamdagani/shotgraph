import { z } from 'zod';
import { sceneShotSchema, shotLayerSchema } from './directorSequence.js';
import type { FilmProject, SceneShot, VersionNode } from './projectService.js';

const cutSceneSchema = z.object({
  sceneId: z.string().min(1),
  shots: z.array(sceneShotSchema),
});
export const workingCutSchema = z.object({
  lanes: z.array(z.object({ id: z.string().min(1), name: z.string().trim().min(1).max(100), kind: z.enum(['sound', 'overlay', 'text']), muted: z.boolean().optional(), volume: z.number().min(0).max(1).optional() })).optional(),
  scenes: z.array(cutSceneSchema),
  layers: z.array(shotLayerSchema),
}).strict();

export const workingCutSequenceSchema = z.object({
  version: z.literal(1),
  cuts: z.record(workingCutSchema),
}).strict();

export type WorkingCutSequence = z.infer<typeof workingCutSequenceSchema>;
export type WorkingCut = z.infer<typeof workingCutSchema>;
export interface WorkingCutIssue {
  cutId?: string;
  sceneId?: string;
  shotId?: string;
  nodeId?: string;
  message: string;
}

function isVideoTake(node: VersionNode | undefined): node is VersionNode {
  return Boolean(node && (node.stage === 'footage' || node.type === 'source.motion' || node.type === 'editor.motion'));
}

export function validateWorkingCutSequence(project: FilmProject, sequence: WorkingCutSequence): WorkingCutIssue[] {
  const issues: WorkingCutIssue[] = [];
  const scenes = new Map(project.scenes.map(scene => [scene.id, scene]));
  const shape = workingCutSequenceSchema.safeParse(sequence);
  if (!shape.success) {
    return shape.error.issues.map(issue => ({ message: issue.path.join('.') + ': ' + issue.message }));
  }

  for (const [cutId, cut] of Object.entries(sequence.cuts)) {
    const cutNode = project.nodes[cutId];
    if (cutNode?.type !== 'editor.video' || cutNode.parentId !== null) issues.push({ cutId, message: 'A Video is an independent assembly node.' });
    const seenScenes = new Set<string>();
    const placementIds = new Set<string>();
    const laneIds = new Set<string>();
    for (const lane of cut.lanes ?? []) {
      if (laneIds.has(lane.id)) issues.push({ cutId, message: 'Lane IDs must be unique.' });
      laneIds.add(lane.id);
    }
    for (const scene of cut.scenes) for (const shot of scene.shots) {
      if (shot.placementId && placementIds.has(shot.placementId)) issues.push({ cutId, message: 'Placement IDs must be unique across the cut.' });
      if (shot.placementId) placementIds.add(shot.placementId);
    }
    for (const layer of [...cut.layers, ...cut.scenes.flatMap(s => s.shots.flatMap(p => p.layers ?? []))]) {
      const lane = cut.lanes?.find(l => l.id === layer.laneId);
      if (layer.laneId && (!lane || lane.kind !== layer.kind)) issues.push({ cutId, nodeId: layer.nodeId, message: 'Place content in a compatible existing lane.' });
      const node = project.nodes[layer.nodeId];
      const sourceDuration = node?.artifacts.metadata?.durationSec;
      if (layer.kind !== 'text' && node?.artifacts.metadata?.image !== true && typeof sourceDuration === 'number' && (layer.sourceStartSec ?? 0) + layer.durationSec > sourceDuration + 1 / project.fps) issues.push({ cutId, nodeId: layer.nodeId, message: 'Layer trim exceeds its source duration.' });
      if ((layer.fadeInSec ?? 0) + (layer.fadeOutSec ?? 0) > layer.durationSec + 0.00001) issues.push({ cutId, nodeId: layer.nodeId, message: 'Audio fades must fit within their clip.' });
    }
    let duration = 0;
    for (const { sceneId, shots } of cut.scenes) {
      const scene = scenes.get(sceneId);
      if (!scene || seenScenes.has(sceneId)) {
        issues.push({ cutId, sceneId, message: 'The cut must include each Scene at most once, from the project.' });
      }
      seenScenes.add(sceneId);
      duration += shots.length ? shots.reduce((sum, shot) => sum + shot.durationSec, 0) : (scene?.targetDurationSec ?? 0);

      const seenShots = new Set<string>();
      for (const placement of shots) {
        const { shotId } = placement;
        const shot = project.nodes[shotId];
        const context = { cutId, sceneId, shotId };
        if (shot?.stage !== 'shot' || shot.sceneId !== sceneId || seenShots.has(placement.placementId ?? shotId)) {
          issues.push({ ...context, message: 'Use a unique placement ID and a Shot from its owning Scene.' });
        }
        seenShots.add(placement.placementId ?? shotId);
        validateTake(placement, placement.videoTakeId, 'video', context);
        validateLayers(placement.layers ?? [], placement.durationSec, context);
      }
    }
    validateLayers(cut.layers, duration, { cutId });
  }

  return issues;

  function validateTake(placement: SceneShot, takeId: string | undefined, kind: 'video', context: WorkingCutIssueContext) {
    if (!takeId) return;
    const take = project.nodes[takeId];
    const compatible = isVideoTake(take) && !!take?.artifacts.mediaUrl;
    const plannedSource = take?.type === 'editor.motion' ? take.artifacts.metadata?.renderedMotionSegments?.some((s: any) => s.shotId === placement.shotId && s.sceneId === context.sceneId) : take?.shotId === placement.shotId && take?.sceneId === context.sceneId;
    if (!take || !compatible || !plannedSource) {
      issues.push({ ...context, nodeId: takeId, message: 'Select a ' + kind + ' Take owned by this Shot.' });
      return;
    }
    const sourceDuration = take.artifacts.metadata?.durationSec;
    if (typeof sourceDuration === 'number' && Number.isFinite(sourceDuration) &&
        placement.trimStartSec + placement.durationSec > sourceDuration + 0.00001) {
      issues.push({ ...context, nodeId: takeId, message: 'The placement exceeds the ' + kind + ' Take duration.' });
    }
  }

  function validateLayers(layers: WorkingCut['layers'], _availableDuration: number, context: WorkingCutIssueContext) {
    const seen = new Set<string>();
    for (const layer of layers) {
      const node = project.nodes[layer.nodeId];
      const media = layer.kind === 'text' ? node?.type === 'assembly.text' : layer.kind === 'sound' ? node?.artifacts.audioUrl : node?.artifacts.alphaOverlayUrl ?? node?.artifacts.mediaUrl;
      if (!media || seen.has(layer.id)) {
        issues.push({ ...context, nodeId: layer.nodeId, message: 'Layers require compatible media, a unique ID.' });
      }
      seen.add(layer.id);
    }
  }
}

type WorkingCutIssueContext = Omit<WorkingCutIssue, 'message' | 'nodeId'>;

export function createWorkingCutVariant(source: WorkingCut, start: 'copy' | 'empty'): WorkingCut {
  return start === 'copy' ? structuredClone(source) : { lanes: [], scenes: [], layers: [] };
}

export function removeDeletedCutReferences(project: FilmProject, nodeId: string) {
  const sequence = project.workingCutSequence;
  delete sequence.cuts[nodeId];
  for (const cut of Object.values(sequence.cuts)) {
    cut.layers = cut.layers.filter(layer => layer.nodeId !== nodeId);
    for (const scene of cut.scenes) {
      scene.shots = scene.shots.filter(shot => shot.shotId !== nodeId);
      for (const shot of scene.shots) {
        if (shot.videoTakeId === nodeId) delete shot.videoTakeId;
        if (shot.layers) shot.layers = shot.layers.filter(layer => layer.nodeId !== nodeId);
      }
    }
  }
  if (project.activeWorkingCutId === nodeId) {
    project.activeWorkingCutId = Object.keys(sequence.cuts)[0];
  }
}

export function assemblyWarnings(project: FilmProject, cut: WorkingCut): WorkingCutIssue[] {
  const issues: WorkingCutIssue[] = [];
  const total = cut.scenes.reduce((sum, scene) => sum + (scene.shots.length ? scene.shots.reduce((n, shot) => n + shot.durationSec, 0) : project.scenes.find(s => s.id === scene.sceneId)?.targetDurationSec ?? 0), 0);
  const check = (layers: WorkingCut['layers'], duration: number, shotId?: string) => {
    for (const layer of layers) if (layer.offsetSec + layer.durationSec > duration + 0.00001) issues.push({ shotId, nodeId: layer.nodeId, message: 'Layer extends beyond its attachment. Adjust timing before delivery.' });
  };
  check(cut.layers, total);
  for (const scene of cut.scenes) for (const shot of scene.shots) check(shot.layers ?? [], shot.durationSec, shot.shotId);
  return issues;
}
