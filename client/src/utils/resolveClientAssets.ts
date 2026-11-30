import type { AssetBinding, AssetVariant, FilmProject, ProjectAsset, VersionNode } from '../types';

export interface ClientResolvedAsset {
  asset: ProjectAsset;
  variant: AssetVariant;
  source: 'direct' | 'inherited';
  viaNodeId: string;
}

export function resolveClientAssetVariant(asset: ProjectAsset, variantId?: string): AssetVariant {
  if (variantId) {
    const found = asset.variants.find((v) => v.id === variantId);
    if (found) return found;
  }
  return asset.variants.find((v) => v.id === asset.defaultVariantId) ?? asset.variants[0];
}

function directBindings(project: FilmProject, node: VersionNode): AssetBinding[] {
  const bindings: AssetBinding[] = [];
  const seen = new Set<string>();
  for (const binding of node.assetBindings ?? []) {
    if (!project.assets?.[binding.assetId]) continue;
    const idx = bindings.findIndex((b) => b.assetId === binding.assetId);
    if (idx >= 0) bindings[idx] = binding;
    else {
      seen.add(binding.assetId);
      bindings.push(binding);
    }
  }
  return bindings;
}

function findAncestor(project: FilmProject, node: VersionNode, stage: string): VersionNode | undefined {
  const seen = new Set<string>();
  let curr = node.parentId ? project.nodes[node.parentId] : undefined;
  while (curr && !seen.has(curr.id)) {
    if (curr.stage === stage) return curr;
    seen.add(curr.id);
    curr = curr.parentId ? project.nodes[curr.parentId] : undefined;
  }
  return undefined;
}

export function resolveClientNodeAssets(
  project: FilmProject,
  nodeId: string,
  options?: { includeExcluded?: boolean },
): { active: ClientResolvedAsset[]; muted: ClientResolvedAsset[] } {
  const node = project.nodes[nodeId];
  const assetsMap = project.assets ?? {};
  if (!node) return { active: [], muted: [] };

  const excluded = new Set(node.excludedAssetIds ?? []);
  const all = new Map<string, ClientResolvedAsset>();

  if (['footage', 'motion_take', 'previs', 'vfx'].includes(node.stage)) {
    const shot = (node.shotId ? project.nodes[node.shotId] : undefined) ?? findAncestor(project, node, 'shot');
    if (shot) {
      const parentResolved = resolveClientNodeAssets(project, shot.id);
      for (const entry of parentResolved.active) {
        all.set(entry.asset.id, { ...entry, source: 'inherited' });
      }
    }
    for (const binding of directBindings(project, node)) {
      const asset = assetsMap[binding.assetId];
      if (!asset) continue;
      all.set(asset.id, {
        asset,
        variant: resolveClientAssetVariant(asset, binding.variantId),
        source: 'direct',
        viaNodeId: node.id,
      });
    }
  } else if (node.stage === 'storyboard') {
    const scene =
      findAncestor(project, node, 'scene') ??
      (node.sceneId
        ? Object.values(project.nodes).find(
            (candidate) => candidate.stage === 'scene' && candidate.sceneId === node.sceneId,
          )
        : undefined);
    if (scene) {
      const sceneResolved = resolveClientNodeAssets(project, scene.id);
      for (const entry of sceneResolved.active) {
        all.set(entry.asset.id, { ...entry, source: 'inherited' });
      }
    }
    for (const binding of directBindings(project, node)) {
      const asset = assetsMap[binding.assetId];
      if (!asset) continue;
      all.set(asset.id, {
        asset,
        variant: resolveClientAssetVariant(asset, binding.variantId),
        source: 'direct',
        viaNodeId: node.id,
      });
    }
  } else if (node.stage === 'shot') {
    const scene =
      findAncestor(project, node, 'scene') ??
      (node.sceneId ? Object.values(project.nodes).find((n) => n.stage === 'scene' && n.sceneId === node.sceneId) : undefined);
    const sb = findAncestor(project, node, 'storyboard');
    if (scene) {
      for (const entry of resolveClientNodeAssets(project, scene.id).active) {
        all.set(entry.asset.id, { ...entry, source: 'inherited' });
      }
    }
    if (sb) {
      for (const entry of resolveClientNodeAssets(project, sb.id).active) {
        all.set(entry.asset.id, { ...entry, source: 'inherited' });
      }
    }
    for (const binding of directBindings(project, node)) {
      const asset = assetsMap[binding.assetId];
      if (!asset) continue;
      all.set(asset.id, {
        asset,
        variant: resolveClientAssetVariant(asset, binding.variantId),
        source: 'direct',
        viaNodeId: node.id,
      });
    }
  } else {
    const layers: Array<{ node: VersionNode; source: 'direct' | 'inherited' }> = [];
    if (node.stage === 'story') {
      layers.push({ node, source: 'direct' });
    } else if (node.stage === 'script') {
      const story = findAncestor(project, node, 'story');
      if (story) layers.push({ node: story, source: 'inherited' });
      layers.push({ node, source: 'direct' });
    } else if (node.stage === 'scene') {
      const story = findAncestor(project, node, 'story');
      const script = findAncestor(project, node, 'script');
      if (story) layers.push({ node: story, source: 'inherited' });
      if (script) layers.push({ node: script, source: 'inherited' });
      layers.push({ node, source: 'direct' });
    } else {
      layers.push({ node, source: 'direct' });
    }

    for (const layer of layers) {
      for (const binding of directBindings(project, layer.node)) {
        const asset = assetsMap[binding.assetId];
        if (!asset) continue;
        all.set(asset.id, {
          asset,
          variant: resolveClientAssetVariant(asset, binding.variantId),
          source: layer.source,
          viaNodeId: layer.node.id,
        });
      }
    }
  }

  const active: ClientResolvedAsset[] = [];
  const muted: ClientResolvedAsset[] = [];
  for (const entry of all.values()) {
    if (excluded.has(entry.asset.id)) {
      if (options?.includeExcluded) muted.push(entry);
    } else {
      active.push(entry);
    }
  }
  return { active, muted };
}
