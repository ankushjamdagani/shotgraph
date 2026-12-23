import { findAssetMentions } from '../../../../server/src/domain/assetMentions';
import {
  planCast,
  resolveAssetVariant,
  resolveNodeAssets,
  type AssetVariant,
  type ProjectAsset,
  type ResolvedAssetEntry,
} from '../../../../server/src/domain/assets';
import type { FilmProject } from '../../types';
import type { PipelineFlowModel, SceneFlowEntry } from '../writing/pipelineFlowModel';

export type CastScope = { kind: 'film' } | { kind: 'scene'; sceneIndex: number };
export type Missing = 'picture' | 'voice';

export interface CastEntry {
  asset: ProjectAsset;
  variant: AssetVariant;
  missing: Missing[];
  /** Shots in the whole film that show it. */
  shotCount: number;
}

/** `inScene` is false for a place only some shots visit; such a place always has its default look. */
export interface AssetUse {
  sceneIndex: number;
  sceneNodeId: string;
  inScene: boolean;
  variantId: string;
  /** The scene names this look, instead of following the asset's default. */
  fixed: boolean;
  planIds: string[];
}

/** Plan ids can repeat across scenes. */
export const planKey = (sceneNodeId: string, planId: string) => `${sceneNodeId}:${planId}`;

interface SceneCast {
  scene: SceneFlowEntry;
  nodeId: string;
  entries: ResolvedAssetEntry[];
  plans: Array<{ id: string; entries: ResolvedAssetEntry[] }>;
}

/** A flow model is made anew for every project change, so it can stand for the project it was made from. */
const castByFlow = new WeakMap<PipelineFlowModel, { project: FilmProject; scenes: SceneCast[] }>();

function sceneCasts(project: FilmProject, flow: PipelineFlowModel): SceneCast[] {
  const known = castByFlow.get(flow);
  if (known?.project === project) return known.scenes;
  const scenes = flow.scenes.flatMap((scene) => {
    const node = scene.sceneNode;
    if (!node) return [];
    return [{
      scene,
      nodeId: node.id,
      entries: resolveNodeAssets(project, node.id),
      plans: scene.plans.map((plan) => ({ id: plan.id, entries: planCast(project, node, plan) })),
    }];
  });
  castByFlow.set(flow, { project, scenes });
  return scenes;
}

export function assetUses(project: FilmProject, flow: PipelineFlowModel, assetId: string): AssetUse[] {
  return sceneCasts(project, flow).flatMap(({ scene, nodeId, entries, plans }) => {
    const here = entries.find((entry) => entry.asset.id === assetId);
    const shown = plans.filter((plan) => plan.entries.some((entry) => entry.asset.id === assetId));
    const asset = project.assets?.[assetId];
    if (!asset || (!here && !shown.length)) return [];
    return [{
      sceneIndex: scene.index,
      sceneNodeId: nodeId,
      inScene: Boolean(here),
      variantId: (here?.variant ?? resolveAssetVariant(asset)).id,
      fixed: Boolean(scene.sceneNode?.assetBindings?.some((binding) => binding.assetId === assetId && binding.variantId)),
      planIds: shown.map((plan) => plan.id),
    }];
  });
}

/** Where a scene first names each asset: speakers and names in action lines, in reading order. */
function firstAppearances(project: FilmProject, scene: SceneFlowEntry): string[] {
  const assets = Object.values(project.assets ?? {});
  return scene.scriptScene.elements.flatMap((element) =>
    element.kind === 'dialogue'
      ? [element.speakerId]
      : element.kind === 'action'
        ? findAssetMentions(element.description, assets).map((mention) => mention.assetId)
        : []);
}

const kindRank = (asset: ProjectAsset) => (asset.category === 'character' ? 0 : asset.category === 'environment' ? 1 : 2);

/**
 * People, then places, then props. A scene lists them as they first appear, the film by how many shots show them.
 * `boundTo` is the Script or Story in use: what it binds belongs to the film before any scene does.
 */
export function castFor(project: FilmProject, flow: PipelineFlowModel, scope: CastScope, boundTo?: string): CastEntry[] {
  const all = sceneCasts(project, flow);
  const scoped = scope.kind === 'film' ? all : all.filter(({ scene }) => scene.index === scope.sceneIndex);
  const found = new Map<string, AssetVariant>();
  const add = (entries: ResolvedAssetEntry[]) => {
    for (const { asset, variant } of entries) {
      if (!found.has(asset.id)) found.set(asset.id, scope.kind === 'film' ? resolveAssetVariant(asset) : variant);
    }
  };
  if (scope.kind === 'film' && boundTo) add(resolveNodeAssets(project, boundTo));
  for (const { entries, plans } of scoped) {
    add(entries);
    for (const plan of plans) add(plan.entries);
  }

  const shots = new Map<string, number>();
  for (const { plans } of all) {
    for (const plan of plans) for (const { asset } of plan.entries) shots.set(asset.id, (shots.get(asset.id) ?? 0) + 1);
  }
  const speakers = new Set(flow.scenes.flatMap(({ scriptScene }) =>
    scriptScene.elements.flatMap((element) => (element.kind === 'dialogue' ? [element.speakerId] : []))));
  const appearances = scope.kind === 'scene' && scoped[0] ? firstAppearances(project, scoped[0].scene) : [];
  const place = (id: string) => {
    const index = appearances.indexOf(id);
    return index < 0 ? appearances.length : index;
  };

  return [...found]
    .map(([id, variant]): CastEntry => {
      const asset = project.assets![id];
      const missing: Missing[] = [];
      if (!variant.media?.mediaUrl) missing.push('picture');
      if (asset.category === 'character' && speakers.has(id) && !asset.voiceProfile) missing.push('voice');
      return { asset, variant, missing, shotCount: shots.get(id) ?? 0 };
    })
    .sort((a, b) =>
      kindRank(a.asset) - kindRank(b.asset)
      || (scope.kind === 'film' ? b.shotCount - a.shotCount : place(a.asset.id) - place(b.asset.id)));
}

/** The shots that do not show an asset, as `planKey`s. */
export function plansWithout(project: FilmProject, flow: PipelineFlowModel, assetId: string): Set<string> {
  return new Set(sceneCasts(project, flow).flatMap(({ nodeId, plans }) =>
    plans.filter((plan) => !plan.entries.some((entry) => entry.asset.id === assetId)).map((plan) => planKey(nodeId, plan.id))));
}
