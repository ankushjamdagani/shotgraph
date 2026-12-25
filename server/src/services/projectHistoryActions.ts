import { storyText } from '../domain/story.js';
import { answersText } from '../domain/idea.js';
import fs from 'node:fs/promises';
import { ProjectService, type FilmProject } from './projectService.js';
import { targetRuntimeSec } from '../domain/creativeBrief.js';
import { readProjectFormat } from './projectFormat.js';
import { validateProject } from './projectValidation.js';
import { containedPath } from './fileSafety.js';
import { listMediaJobs } from './comfyWorkflows.js';
import { forgetUndo } from './projectUndo.js';
import { listProjectHistory, readProjectHistorySnapshot, recordProjectHistory } from './projectHistory.js';

export async function historyAuthoringState(snapshot: FilmProject, current: FilmProject): Promise<FilmProject> {
  const restored = readProjectFormat(structuredClone(snapshot));
  restored.id = current.id;
  restored.projectRoot = current.projectRoot;
  restored.revision = current.revision ?? 0;
  for (const node of Object.values(restored.nodes)) {
    if (node.metadata.status === 'generating') node.metadata = { ...node.metadata, status: 'idle' };
  }
  validateProject(restored);
  return restored;
}
function changedEntities(before: Record<string, unknown>, after: Record<string, unknown>) {
  const ids = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...ids].filter(id => JSON.stringify(before[id]) !== JSON.stringify(after[id])).length;
}
export async function previewProjectHistory(root: string, historyId: string) {
  const current = await ProjectService.loadProject(root, { trackOpened: false });
  const raw = await readProjectHistorySnapshot(current, historyId);
  const snapshot = await historyAuthoringState(raw, current);
  const entries = await listProjectHistory(current);
  const entry = entries.find(item => item.id === historyId);
  if (!entry) throw Object.assign(new Error('This saved version is unavailable.'), { statusCode: 404 });
  const changes: string[] = [];
  if (snapshot.name !== current.name) changes.push(`Project name: ${current.name} → ${snapshot.name}`);
  if (snapshot.fps !== current.fps) changes.push(`Frame rate: ${current.fps} → ${snapshot.fps} fps`);
  if (snapshot.aspectRatio !== current.aspectRatio) changes.push(`Format: ${current.aspectRatio} → ${snapshot.aspectRatio}`);
  if (targetRuntimeSec(snapshot) !== targetRuntimeSec(current)) changes.push(`Target duration: ${targetRuntimeSec(current)} → ${targetRuntimeSec(snapshot)} seconds`);
  const nodes = changedEntities(current.nodes, snapshot.nodes);
  if (nodes) changes.push(`${nodes} node${nodes === 1 ? '' : 's'} added, removed, or changed`);
  if (JSON.stringify(current.scenes) !== JSON.stringify(snapshot.scenes)
    || JSON.stringify(current.timelines) !== JSON.stringify(snapshot.timelines)) changes.push('Scene order, shot placements, or take selections differ');
  if (JSON.stringify(current.edges) !== JSON.stringify(snapshot.edges)) changes.push('Graph connections differ');
  if (JSON.stringify(current.stickyNotes) !== JSON.stringify(snapshot.stickyNotes)) changes.push('Director notes differ');
  if (JSON.stringify(current.styleTokens) !== JSON.stringify(snapshot.styleTokens)
    || current.styleMarkdown !== snapshot.styleMarkdown) changes.push('Project style differs');
  if (!changes.length && [...new Set([...Object.keys(current), ...Object.keys(snapshot)])]
    .filter(key => !['revision', 'projectRoot', 'id'].includes(key))
    .some(key => JSON.stringify((current as any)[key]) !== JSON.stringify((snapshot as any)[key]))) {
    changes.push('Other project settings or references differ');
  }
  const references = new Set<string>();
  const collect = (value: unknown): void => {
    if (typeof value === 'string' && /^(assets|raw_footage|compositions)\//.test(value)) references.add(value);
    else if (Array.isArray(value)) value.forEach(collect);
    else if (value && typeof value === 'object') Object.values(value).forEach(collect);
  };
  collect(snapshot);
  const missingMedia: string[] = [];
  await Promise.all([...references].map(async reference => {
    try { await fs.access(containedPath(root, reference)); } catch { missingMedia.push(reference); }
  }));
  return {
    entry,
    currentRevision: current.revision ?? 0,
    summary: { name: snapshot.name, fps: snapshot.fps, aspectRatio: snapshot.aspectRatio,
      targetDurationSec: targetRuntimeSec(snapshot), nodeCount: Object.keys(snapshot.nodes).length,
      sceneNames: snapshot.scenes.map(scene => scene.name),
      texts: Object.values(snapshot.nodes).filter(node => ['ideation', 'story', 'script'].includes(node.stage))
        .map(node => ({
          title: node.title,
          text: (
            node.stage === 'ideation'
              ? [node.artifacts.pitch || node.artifacts.logLine || node.prompt, answersText(node.artifacts.ideaTurns)].filter(Boolean).join('\n\n')
              : node.stage === 'story'
                ? storyText(node.artifacts) || node.prompt || ''
                : node.artifacts.textContent || node.prompt || ''
          ).slice(0, 1500),
        })).filter(item => item.text).slice(0, 5) },
    changes, missingMedia: missingMedia.sort(),
  };
}
export async function restoreProjectHistory(root: string, historyId: string, revision: number) {
  const current = await ProjectService.loadProject(root, { trackOpened: false });
  if ((current.revision ?? 0) !== revision) throw Object.assign(new Error('The project changed. Review the latest state before restoring.'), { statusCode: 409 });
  const snapshot = await readProjectHistorySnapshot(current, historyId);
  const restored = await historyAuthoringState(snapshot, current);
  await ProjectService.saveProject(restored, undefined, {
    historyLabel: 'Returned to a saved edit',
    restoredFromId: historyId,
    historyDetail: 'Restored a saved project state. Later versions remain in History.',
    // Under the write lock, so an undo that waits for it finds its steps gone.
    onCommitted: () => forgetUndo(restored.id),
    beforePersist: async existing => {
      if (Object.values(existing.nodes).some(node => node.metadata.status === 'generating')
        || (await listMediaJobs(existing)).some(job => !['complete', 'failed'].includes(job.status))) {
        throw Object.assign(new Error('Wait for active generation jobs to finish before restoring a version.'), { statusCode: 409 });
      }
      await recordProjectHistory(existing, 'Saved before returning to an edit', 'manual', 'Safety save created before restoring a historical version.');
    },
  });
  return restored;
}
