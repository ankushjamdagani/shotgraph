import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { atomicWrite, serialized } from './fileSafety.js';
import { ProjectService } from './projectService.js';

export interface ProjectSavePoint {
  id: string;
  revision: number;
  savedAt: string;
}

/** Immutable explicit save points. The marker is replaced only after the snapshot exists. */
export async function saveProjectPoint(root: string, expectedRevision: number) {
  return serialized(root, async () => {
    const project = await ProjectService.loadProject(root, { trackOpened: false });
    if ((project.revision ?? 0) !== expectedRevision) {
      throw Object.assign(new Error('Project changed elsewhere. Review the latest project before saving.'), { statusCode: 409 });
    }
    const content = JSON.stringify(project, null, 2);
    const id = createHash('sha256').update(content).digest('hex');
    const folder = path.join(root, '.studio', 'history');
    await fs.mkdir(folder, { recursive: true });
    const markerPath = path.join(folder, 'last-explicit-save.json');
    let previous: ProjectSavePoint | undefined;
    try { previous = JSON.parse(await fs.readFile(markerPath, 'utf8')); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    if (previous?.id === id) return { project, savePoint: previous };
    await atomicWrite(path.join(folder, `${id}.json`), content);
    const savePoint: ProjectSavePoint = { id, revision: project.revision ?? 0, savedAt: new Date().toISOString() };
    await atomicWrite(markerPath, JSON.stringify(savePoint, null, 2));
    return { project, savePoint };
  });
}
