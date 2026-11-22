import { z } from 'zod';
import { sceneShotSchema, shotLayerSchema } from './directorSequence.js';
import type { FilmProject, SceneShot, VersionNode } from './projectService.js';

const cutSceneSchema = z.object({
  sceneId: z.string().min(1),
  shots: z.array(sceneShotSchema),
  legacyVideoTakeId: z.string().min(1).optional(),
});
export const workingCutSchema = z.object({
  scriptId: z.string().min(1),
  scenes: z.array(cutSceneSchema),
  layers: z.array(shotLayerSchema),
});

export const workingCutSequenceSchema = z.object({
  version: z.literal(1),
  originalByScript: z.record(z.string().min(1)),
  cuts: z.record(workingCutSchema),
});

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
  return Boolean(node && node.type !== 'take.threejs' && (node.stage === 'footage' || node.stage === 'motion'));
}

export function validateWorkingCutSequence(project: FilmProject, sequence: WorkingCutSequence): WorkingCutIssue[] {
  const issues: WorkingCutIssue[] = [];
  const scenes = new Map(project.scenes.map(scene => [scene.id, scene]));
  const shape = workingCutSequenceSchema.safeParse(sequence);
  if (!shape.success) {
    return shape.error.issues.map(issue => ({ message: issue.path.join('.') + ': ' + issue.message }));
  }

  for (const [scriptId, cutId] of Object.entries(sequence.originalByScript)) {
    if (sequence.cuts[cutId]?.scriptId !== scriptId) {
      issues.push({ cutId, nodeId: scriptId, message: 'The original cut must belong to its Script.' });
    }
  }

  for (const [cutId, cut] of Object.entries(sequence.cuts)) {
    const cutNode = project.nodes[cutId];
    if (project.nodes[cut.scriptId]?.stage !== 'script' ||
        cutNode?.type !== 'director.working_cut' || cutNode.parentId !== cut.scriptId) {
      issues.push({ cutId, message: 'A Working Cut must belong to an existing Script.' });
    }
    if (!sequence.originalByScript[cut.scriptId]) {
      issues.push({ cutId, message: 'The Script must identify an original Working Cut.' });
    }
    const seenScenes = new Set<string>();
    let duration = 0;
    for (const { sceneId, shots, legacyVideoTakeId } of cut.scenes) {
      const scene = scenes.get(sceneId);
      if (!scene || scene.scriptId !== cut.scriptId || seenScenes.has(sceneId)) {
        issues.push({ cutId, sceneId, message: 'The cut must include each Scene at most once, from its own Script.' });
      }
      seenScenes.add(sceneId);
      duration += shots.length ? shots.reduce((sum, shot) => sum + shot.durationSec, 0) : (scene?.targetDurationSec ?? 0);
      if (legacyVideoTakeId) {
        const take = project.nodes[legacyVideoTakeId];
        if (shots.length || !isVideoTake(take) || take.sceneId !== sceneId) {
          issues.push({ cutId, sceneId, nodeId: legacyVideoTakeId, message: 'Legacy scene footage must belong to the same Scene and have no shot placements.' });
        }
      }

      const seenShots = new Set<string>();
      for (const placement of shots) {
        const { shotId } = placement;
        const shot = project.nodes[shotId];
        const context = { cutId, sceneId, shotId };
        if (shot?.stage !== 'shot' || shot.sceneId !== sceneId || seenShots.has(shotId)) {
          issues.push({ ...context, message: 'Place each Shot once and in its owning Scene.' });
        }
        seenShots.add(shotId);
        validateTake(placement, placement.videoTakeId, 'video', context);
        validateTake(placement, placement.threeDTakeId, '3D', context);
        validateLayers(placement.layers ?? [], placement.durationSec, context);
      }
    }
    validateLayers(cut.layers, duration, { cutId });
  }

  return issues;

  function validateTake(placement: SceneShot, takeId: string | undefined, kind: 'video' | '3D', context: WorkingCutIssueContext) {
    if (!takeId) return;
    const take = project.nodes[takeId];
    const compatible = kind === 'video' ? isVideoTake(take) : take?.type === 'take.threejs';
    if (!take || !compatible || take.shotId !== placement.shotId || take.sceneId !== context.sceneId) {
      issues.push({ ...context, nodeId: takeId, message: 'Select a ' + kind + ' Take owned by this Shot.' });
      return;
    }
    const sourceDuration = take.artifacts.metadata?.durationSec;
    if (typeof sourceDuration === 'number' && Number.isFinite(sourceDuration) &&
        placement.trimStartSec + placement.durationSec > sourceDuration + 0.00001) {
      issues.push({ ...context, nodeId: takeId, message: 'The placement exceeds the ' + kind + ' Take duration.' });
    }
  }

  function validateLayers(layers: WorkingCut['layers'], availableDuration: number, context: WorkingCutIssueContext) {
    const seen = new Set<string>();
    for (const layer of layers) {
      const node = project.nodes[layer.nodeId];
      const media = layer.kind === 'sound' ? node?.artifacts.audioUrl : node?.artifacts.alphaOverlayUrl ?? node?.artifacts.mediaUrl;
      if (!media || seen.has(layer.id) || layer.offsetSec + layer.durationSec > availableDuration + 0.00001) {
        issues.push({ ...context, nodeId: layer.nodeId, message: 'Layers require compatible media, a unique ID and timing within their placement.' });
      }
      seen.add(layer.id);
    }
  }
}

