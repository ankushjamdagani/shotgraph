import fs from 'node:fs/promises';
import { motionIdentity } from './motionAssembly.js';
import { sourceSignature, motionRoot } from './motionSources.js';
import { containedPath } from './fileSafety.js';
import type { FilmProject } from './projectService.js';

// Source catalogs survive timing edits, but must refresh when source bytes change.
export async function timelineSourceContentIdentity(project: FilmProject, nodeId: string) {
  const doc = project.timelines[nodeId];
  const ids = [...new Set([...doc.sequence.flatMap(c => c.sourceId ? [c.sourceId] : []), ...doc.layers.map(l => l.nodeId)])];
  return JSON.stringify(await Promise.all(ids.map(async id => {
    const node = project.nodes[id];
    if (node?.type === 'source.motion' && node.artifacts.metadata?.motionSourceRoot)
      return sourceSignature(motionRoot(project, node), node.artifacts.metadata.motion);
    const files = [node?.artifacts.mediaUrl, node?.artifacts.audioUrl, node?.artifacts.alphaOverlayUrl].filter((file): file is string => !!file);
    return Promise.all(files.map(async file => {
      const stat = await fs.stat(containedPath(project.projectRoot, file));
      return [file, stat.size, stat.mtimeMs];
    }));
  })));
}

export async function timelineContentIdentity(project: FilmProject, nodeId: string) {
  return JSON.stringify([motionIdentity(project, project.nodes[nodeId]), await timelineSourceContentIdentity(project, nodeId)]);
}
