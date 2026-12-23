import { answersText } from '../domain/idea.js';
import { createHash } from 'node:crypto';
import { currentTraceId } from '../observability/trace.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { FilmProject } from './projectService.js';
import { targetRuntimeSec } from '../domain/creativeBrief.js';
import { atomicWrite } from './fileSafety.js';
export interface ProjectHistoryEntry {
  id: string;
  revision: number;
  savedAt: string;
  label: string;
  detail?: string;
  kind: 'automatic' | 'manual';
  restoredFromId?: string;
  /** Trace of the request that caused this save. */
  traceId?: string;
}
export function describeProjectChange(before: FilmProject, after: FilmProject): string {
  if (before.name !== after.name) return 'Renamed project';
  const ids = [...new Set([...Object.keys(before.nodes), ...Object.keys(after.nodes)])];
  const changed = ids.filter(id => JSON.stringify(before.nodes[id]) !== JSON.stringify(after.nodes[id]));
  if (changed.length && changed.every(id => before.nodes[id] && after.nodes[id]
    && JSON.stringify({ ...before.nodes[id], position: after.nodes[id].position }) === JSON.stringify(after.nodes[id]))) {
    return changed.length === 1 ? `Moved ${after.nodes[changed[0]].title}` : `Moved ${changed.length} nodes`;
  }
  if (changed.length === 1) {
    const id = changed[0];
    if (!before.nodes[id]) return `Added ${after.nodes[id].title}`;
    if (!after.nodes[id]) return `Removed ${before.nodes[id].title}`;
    return `Updated ${after.nodes[id].title}`;
  }
  if (changed.length) return `Updated ${changed.length} nodes`;
  if (JSON.stringify(before.edges) !== JSON.stringify(after.edges)) return 'Updated connections';
  if (JSON.stringify(before.stickyNotes) !== JSON.stringify(after.stickyNotes)) return 'Updated notes';
  if (JSON.stringify(before.timelines) !== JSON.stringify(after.timelines)
    || JSON.stringify(before.scenes) !== JSON.stringify(after.scenes)
    || before.activeWorkingCutId !== after.activeWorkingCutId) return 'Updated video';
  return 'Updated project settings';
}
export function describeProjectChangeDetail(before: FilmProject, after: FilmProject): string {
  if (before.name !== after.name) return `${before.name} → ${after.name}`;
  const fields: string[] = [];
  if (before.fps !== after.fps) fields.push(`Frame rate: ${before.fps} → ${after.fps} fps`);
  if (before.aspectRatio !== after.aspectRatio) fields.push(`Format: ${before.aspectRatio} → ${after.aspectRatio}`);
  if (targetRuntimeSec(before) !== targetRuntimeSec(after)) fields.push(`Duration: ${targetRuntimeSec(before)} → ${targetRuntimeSec(after)} seconds`);
  if (fields.length) return fields.join(' · ');
  const ids = [...new Set([...Object.keys(before.nodes), ...Object.keys(after.nodes)])]
    .filter(id => JSON.stringify(before.nodes[id]) !== JSON.stringify(after.nodes[id]));
  if (ids.length) return ids.slice(0, 3).map(id => {
    const previous = before.nodes[id], next = after.nodes[id];
    if (!previous) return `${next.stage} added to the graph`;
    if (!next) return `${previous.stage} removed from the graph`;
    const changes: string[] = [];
    if (JSON.stringify(previous.position) !== JSON.stringify(next.position)) changes.push('position');
    if (
      previous.prompt !== next.prompt ||
      previous.artifacts.textContent !== next.artifacts.textContent ||
      previous.artifacts.pitch !== next.artifacts.pitch ||
      previous.artifacts.logLine !== next.artifacts.logLine ||
      answersText(previous.artifacts.ideaTurns) !== answersText(next.artifacts.ideaTurns) ||
      previous.artifacts.synopsis !== next.artifacts.synopsis ||
      previous.artifacts.payoff !== next.artifacts.payoff ||
      previous.artifacts.angle !== next.artifacts.angle
    ) changes.push('text');
    if (previous.title !== next.title) changes.push('name');
    if (previous.plannedDurationSec !== next.plannedDurationSec) changes.push('duration');
    if (previous.modelEngine !== next.modelEngine || previous.modelName !== next.modelName) changes.push('model');
    if (JSON.stringify(previous.treatment) !== JSON.stringify(next.treatment)) changes.push('treatment');
    if (previous.artifacts.feel !== next.artifacts.feel || previous.artifacts.pace !== next.artifacts.pace) changes.push('tone');
    if (JSON.stringify(previous.lookShift) !== JSON.stringify(next.lookShift)) changes.push('look shift');
    return `${next.title}: ${changes.length ? changes.join(', ') : 'content or settings'} changed`;
  }).join(' · ');
  return describeProjectChange(before, after);
}
/** Called within the project's write lock. Metadata is published after its immutable snapshot. */
export async function recordProjectHistory(project: FilmProject, label: string, kind: ProjectHistoryEntry['kind'], detail?: string, restoredFromId?: string) {
  const content = JSON.stringify(project, null, 2);
  const id = createHash('sha256').update(content).digest('hex');
  const folder = path.join(project.projectRoot, '.studio', 'history');
  await fs.mkdir(folder, { recursive: true });
  const metadata = path.join(folder, `${id}.meta.json`);
  let previous: ProjectHistoryEntry | undefined;
  try { previous = JSON.parse(await fs.readFile(metadata, 'utf8')); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  if (previous && (kind === 'automatic' || previous.kind === 'manual')) return previous;
  const entry: ProjectHistoryEntry = { id, revision: project.revision ?? 0, savedAt: previous?.savedAt ?? new Date().toISOString(), label: previous?.label ?? label, kind, ...(previous?.restoredFromId || restoredFromId ? { restoredFromId: previous?.restoredFromId ?? restoredFromId } : {}), ...(previous?.detail || detail ? { detail: previous?.detail ?? detail } : {}), ...(previous?.traceId ?? currentTraceId() ? { traceId: previous?.traceId ?? currentTraceId() } : {}) };
  if (!previous) await atomicWrite(path.join(folder, `${id}.json`), content);
  await atomicWrite(metadata, JSON.stringify(entry, null, 2));
  return entry;
}
export async function listProjectHistory(project: FilmProject): Promise<ProjectHistoryEntry[]> {
  const folder = path.join(project.projectRoot, '.studio', 'history');
  let files: string[];
  try { files = await fs.readdir(folder); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []; throw error; }
  const entries = await Promise.all(files.filter(file => /^[a-f0-9]{64}\.json$/.test(file)).map(async file => {
    const id = file.slice(0, -5);
    try {
      const snapshot = JSON.parse(await fs.readFile(path.join(folder, file), 'utf8'));
      if (snapshot.id !== project.id || !Number.isInteger(snapshot.revision ?? 0)
        || (snapshot.revision ?? 0) > (project.revision ?? 0)) return undefined;
      try {
        const entry = JSON.parse(await fs.readFile(path.join(folder, `${id}.meta.json`), 'utf8'));
        if (entry?.id !== id || entry.revision !== (snapshot.revision ?? 0) || typeof entry.label !== 'string'
          || !['automatic', 'manual'].includes(entry.kind) || !Number.isFinite(Date.parse(entry.savedAt))
          || (entry.detail !== undefined && typeof entry.detail !== 'string')
          || (entry.restoredFromId !== undefined && !/^[a-f0-9]{64}$/.test(entry.restoredFromId))) return undefined;
        return entry as ProjectHistoryEntry;
      }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return undefined;
        const stat = await fs.stat(path.join(folder, file));
        return { id, revision: snapshot.revision ?? 0, savedAt: stat.mtime.toISOString(), label: 'Saved project', kind: 'manual' as const };
      }
    } catch { return undefined; } // One damaged historical entry must not hide other recoverable entries.
  }));
  return entries.filter((entry): entry is ProjectHistoryEntry => Boolean(entry))
    .sort((a, b) => b.revision - a.revision || b.savedAt.localeCompare(a.savedAt));
}