type WorkingCutIssueContext = Omit<WorkingCutIssue, 'message' | 'nodeId'>;

/**
 * Previews migration against the current project in memory. The caller can
 * persist the result only after resolving all reported issues. Legacy fields
 * remain the recovery source during rollout.
 */
export function previewWorkingCutMigration(project: FilmProject):
  { sequence: WorkingCutSequence; issues?: never } | { sequence?: never; issues: WorkingCutIssue[] } {
  const issues: WorkingCutIssue[] = [];
  const cuts = new Map<string, WorkingCut>();
  const originals = new Map<string, string>();
  const existing = new Map<string, VersionNode[]>();
  for (const node of Object.values(project.nodes)) {
    if (node.type !== 'director.working_cut') continue;
    if (!node.parentId || project.nodes[node.parentId]?.stage !== 'script') {
      issues.push({ cutId: node.id, message: 'The legacy Working Cut has no owning Script.' });
      continue;
    }
    const owned = existing.get(node.parentId) ?? [];
    owned.push(node);
    existing.set(node.parentId, owned);
  }

  for (const scene of project.scenes) {
    if (!scene.scriptId || project.nodes[scene.scriptId]?.stage !== 'script') {
      issues.push({ sceneId: scene.id, message: 'Assign this legacy Scene to a Script before migrating.' });
    }
  }

  for (const script of Object.values(project.nodes).filter(node => node.stage === 'script')) {
    const scenes = project.scenes.filter(scene => scene.scriptId === script.id);
    const candidates = existing.get(script.id) ?? [];
    if (!candidates.length && !scenes.length) continue;
    if (candidates.length !== 1) {
      issues.push({ nodeId: script.id, message: 'Identify one original Working Cut for this Script before migrating.' });
      continue;
    }

    const [cut] = candidates;
    originals.set(script.id, cut.id);
    cuts.set(cut.id, {
      scriptId: script.id,
      scenes: scenes.map(scene => ({
        sceneId: scene.id,
        shots: structuredClone(scene.shots ?? []),
        ...(!scene.shots?.length && project.activeCut[scene.id] ? { legacyVideoTakeId: project.activeCut[scene.id] } : {}),
      })),
      layers: structuredClone(cut.timelineLayers ?? []),
    });
  }

  const sequence: WorkingCutSequence = { version: 1, originalByScript: Object.fromEntries(originals), cuts: Object.fromEntries(cuts) };
  issues.push(...validateWorkingCutSequence(project, sequence));
  return issues.length ? { issues } : { sequence };
}

export function createWorkingCutVariant(source: WorkingCut, start: 'copy' | 'empty'): WorkingCut {
  return start === 'copy' ? structuredClone(source) : { scriptId: source.scriptId, scenes: [], layers: [] };
}

export function initializeOriginalWorkingCut(project: FilmProject, scriptId: string, cutId: string) {
  const sequence = project.workingCutSequence;
  if (!sequence || sequence.originalByScript[scriptId]) return;
  sequence.originalByScript[scriptId] = cutId;
  sequence.cuts[cutId] = { scriptId, scenes: [], layers: [] };
}

export function removeDeletedCutReferences(project: FilmProject, nodeId: string) {
  const sequence = project.workingCutSequence;
  if (!sequence) return;
  delete sequence.cuts[nodeId];
  for (const cut of Object.values(sequence.cuts)) {
    cut.layers = cut.layers.filter(layer => layer.nodeId !== nodeId);
    for (const scene of cut.scenes) {
      if (scene.legacyVideoTakeId === nodeId) delete scene.legacyVideoTakeId;
      scene.shots = scene.shots.filter(shot => shot.shotId !== nodeId);
      for (const shot of scene.shots) {
        if (shot.videoTakeId === nodeId) delete shot.videoTakeId;
        if (shot.threeDTakeId === nodeId) delete shot.threeDTakeId;
        if (shot.layers) shot.layers = shot.layers.filter(layer => layer.nodeId !== nodeId);
      }
    }
  }
  if (project.activeWorkingCutId === nodeId) {
    project.activeWorkingCutId = project.activeScriptId ? sequence.originalByScript[project.activeScriptId] : undefined;
  }
}
