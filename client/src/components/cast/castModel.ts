import { findAssetMentions } from '../../../../server/src/domain/assetMentions';
import {
  planCast,
  resolveAssetVariant,
  resolveNodeAssets,
  type AssetVariant,
  type ProjectAsset,
  type ResolvedAssetEntry,
} from '../../../../server/src/domain/assets';
import { placeFiles } from '../../../../server/src/domain/builtPlace';
import type { CastChange } from '../../../../server/src/domain/castChanges';
import { sceneNames } from '../../../../server/src/domain/sceneNames';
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

/** The file that shows an asset: its look's picture, or for a place without one a still of its 3D build. */
export function assetPicture(
  project: Pick<FilmProject, 'builtPlaces'>, asset: ProjectAsset, variant: AssetVariant = resolveAssetVariant(asset),
): string | undefined {
  const place = asset.category === 'environment' && asset.builtPlaceId ? project.builtPlaces?.[asset.builtPlaceId] : undefined;
  return variant?.media?.mediaUrl ?? (place && placeFiles(place.id, place.versionId).still);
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
  const names = sceneNames(project, scene.sceneNode, scene.scriptScene);
  return scene.scriptScene.elements.flatMap((element) =>
    element.kind === 'dialogue'
      ? [element.speakerId]
      : element.kind === 'action'
        ? findAssetMentions(element.description, assets, names.line(element.id)).map((mention) => mention.assetId)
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

export type LookSpan = 'scene' | 'onward' | 'film';

/** The scenes a span covers; a place only some shots visit has no look of its own to change. */
export function usesIn(uses: AssetUse[], span: LookSpan, sceneIndex: number): AssetUse[] {
  return uses.filter((use) => use.inScene && (span === 'film' || (span === 'scene' ? use.sceneIndex === sceneIndex : use.sceneIndex >= sceneIndex)));
}

/**
 * Fixes a look, or with null lets scenes follow the default again. A scene that only happens to show the look by
 * default is fixed too, so a later change of default does not move it.
 */
export function lookChanges(
  uses: AssetUse[], assetId: string, variantId: string | null, span: LookSpan, sceneIndex: number,
): CastChange[] {
  return usesIn(uses, span, sceneIndex)
    .filter((use) => (variantId === null ? use.fixed : !use.fixed || use.variantId !== variantId))
    .map((use) => ({ kind: 'scene', sceneNodeId: use.sceneNodeId, assetId, present: true, variantId }));
}

/** `assetUses` with the scene's heading. */
export function lookRows(project: FilmProject, flow: PipelineFlowModel, assetId: string): Array<AssetUse & { title: string }> {
  return assetUses(project, flow, assetId).map((use) => ({
    ...use,
    title: flow.scenes.find((scene) => scene.index === use.sceneIndex)?.scriptScene.slugline || 'Untitled',
  }));
}

/** "Scene 2", "Scenes 1, 3", "In all 4 scenes". */
export function whereUsed(uses: AssetUse[], sceneCount: number): string {
  const scenes = uses.map((use) => use.sceneIndex + 1);
  if (!scenes.length) return 'Not used yet';
  if (scenes.length === 1) return `Scene ${scenes[0]}`;
  if (scenes.length === sceneCount) return `In all ${sceneCount} scenes`;
  return scenes.length <= 4 ? `Scenes ${scenes.join(', ')}` : `${scenes.length} scenes`;
}

export type KindFilter = 'all' | 'people' | 'places' | 'props';
export interface CastQuery {
  text: string;
  kind: KindFilter;
  /** Any of them. */
  tags: string[];
  sort: 'name' | 'used';
}

const sameWord = (word: string) => word.trim().toLocaleLowerCase();
const kindOf = (asset: ProjectAsset): KindFilter => (['people', 'places', 'props'] as const)[kindRank(asset)];

/** Matches names first, then other names, then tags. */
export function searchCast(assets: ProjectAsset[], query: CastQuery, shotCount: (id: string) => number): ProjectAsset[] {
  const text = sameWord(query.text);
  const tags = new Set(query.tags.map(sameWord));
  const rank = (asset: ProjectAsset) => {
    const has = (words: string[] | undefined) => (words ?? []).some((word) => sameWord(word).includes(text));
    return has([asset.name]) ? 0 : has(asset.aliases) ? 1 : has(asset.tags) ? 2 : -1;
  };
  return assets
    .filter((asset) => query.kind === 'all' || kindOf(asset) === query.kind)
    .filter((asset) => !tags.size || (asset.tags ?? []).some((tag) => tags.has(sameWord(tag))))
    .map((asset) => ({ asset, rank: rank(asset), shots: query.sort === 'used' ? shotCount(asset.id) : 0 }))
    .filter((entry) => entry.rank >= 0)
    .sort((a, b) => a.rank - b.rank || b.shots - a.shots || a.asset.name.localeCompare(b.asset.name))
    .map((entry) => entry.asset);
}

/** Every tag in use, in its first spelling. */
export function allTags(assets: ProjectAsset[]): Array<{ tag: string; count: number }> {
  const tags = new Map<string, { tag: string; count: number }>();
  for (const tag of assets.flatMap((asset) => asset.tags ?? [])) {
    const known = tags.get(sameWord(tag));
    if (known) known.count += 1;
    else tags.set(sameWord(tag), { tag, count: 1 });
  }
  return [...tags.values()].sort((a, b) => a.tag.localeCompare(b.tag));
}
