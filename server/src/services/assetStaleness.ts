import type { FilmProject, VersionNode } from './projectService.js';
import { shotApprovalState, shotKeyframeFreshness } from './frameFreshness.js';
import { createHash } from 'node:crypto';
import {
  resolveNodeAssets,
  type AssetNodeLike,
  type AssetProjectLike,
  type AssetVariant,
  type InputAssetSnapshot,
  type ProjectAsset,
  type ResolvedAssetEntry,
} from '../domain/assets.js';
import { computeStyleHash } from '../domain/styleTreatment.js';

// Server-only: node:crypto keeps this out of domain/assets.ts, which the client bundles.
export function computeAssetDescriptionHash(asset: ProjectAsset, variant: AssetVariant): string {
  const payload = JSON.stringify({
    name: asset.name,
    category: asset.category,
    coreDescription: asset.coreDescription,
    negativeGuards: asset.negativeGuards ?? '',
    variantLabel: variant.label,
    angle: variant.angle,
    promptDelta: variant.promptDelta ?? '',
  });
  return createHash('sha256').update(payload).digest('hex').slice(0, 16);
}

export function computeAssetSnapshots(entries: ResolvedAssetEntry[], styleHash?: string): InputAssetSnapshot[] {
  return entries
    .map(({ asset, variant }) => ({
      assetId: asset.id,
      variantId: variant.id,
      ...(variant.media?.contentHash ? { mediaContentHash: variant.media.contentHash } : {}),
      descriptionHash: computeAssetDescriptionHash(asset, variant),
      ...(styleHash ? { styleHash } : {}),
    }))
    .sort((a, b) => a.assetId.localeCompare(b.assetId));
}

export function detectAssetStaleness(
  node: AssetNodeLike,
  resolvedEntries: ResolvedAssetEntry[],
  currentStyleHash?: string,
): { stale: boolean; reason?: string } {
  if (currentStyleHash && node.inputStyleHash && node.inputStyleHash !== currentStyleHash) {
    return { stale: true, reason: 'Project style changed since this render was generated.' };
  }
  if (!node.inputAssetSnapshots) return { stale: false };
  const expected = computeAssetSnapshots(resolvedEntries, currentStyleHash);
  const recorded = [...node.inputAssetSnapshots].sort((a, b) => a.assetId.localeCompare(b.assetId));
  if (expected.length !== recorded.length) {
    return { stale: true, reason: 'Bound assets changed since this render was generated.' };
  }
  for (let i = 0; i < expected.length; i += 1) {
    const exp = expected[i];
    const rec = recorded[i];
    if (exp.assetId !== rec.assetId || exp.variantId !== rec.variantId) {
      const name = resolvedEntries.find((e) => e.asset.id === exp.assetId)?.asset.name || exp.assetId;
      return { stale: true, reason: `Bound asset or variant for "${name}" changed.` };
    }
    if (exp.mediaContentHash !== rec.mediaContentHash) {
      const name = resolvedEntries.find((e) => e.asset.id === exp.assetId)?.asset.name || exp.assetId;
      return { stale: true, reason: `Reference image for "${name}" changed.` };
    }
    if (exp.descriptionHash !== rec.descriptionHash) {
      const name = resolvedEntries.find((e) => e.asset.id === exp.assetId)?.asset.name || exp.assetId;
      return { stale: true, reason: `Description for "${name}" changed.` };
    }
    if (currentStyleHash && rec.styleHash && rec.styleHash !== currentStyleHash) {
      return { stale: true, reason: 'Project style changed since this render was generated.' };
    }
  }
  return { stale: false };
}

/** A reason that is already there stays: it may ask for something else. */
function markStale(node: AssetNodeLike, reason?: string): void {
  if (node.isStale && node.staleReason) return;
  node.isStale = true;
  node.staleReason = reason;
}

export function syncDownstreamAssetStaleness(project: AssetProjectLike): void {
  const renderStages = new Set(['footage', 'previs', 'scene', 'shot']);
  const currentStyleHash = computeStyleHash(project.styleTokens);
  const storyboardStyleReason = 'Project style changed since this storyboard was generated.';
  for (const node of Object.values(project.nodes)) {
    if (!renderStages.has(node.stage)) continue;
    if (node.inputAssetSnapshots || node.inputStyleHash) {
      const resolved = resolveNodeAssets(project, node.id);
      const check = detectAssetStaleness(node, resolved, currentStyleHash || undefined);
      if (check.stale) {
        markStale(node, check.reason);
        continue;
      }
    }
    if (node.stage === 'shot') {
      const shot = node as VersionNode;
      const keys = shot.keyframes;
      const reason = 'Shot keyframe inputs have changed.';
      // An approval kept on purpose stands, whatever its frames were drawn from.
      const stale = shotApprovalState(project as FilmProject, shot).status !== 'approved' && keys?.takes.some(t => t.which && (keys.selection[`${t.which}FrameId`] === t.id || keys.approval?.[`${t.which}FrameId`] === t.id)
        && shotKeyframeFreshness(project as FilmProject, shot, t, t.which) === 'stale');
      if (stale) markStale(node, reason);
      else if (node.staleReason === reason) { delete node.isStale; delete node.staleReason; }
    }
    if (node.stage === 'scene' && currentStyleHash && Array.isArray(node.shotList)) {
      const hasStyleChange = node.shotList.some(panel =>
        panel.frame?.source === 'generated' && panel.frame.styleHash !== currentStyleHash,
      );
      if (hasStyleChange) {
        markStale(node, storyboardStyleReason);
      } else if (node.staleReason === storyboardStyleReason) {
        delete node.isStale;
        delete node.staleReason;
      }
    }
  }
}
