import { currentApprovedRehearsal } from '../domain/shotRehearsal.js';
import { resolveNodeAssets, type ResolvedAssetEntry } from '../domain/assets.js';
import type { StoryboardPanel } from '../domain/storyboard.js';
import { rehearsalPanelIntent } from '../domain/rehearsalIntent.js';
import { resolveStoryboardContext, resolveStoryboardSubjectAssets } from './storyboardContext.js';
import type { FilmProject, VersionNode } from './projectService.js';

function describeRehearsalAsset({ asset, variant, viaNodeId }: ResolvedAssetEntry) {
  return {
    id: asset.id,
    name: asset.name,
    coreDescription: asset.coreDescription,
    variantId: variant.id,
    variantLabel: variant.label,
    variantDescription: variant.promptDelta,
    mediaUrl: variant.media?.mediaUrl,
    viaNodeId,
  };
}

export function resolveGenerationAssets(project: FilmProject, node: VersionNode) {
  const live = resolveNodeAssets(project, node.id);
  const approvedAssets = node.stage === 'shot' ? node.sourceRehearsal?.context?.assets : undefined;
  if (!approvedAssets) return live.map(describeRehearsalAsset);
  const direct = live.filter(entry => entry.viaNodeId === node.id).map(describeRehearsalAsset);
  const replaced = new Set([...(node.excludedAssetIds ?? []), ...direct.map(asset => asset.id)]);
  return [...approvedAssets.filter(asset => !replaced.has(asset.id)), ...direct];
}

export function resolveRehearsalContext(project: FilmProject, board: VersionNode, panel: StoryboardPanel, aspectRatio: string, previs?: VersionNode) {
  const sceneContext = resolveStoryboardContext(project, board);
  const scene = sceneContext.sceneNode;
  const script = project.nodes[scene?.parentId ?? ''];
  const screenplay = script?.artifacts.scenes?.find(item => item.id === scene?.artifacts.scriptSceneId);
  const entries = previs ? resolveNodeAssets(project, previs.id) : sceneContext.assets;
  const selected = resolveStoryboardSubjectAssets(entries, panel.subjectAssetIds);
  const subjects = new Map(selected.map(entry => [entry.asset.id, entry]));
  for (const entry of entries) {
    if (entry.viaNodeId === previs?.id) subjects.set(entry.asset.id, entry);
  }
  return {
    panel: rehearsalPanelIntent(panel, aspectRatio, {
      boardRatio: board.artifacts.metadata?.aspectRatio, projectRatio: project.aspectRatio, styleTokens: project.styleTokens,
    }),
    scene: {
      title: screenplay?.slugline ?? scene?.title,
      objective: screenplay?.objective,
      environment: sceneContext.environment,
      blocking: sceneContext.blocking,
      continuity: sceneContext.continuity,
    },
    assets: [...subjects.values()].map(describeRehearsalAsset),
  };
}

export function rehearsalAction(panel: ReturnType<typeof rehearsalPanelIntent>) {
  return [panel.beat, panel.composition && `Composition: ${panel.composition}`].filter(Boolean).join('\n');
}

export function currentGenerationRehearsal(project: FilmProject, previs: VersionNode | undefined) {
  const approved = currentApprovedRehearsal(project, previs);
  if (!approved?.context) return approved;
  const board = project.nodes[previs?.parentId ?? ''];
  const panel = board?.storyboardPanels?.find(item => item.id === approved.context?.panel.id);
  if (!board || !panel) return undefined;
  const current = resolveRehearsalContext(project, board, panel, approved.aspectRatio, previs);
  return JSON.stringify(current) === JSON.stringify(approved.context) ? approved : undefined;
}
