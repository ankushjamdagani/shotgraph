import { hasCodeSource, isCodeTake } from '../domain/videoSources.js';
import type { FilmProject, VersionNode } from './projectService.js';

/** A code take plays its composition natively, so it needs a source before it can be placed. */
export async function validateTimelineSource(_project: FilmProject, source: VersionNode) {
  if (isCodeTake(source) && !hasCodeSource(source)) {
    throw Object.assign(new Error('Import or generate this code take\'s source before placing it.'), { statusCode: 422 });
  }
}
