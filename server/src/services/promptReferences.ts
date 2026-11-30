import fs from 'node:fs/promises';
import { resolveNodeAssets } from '../domain/assets.js';
import { containedPath } from './fileSafety.js';
import type { FilmProject, VersionNode } from './projectService.js';

export async function promptReferences(project: FilmProject, node: VersionNode) {
  const resolved = resolveNodeAssets(project, node.id);
  const candidates = [
    node.stage === 'shot' ? node.artifacts.metadata?.referenceUrl : undefined,
    ...resolved.map(({ variant }) => variant.media?.mediaUrl),
  ]
    .filter((value): value is string => typeof value === 'string' && !!value);

  const references: string[] = [];
  for (const relative of [...new Set(candidates)]) {
    try {
      const root = await fs.realpath(project.projectRoot);
      const file = await fs.realpath(containedPath(root, relative));
      containedPath(root, file);
      if ((await fs.stat(file)).isFile() && /\.(png|jpe?g|webp)$/i.test(file)) {
        references.push(relative);
      }
    } catch {
      /* Unverified references must never become advertised generation flags. */
    }
  }
  return references;
}
