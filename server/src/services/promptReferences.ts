import fs from 'node:fs/promises';
import { containedPath } from './fileSafety.js';
import type { FilmProject, VersionNode } from './projectService.js';

export async function promptReferences(project: FilmProject, node: VersionNode) {
  const owner = project.nodes[node.shotId ?? node.parentId ?? ''];
  const ids = [...new Set([...(node.boundAssetIds ?? []), ...(owner?.boundAssetIds ?? [])])];
  const candidates = [project.masterStyleAnchorAssetUrl, ...ids.flatMap(id => {
    const asset = project.nodes[id];
    const metadata = asset?.assetMetadata;
    const variant = metadata?.variants?.find(item => item.id === metadata.activeVariantId) ?? metadata?.variants?.[0];
    return [metadata?.styleReferenceAssetUrl, variant?.mediaUrl, asset?.artifacts.mediaUrl];
  })].filter((value): value is string => typeof value === 'string' && !!value);
  const references: string[] = [];
  for (const relative of [...new Set(candidates)]) {
    try {
      const root = await fs.realpath(project.projectRoot);
      const file = await fs.realpath(containedPath(root, relative));
      containedPath(root, file);
      if ((await fs.stat(file)).isFile() && /\.(png|jpe?g|webp)$/i.test(file)) references.push(relative);
    } catch { /* Unverified references must never become advertised generation flags. */ }
  }
  return references;
}
