import { setMotionSequence } from './motionAssembly.js';
import { syncAssemblyUsage } from './assembly.js';
import type { FilmProject, SceneShot } from './projectService.js';
import {
  variantFamily,
  variantRoot,
} from '../domain/variantFamilies.js';
import {
  captureShotDirection,
  markDirectionChanges,
} from './directorSequence.js';

function fail(message: string): never {
  throw Object.assign(new Error(message), { statusCode: 400 });
}
export function rememberVariantContext(project: FilmProject) {
  project.variantChoices ??= {};
  if (project.activeStoryId && project.activeScriptId) {
    project.variantChoices[project.activeStoryId] ??= {};
    project.variantChoices[project.activeStoryId].script =
      project.activeScriptId;
  }
}
export function activateNodeVariant(
  project: FilmProject,
  nodeId: string,
  options: { placementId?: string; consumerId?: string } = {},
) {
  const node = project.nodes[nodeId];
  if (!node || node.stage === 'ideation')
    fail('The project has one Idea; edit it instead of selecting a variant.');
  rememberVariantContext(project);
  const previousDirection = captureShotDirection(project);
  const family = variantFamily(project.nodes, nodeId);
  const ids = new Set(family.map((n) => n.id));
  const cutId =
    project.activeWorkingCutId;
  const cut = project.workingCutSequence.cuts[cutId ?? ''];
  const scope =
    options.consumerId ?? cutId ?? project.activeScriptId ?? 'project';
  const root = variantRoot(project.nodes, nodeId);
  project.variantChoices ??= {};
  project.variantChoices[scope] ??= {};
  if (node.stage === 'story') {
    project.activeStoryId = node.id;
    const scripts = Object.values(project.nodes).filter(
      (n) => n.stage === 'script' && n.parentId === node.id,
    );
    const selected =
      scripts.find((n) => n.id === project.variantChoices?.[node.id]?.script) ??
      scripts[0];
    project.activeScriptId = selected?.id;
  } else if (node.stage === 'script') {
    project.activeScriptId = node.id;
    if (project.nodes[node.parentId ?? '']?.stage === 'story')
      project.activeStoryId = node.parentId!;
    if (node.parentId) {
      project.variantChoices[node.parentId] ??= {};
      project.variantChoices[node.parentId].script = node.id;
    }
  } else if (project.workingCutSequence.cuts[nodeId]) {
    project.activeWorkingCutId = nodeId;
    project.activeSinkNodeId = nodeId;
  } else if (node.stage === 'scene') {
    const scenes = new Set(family.map((n) => n.sceneId));
    const entries =
      cut?.scenes ?? [];
    const entry = entries.find((s) => scenes.has(s.sceneId));
    if (!node.sceneId) fail('This scene has no scene identity.');
    if (!entry) {
      project.variantChoices[scope][root] = nodeId;
      return;
    }
    if (!cut) {
      project.variantChoices[project.activeScriptId ?? 'project'] ??= {};
      project.variantChoices[project.activeScriptId ?? 'project'][root] =
        nodeId;
      return;
    }
    project.variantSceneStates ??= {};
    const states = (project.variantSceneStates[cutId!] ??= {});
    states[entry.sceneId] = structuredClone(entry);
    const saved = states[node.sceneId] ?? {
      sceneId: node.sceneId,
      shots: [],
    };
    cut.scenes[cut.scenes.indexOf(entry)] = structuredClone(saved);
  } else if (node.stage === 'shot') {
    const scenes =
      cut?.scenes ?? [];
    const placements = scenes
      .flatMap((s) => s.shots)
      .filter(
        (s) =>
          ids.has(s.shotId) &&
          (!options.placementId || s.placementId === options.placementId),
      );
    if (!placements.length) {
      project.variantChoices[scope][root] = nodeId;
      return;
    }
    if (placements.length !== 1)
      fail('Choose a timeline placement to switch this shot variant.');
    const placement = placements[0];
    const key = placement.placementId ?? root;
    project.variantShotStates ??= {};
    const states = (project.variantShotStates[scope] ??= {});
    states[key + ':' + placement.shotId] = structuredClone(placement);
    const saved: SceneShot = states[key + ':' + nodeId] ?? {
      shotId: nodeId,
      durationSec: placement.durationSec,
      trimStartSec: 0,
    };
    const placementId = placement.placementId;
    const layers = placement.layers;
    Object.keys(placement).forEach(
      (k) => delete (placement as unknown as Record<string, unknown>)[k],
    );
    Object.assign(placement, structuredClone(saved), {
      placementId,
      ...(layers ? { layers } : {}),
    });
  } else if (node.type === 'source.motion' && project.nodes[options.consumerId ?? '']?.type === 'editor.motion') {
    const consumer = project.nodes[options.consumerId!];
    const sequence = consumer.artifacts.metadata!.motionSequence;
    const matching = sequence.filter((p: any) => ids.has(p.takeId) && (!options.placementId || p.id === options.placementId));
    if (matching.length !== 1) fail('Choose a Motion placement before selecting its Take Variant.');
    setMotionSequence(project, consumer, sequence.map((p: any) => p.id === matching[0].id ? { ...p, takeId: node.id, trimStartSec: 0, durationSec: Math.min(p.durationSec, node.artifacts.metadata!.motion.durationSec) } : p));
  } else if ((node.stage === 'footage' || node.type === 'source.motion')) {
    const placements = (cut?.scenes ?? [])
      .flatMap((s) => s.shots ?? [])
      .filter(
        (s) =>
          s.shotId === node.shotId &&
          (!options.placementId || s.placementId === options.placementId),
      );
    if (!placements.length) {
      project.variantChoices[scope][root] = nodeId;
      return;
    }
    if (placements.length !== 1)
      fail(
        'Choose the shot placement in the timeline before selecting this take.',
      );
    const placement = placements[0];
    placement.videoTakeId = node.id;
    const duration = Number(node.artifacts.metadata?.durationSec);
    if (duration > 0) {
      placement.trimStartSec = Math.min(
        placement.trimStartSec,
        Math.max(0, duration - 1 / project.fps),
      );
      placement.durationSec = Math.min(
        placement.durationSec,
        duration - placement.trimStartSec,
      );
    }
  } else {
    // Only current-cut placements or an explicit consumer change. Other uses retain their source.
    const layers = [
      ...(cut?.layers ?? []),
      ...(cut?.scenes.flatMap((s) => s.shots.flatMap((p) => p.layers ?? [])) ??
        []),
    ];
    for (const layer of layers)
      if (
        !options.consumerId &&
        ids.has(layer.nodeId) &&
        (!options.placementId || layer.id === options.placementId)
      )
        layer.nodeId = node.id;
    if (
      !options.consumerId &&
      (node.type === 'direction.mood' || node.type === 'direction.look') &&
      family.some((n) => n.artifacts.metadata?.projectDefault)
    ) {
      for (const sibling of family) {
        sibling.artifacts.metadata ??= {};
        sibling.artifacts.metadata.projectDefault = sibling.id === node.id;
      }
    }
    if (options.consumerId) {
      if (!project.nodes[options.consumerId])
        fail('Choose an existing consumer.');
      let changed = false;
      for (const edge of Object.values(project.edges ?? {})) {
        if (
          ids.has(edge.sourceNodeId) &&
          edge.targetNodeId === options.consumerId &&
          edge.sourceNodeId !== node.id
        ) {
          edge.sourceNodeId = node.id;
          changed = true;
        }
      }
      if (changed) {
        const affected = new Set([options.consumerId]);
        let grew = true;
        while (grew) {
          grew = false;
          for (const candidate of Object.values(project.nodes)) {
            if (affected.has(candidate.id)) continue;
            if (
              (candidate.parentId && affected.has(candidate.parentId)) ||
              Object.values(project.edges ?? {}).some(
                (edge) =>
                  affected.has(edge.sourceNodeId) &&
                  edge.targetNodeId === candidate.id,
              )
            ) {
              affected.add(candidate.id);
              grew = true;
            }
          }
        }
        for (const id of affected) {
          project.nodes[id].isStale = true;
          project.nodes[id].staleReason =
            'A selected input variant changed. Review before regenerating.';
        }
      }
    }
  }
  project.variantChoices[scope][root] = nodeId;
  rememberVariantContext(project);
  syncAssemblyUsage(project);
  markDirectionChanges(project, previousDirection);
}
