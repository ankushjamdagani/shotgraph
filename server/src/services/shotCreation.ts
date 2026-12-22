import { nanoid } from 'nanoid';
import { initializeVariantIdentity } from '../domain/variantFamilies.js';
import { resolvePlan, scenePrevis } from '../domain/shotPlan.js';
import { rehearsalPanelAspectRatio, rehearsalPanelIntent, storyboardRehearsalCamera } from '../domain/rehearsalIntent.js';
import type { ShotPlan } from '../domain/storyboard.js';
import { syncDownstreamAssetStaleness } from './assetStaleness.js';
import { currentGenerationRehearsal } from './rehearsalContext.js';
import { placeDirectorChild } from './directorSequence.js';
import { getDefaultPortsForType } from './graphEngine.js';
import type { FilmProject, VersionNode } from './projectService.js';

export function bindPlanChild(project: FilmProject, childId: string, ownerId: string) {
  const owner = project.nodes[ownerId];
  if (!owner.outputPorts?.out_story) {
    const ports = getDefaultPortsForType(owner.stage === 'previs' ? 'previs.threejs' : 'scene');
    owner.outputPorts = { ...ports.outputPorts, ...owner.outputPorts };
  }
  project.edges ??= {};
  const edge = Object.values(project.edges).find(item => item.targetNodeId === childId && item.targetPortId === 'in_story');
  const id = edge?.id ?? 'edge_' + nanoid(8);
  project.edges[id] = {
    ...edge, id, type: 'primary', sourceNodeId: ownerId, sourcePortId: 'out_story',
    targetNodeId: childId, targetPortId: 'in_story',
  };
}

export function createShot(project: FilmProject, board: VersionNode, sourcePanel: ShotPlan,
  options: Partial<VersionNode> & { owner?: VersionNode } = {}): VersionNode {
  const existing = project.nodes[sourcePanel.linkedShotId ?? ''];
  if (existing?.stage === 'shot') return existing;
  const choices = project.variantChoices?.[project.activeWorkingCutId ?? project.activeScriptId ?? 'project'];
  const candidate = options.owner ?? scenePrevis(project.nodes, board.id, choices);
  const rehearsal = candidate?.stage === 'previs' ? currentGenerationRehearsal(project, candidate, sourcePanel.id) : undefined;
  const owner = candidate && rehearsal ? candidate : board;
  const nodeId = options.id ?? 'shot_' + nanoid(12);
  const aspectRatio = rehearsalPanelAspectRatio(sourcePanel, options.shotContextOverrides?.aspectRatio ?? board.artifacts.metadata?.aspectRatio, project.aspectRatio);
  const intent = rehearsalPanelIntent(sourcePanel, aspectRatio, { boardRatio: board.artifacts.metadata?.aspectRatio, projectRatio: project.aspectRatio, styleTokens: project.styleTokens });
  const shot: VersionNode = {
    id: nodeId, stage: 'shot', parentId: owner.id, sceneId: owner.sceneId,
    ...getDefaultPortsForType('shot'),
    title: sourcePanel.label || owner.title, prompt: (rehearsal ? rehearsal.action ?? owner.prompt : sourcePanel.action) || '',
    versionLabel: options.versionLabel || 'v1.0', modelEngine: options.modelEngine || 'antigravity-cli', modelName: options.modelName,
    plannedDurationSec: rehearsal?.durationSec ?? sourcePanel.duration ?? project.scenes.find(s => s.id === owner.sceneId)?.targetDurationSec,
    position: options.position ?? placeDirectorChild(project, 'shot', owner),
    shotContextOverrides: rehearsal ? structuredClone(rehearsal.camera) : { ...options.shotContextOverrides, ...storyboardRehearsalCamera(sourcePanel), aspectRatio },
    ...(sourcePanel.endFrame ? { keyframes: { takes: [], selection: {}, endFrame: sourcePanel.endFrame } } : {}),
    sourceRehearsal: structuredClone(rehearsal),
    artifacts: { metadata: { planId: sourcePanel.id, referenceUrl: rehearsal ? rehearsal.referenceUrl : intent.referenceUrl } },
    metadata: { status: 'idle', createdAt: new Date().toISOString(), ...options.metadata },
  };
  project.nodes[nodeId] = shot;
  initializeVariantIdentity(project.nodes, nodeId);
  sourcePanel.linkedShotId = nodeId;
  bindPlanChild(project, nodeId, owner.id);
  for (const timeline of Object.values(project.timelines ?? {})) {
    for (const clip of timeline.sequence) {
      const origin = project.nodes[clip.sourceId ?? '']?.filmTimelineSource;
      if (origin?.ownerId === board.id && origin?.itemId === sourcePanel.id) clip.shotId = nodeId;
    }
  }
  return shot;
}

export function adoptRehearsal(
  project: FilmProject,
  shot: VersionNode,
  candidate: { previs?: VersionNode; planId: string },
) {
  const source = resolvePlan(project.nodes, shot.id);
  const approved = candidate.previs && currentGenerationRehearsal(project, candidate.previs, candidate.planId);
  if (!source || !candidate.previs || candidate.previs.stage !== 'previs' ||
    candidate.previs.parentId !== source.planOwner.id || !approved) {
    return undefined;
  }
  if (shot.parentId !== candidate.previs.id) {
    bindPlanChild(project, shot.id, candidate.previs.id);
    shot.parentId = candidate.previs.id;
  }
  if (approved.action !== undefined) shot.prompt = approved.action;
  shot.sourceRehearsal = structuredClone(approved);
  shot.plannedDurationSec = approved.durationSec;
  shot.shotContextOverrides = { ...shot.shotContextOverrides, ...approved.camera };
  shot.artifacts.metadata = { ...shot.artifacts.metadata, referenceUrl: approved.referenceUrl };
  syncDownstreamAssetStaleness(project);
  return approved;
}
