import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { exportRecordSchema, type ExportRecord } from '../domain/exportRecord.js';
import { evaluateVideoDelivery } from '../domain/timelineSummary.js';
import { timelineContentIdentity } from './timelineContentIdentity.js';
import { assemblyWarnings } from './workingCutSequence.js';
import type { FilmProject } from './projectService.js';

const HISTORY_LIMIT = 30;

export const cutTitle = (project: FilmProject, cutId: string) =>
  project.nodes[cutId]?.title ?? 'Cut';

export async function cutIdentity(project: FilmProject, cutId: string) {
  return createHash('sha256').update(await timelineContentIdentity(project, cutId)).digest('hex');
}

/** Adds an export to the project's history (newest first). The caller saves the project. */
export async function recordExport(project: FilmProject, entry: Omit<ExportRecord, 'id' | 'at' | 'cutTitle' | 'identity' | 'path'> & { path: string },
  identity?: string) {
  const relative = path.isAbsolute(entry.path) ? path.relative(project.projectRoot, entry.path) : entry.path;
  const record = exportRecordSchema.parse({
    ...entry, id: randomUUID(), at: new Date().toISOString(), cutTitle: cutTitle(project, entry.cutId),
    path: relative.split(path.sep).join('/'), identity: identity ?? await cutIdentity(project, entry.cutId),
  });
  project.exportHistory = [record, ...(project.exportHistory ?? [])].slice(0, HISTORY_LIMIT);
  return record;
}

/** What the Export popover shows for one cut: readiness for both intents and the history with stale flags. */
export async function exportStatus(project: FilmProject, cutId: string) {
  const doc = project.timelines[cutId];
  const issues = doc ? assemblyWarnings(project, doc).map((issue) => issue.message) : [];
  const readiness = (intent: 'offline_edit' | 'master_conform') => {
    const delivery = evaluateVideoDelivery(project, doc, intent);
    return { blocker: delivery.blocker?.message ?? issues[0], warnings: delivery.warnings };
  };
  const identities = new Map<string, string | undefined>();
  const history = [];
  for (const record of project.exportHistory ?? []) {
    if (!identities.has(record.cutId)) {
      identities.set(record.cutId, project.timelines[record.cutId] ? await cutIdentity(project, record.cutId).catch(() => undefined) : undefined);
    }
    history.push({ ...record, stale: identities.get(record.cutId) !== record.identity });
  }
  return {
    cutId,
    output: doc ? { width: doc.width, height: doc.height, fps: doc.fps } : undefined,
    readiness: { offline: readiness('offline_edit'), master: readiness('master_conform') },
    history,
  };
}
