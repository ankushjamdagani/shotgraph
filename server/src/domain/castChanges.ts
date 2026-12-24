import { z } from 'zod';
import { resolveNodeAssets, sceneLocationId, shotCast, shotPlaceId, toggledSubjects, type AssetNodeLike, type AssetProjectLike } from './assets.js';
import { activePrevis } from './activeChoices.js';
import { normalizeShotSubjects } from './shotSubjects.js';

export const castChangeSchema = z.discriminatedUnion('kind', [
  /** `variantId`: a string fixes the look, null follows the default, absent leaves it. */
  z.object({
    kind: z.literal('scene'), sceneNodeId: z.string().min(1), assetId: z.string().min(1),
    present: z.boolean(), variantId: z.string().min(1).nullable().optional(),
  }).strict(),
  z.object({
    kind: z.literal('shot'), sceneNodeId: z.string().min(1), planId: z.string().min(1),
    assetId: z.string().min(1), present: z.boolean(),
  }).strict(),
]);
export type CastChange = z.infer<typeof castChangeSchema>;

function refuse(message: string): never {
  throw Object.assign(new Error(message), { statusCode: 400 });
}

const include = (node: AssetNodeLike, assetId: string) => {
  if (node.excludedAssetIds) node.excludedAssetIds = node.excludedAssetIds.filter((id) => id !== assetId);
};
const unbind = (node: AssetNodeLike, assetId: string) => {
  if (node.assetBindings) node.assetBindings = node.assetBindings.filter((binding) => binding.assetId !== assetId);
};

/** Applies every change or, when one is refused, none. */
export function applyCastChanges(project: AssetProjectLike, changes: readonly CastChange[]): void {
  const next: AssetProjectLike = { ...project, nodes: { ...project.nodes } };
  const changed = new Set<string>();
  const edit = (node: AssetNodeLike): AssetNodeLike => {
    if (!changed.has(node.id)) {
      changed.add(node.id);
      next.nodes[node.id] = structuredClone(node);
    }
    return next.nodes[node.id];
  };
  const inside = (node: AssetNodeLike, assetId: string) => resolveNodeAssets(next, node.id).some((entry) => entry.asset.id === assetId);

  const addToScene = (scene: AssetNodeLike, assetId: string) => {
    include(scene, assetId);
    if (!inside(scene, assetId)) scene.assetBindings = [...(scene.assetBindings ?? []), { assetId }];
  };

  for (const change of changes) {
    const asset = next.assets?.[change.assetId] ?? refuse('This person, place or prop is no longer in the project.');
    const found = next.nodes[change.sceneNodeId];
    if (found?.stage !== 'scene') refuse('This scene is no longer in the project.');
    const scene = edit(found);
    const previs = Object.values(next.nodes).filter((node) => node.stage === 'previs' && node.parentId === scene.id);

    if (change.kind === 'scene') {
      if (!change.present) {
        if (asset.id === sceneLocationId(next, scene)) refuse('Change where the scene happens instead.');
        const under = new Set([scene.id, ...previs.map((node) => node.id)]);
        const shots = Object.values(next.nodes).filter((node) => node.stage === 'shot' && under.has(node.parentId ?? ''));
        unbind(scene, asset.id);
        for (const node of [...previs, ...shots]) {
          if (node.assetBindings?.some((binding) => binding.assetId === asset.id)) unbind(edit(node), asset.id);
        }
        scene.excludedAssetIds = [...new Set([...(scene.excludedAssetIds ?? []), asset.id])];
        for (const plan of scene.shotList ?? []) {
          if (plan.subjectAssetIds) plan.subjectAssetIds = plan.subjectAssetIds.filter((id) => id !== asset.id);
        }
        continue;
      }
      if (change.variantId && !asset.variants.some((variant) => variant.id === change.variantId)) refuse('This look is no longer in the project.');
      addToScene(scene, asset.id);
      if (change.variantId === undefined) continue;
      unbind(scene, asset.id);
      if (change.variantId) scene.assetBindings = [...(scene.assetBindings ?? []), { assetId: asset.id, variantId: change.variantId }];
      else if (!inside(scene, asset.id)) scene.assetBindings = [...(scene.assetBindings ?? []), { assetId: asset.id }];
      continue;
    }

    const plan = scene.shotList?.find((entry) => entry.id === change.planId) ?? refuse('This shot is no longer in the project.');
    if (asset.category === 'environment') refuse('Change where the shot happens instead.');
    const linked = next.nodes[plan.linkedShotId ?? ''];
    const shot = linked?.stage === 'shot' ? linked : undefined;
    // Shots take their cast from the scene's Previs, which may leave people out or add its own.
    const source = activePrevis(next, scene.id) ?? scene;
    if (change.present && !inside(source, asset.id)) {
      // Shots that show everyone keep showing who they showed: only this one gains someone.
      for (const other of scene.shotList!) {
        if (other === plan || other.subjectAssetIds) continue;
        const place = shotPlaceId(next, scene, other);
        other.subjectAssetIds = shotCast(next, scene, other, resolveNodeAssets(next, source.id))
          .filter((entry) => entry.asset.id !== place && entry.asset.category !== 'environment').map((entry) => entry.asset.id);
      }
      for (const node of previs.filter((entry) => entry.excludedAssetIds?.includes(asset.id))) include(edit(node), asset.id);
      addToScene(scene, asset.id);
    }
    const everyone = shotCast(next, scene, { locationId: plan.locationId }, resolveNodeAssets(next, source.id))
      .filter((entry) => entry.asset.category !== 'environment').map((entry) => entry.asset.id);
    plan.subjectAssetIds = toggledSubjects(plan.subjectAssetIds, asset.id, change.present, everyone);
    if (change.present && shot?.excludedAssetIds?.includes(asset.id)) include(edit(shot), asset.id);
    if (!change.present && shot?.assetBindings?.some((binding) => binding.assetId === asset.id)) unbind(edit(shot), asset.id);
  }

  for (const id of changed) {
    const node = next.nodes[id];
    if (node.shotList) node.shotList = normalizeShotSubjects(next, node.shotList);
  }
  for (const id of changed) project.nodes[id] = next.nodes[id];
}
