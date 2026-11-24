import { timelineContentIdentity } from './timelineContentIdentity.js';
import fs from 'node:fs/promises';
import { isMotionVideoSource } from '../domain/videoSources.js';
import { containedPath } from './fileSafety.js';
import { motionIdentity } from './motionAssembly.js';
import { motionRoot, sourceSignature } from './motionSources.js';
import { probeMedia } from './mediaService.js';
import type { FilmProject, VersionNode } from './projectService.js';

export async function validateRenderedVideoSource(project: FilmProject, source: VersionNode) {
  if (!isMotionVideoSource(source)) return;
  const reject = () => { throw Object.assign(new Error('Render the current Motion source before using it in Video. Existing placements are preserved.'), { statusCode: 422 }); };
  if (source.isStale || !source.artifacts.mediaUrl) reject();
  try {
    if (source.type === 'source.motion') {
      if (source.artifacts.metadata?.renderSourceSignature !== await sourceSignature(motionRoot(project, source), source.artifacts.metadata!.motion)) reject();
    } else if (source.artifacts.metadata?.renderInputIdentity !== motionIdentity(project, source) || source.artifacts.metadata?.renderContentIdentity !== await timelineContentIdentity(project, source.id)) reject();
  } catch { reject(); }

  try {
    const root = await fs.realpath(project.projectRoot), file = await fs.realpath(containedPath(root, source.artifacts.mediaUrl!));
    containedPath(root, file);
    if (!(await probeMedia(file)).hasVideo) reject();
  } catch { throw Object.assign(new Error('The rendered Motion video is missing or unreadable. Render it again before placing it in Video.'), { statusCode: 422 }); }
}
