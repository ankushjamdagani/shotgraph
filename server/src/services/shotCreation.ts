import { nanoid } from 'nanoid';
import { initializeVariantIdentity } from '../domain/variantFamilies.js';
import { activePrevis, shotInPrevis } from '../domain/activeChoices.js';
import { resolvePlan } from '../domain/shotPlan.js';
import { rehearsalPanelAspectRatio, rehearsalPanelIntent, storyboardRehearsalCamera } from '../domain/rehearsalIntent.js';
import type { ShotPlan } from '../domain/storyboard.js';
import { syncDownstreamAssetStaleness } from './assetStaleness.js';
import { currentGenerationRehearsal } from './rehearsalContext.js';
import { placeDirectorChild } from './directorSequence.js';
import { getDefaultPortsForType } from './graphEngine.js';
import { ensureScenePrevis } from './scenePrevisNode.js';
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

/** The Shot of a shot plan in one Previs (the Scene's active one unless given), made when that Previs has none. */
export function createShot(project: FilmProject, board: VersionNode, sourcePanel: ShotPlan,
  options: Partial<VersionNode> & { owner?: VersionNode } = {}): VersionNode {
  const owner = options.owner?.stage === 'previs' ? options.owner : ensureScenePrevis(project, board).node;
  const existing = shotInPrevis(project, owner.id, sourcePanel.id);
  if (existing) return existing;
  const rehearsal = currentGenerationRehearsal(project, owner, sourcePanel.id);
  const nodeId = options.id ?? 'shot_' + nanoid(12);
  const aspectRatio = rehearsalPanelAspectRatio(sourcePanel, options.shotContextOverrides?.aspectRatio ?? board.artifacts.metadata?.aspectRatio, project.aspectRatio);
  const intent = rehearsalPanelIntent(sourcePanel, aspectRatio, { boardRatio: board.artifacts.metadata?.aspectRatio, projectRatio: project.aspectRatio, styleTokens: project.styleTokens });
  const shot: VersionNode = {
    id: nodeId, stage: 'shot', parentId: owner.id, sceneId: owner.sceneId,
    ...getDefaultPortsForType('shot'),
    title: sourcePanel.label || board.title, prompt: (rehearsal ? rehearsal.action ?? owner.prompt : sourcePanel.action) || '',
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
  bindShot(project, shot);
  return shot;
}

/** Ties a Shot to its Previs and to the clips of its plan in every cut that uses this Previs. */
export function bindShot(project: FilmProject, shot: VersionNode) {
  const owner = project.nodes[shot.parentId!], planId = shot.artifacts.metadata?.planId;
  bindPlanChild(project, shot.id, owner.id);
  for (const [cutId, timeline] of Object.entries(project.timelines ?? {})) {
    if (activePrevis({ ...project, activeWorkingCutId: cutId }, owner.parentId!)?.id !== owner.id) continue;
    for (const clip of timeline.sequence) {
      const origin = project.nodes[clip.sourceId ?? '']?.filmTimelineSource;
      if (origin?.ownerId === owner.parentId && origin?.itemId === planId) clip.shotId = shot.id;
    }
  }
}

/** Brings a Shot up to the approved camera of its own Previs. */
export function adoptRehearsal(project: FilmProject, shot: VersionNode) {
  const { previs, plan } = resolvePlan(project, shot.id) ?? {};
  const approved = currentGenerationRehearsal(project, previs, plan?.id);
  if (!approved) return undefined;
  // Words the user gave this Shot stay.
  const followed = shot.sourceRehearsal ? shot.sourceRehearsal.action : plan?.action;
  if (approved.action !== undefined && (!shot.prompt || shot.prompt === followed)) shot.prompt = approved.action;
  shot.sourceRehearsal = structuredClone(approved);
  shot.plannedDurationSec = approved.durationSec;
  // Everything a camera sets comes from this one, also what it leaves out. The rest is the Shot's own.
  const { lightingStyle, haze, continuityNotes } = shot.shotContextOverrides ?? {};
  shot.shotContextOverrides = structuredClone({
    ...(lightingStyle !== undefined ? { lightingStyle } : {}), ...(haze !== undefined ? { haze } : {}),
    ...(continuityNotes !== undefined ? { continuityNotes } : {}), ...approved.camera,
  });
  shot.artifacts.metadata = { ...shot.artifacts.metadata, referenceUrl: approved.referenceUrl };
  syncDownstreamAssetStaleness(project);
  return approved;
}