/** Read only an authentic snapshot belonging to this project; never trust a path from the client. */
export async function readProjectHistorySnapshot(project: FilmProject, id: string): Promise<FilmProject> {
  if (!/^[a-f0-9]{64}$/.test(id)) throw Object.assign(new Error('Invalid history version.'), { statusCode: 400 });
  let content: string;
  try { content = await fs.readFile(path.join(project.projectRoot, '.studio', 'history', `${id}.json`), 'utf8'); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw Object.assign(new Error('This saved version is no longer available.'), { statusCode: 404 });
    throw error;
  }
  if (createHash('sha256').update(content).digest('hex') !== id) throw Object.assign(new Error('This saved version is damaged. The current project was preserved.'), { statusCode: 422 });
  const snapshot = JSON.parse(content) as FilmProject;
  if (snapshot.id !== project.id || (snapshot.revision ?? 0) > (project.revision ?? 0)) throw Object.assign(new Error('This version does not belong to the current project history.'), { statusCode: 422 });
  return snapshot;
}


export function currentHistoryEntryId(entries: ProjectHistoryEntry[], revision: number): string | undefined {
  let entry = entries.find(item => item.revision === revision);
  const visited = new Set<string>();
  while (entry?.restoredFromId && !visited.has(entry.id)) {
    visited.add(entry.id);
    const source = entries.find(item => item.id === entry!.restoredFromId);
    if (!source) return entry.restoredFromId;
    entry = source;
  }
  return entry?.id;
}
