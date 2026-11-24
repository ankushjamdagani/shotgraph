import fs from 'node:fs/promises';
import { motionIdentity } from './motionAssembly.js';
import { sourceSignature, motionRoot } from './motionSources.js';
import { containedPath } from './fileSafety.js';
import type { FilmProject } from './projectService.js';
export async function timelineSourceContentIdentity(project: FilmProject, nodeId: string) { const doc = project.timelines[nodeId], ids = [...new Set([...doc.sequence.flatMap(c => c.sourceId ? [c.sourceId] : []), ...doc.layers.map(l => l.nodeId)])]; return JSON.stringify(await Promise.all(ids.map(async (id) => { const n = project.nodes[id]; if (n?.type === 'source.motion' && n.artifacts.metadata?.motionSourceRoot)
        return sourceSignature(motionRoot(project, n), n.artifacts.metadata.motion); const files = [n?.artifacts.mediaUrl, n?.artifacts.audioUrl, n?.artifacts.alphaOverlayUrl].filter((p): p is string => !!p); return Promise.all(files.map(async (f) => { const stat = await fs.stat(containedPath(project.projectRoot, f)); return [f, stat.size, stat.mtimeMs]; })); }))); }

export async function timelineContentIdentity(project: FilmProject, nodeId: string) { return JSON.stringify([motionIdentity(project, project.nodes[nodeId]), await timelineSourceContentIdentity(project, nodeId)]); }
