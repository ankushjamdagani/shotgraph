import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ProjectService } from '../../src/services/projectService.js';
import { saveProjectPoint } from '../../src/services/projectSavePoints.js';
import { listProjectHistory, currentHistoryEntryId } from '../../src/services/projectHistory.js';
import { previewProjectHistory, restoreProjectHistory } from '../../src/services/projectHistoryActions.js';
const roots: string[] = [];
afterEach(async () => { await Promise.all(roots.splice(0).map(root => fs.rm(root, { recursive: true, force: true }))); });
async function fixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'shotgraph-history-'));
  roots.push(root);
  const project = await ProjectService.initProject(root, 'Original film', { initGit: false, basePresetId: 'naturalist_doc' });
  const saved = await saveProjectPoint(root, project.revision ?? 0);
  return { root, project, id: saved.savePoint.id };
}
describe('actionable history', () => {
  it('restores a complete state as a new revision and protects the state being replaced', async () => {
    const { root, project, id } = await fixture();
    const nodeId = Object.keys(project.nodes)[0];
    const originalPrompt = project.nodes[nodeId].prompt;
    project.name = 'Later title'; project.nodes[nodeId].prompt = 'Later script';
    await ProjectService.saveProject(project);
    const previousRevision = project.revision!;
    const restored = await restoreProjectHistory(root, id, previousRevision);
    expect(restored).toMatchObject({ id: project.id, projectRoot: root, name: 'Original film', revision: previousRevision + 1 });
    expect(restored.nodes[nodeId].prompt).toBe(originalPrompt);
    expect((await ProjectService.loadProject(root)).name).toBe('Original film');
    const history = await listProjectHistory(restored);
    expect(history.some(entry => entry.revision === previousRevision && entry.kind === 'manual')).toBe(true);
    expect(history[0].label).toBe('Returned to a saved edit');
    expect(currentHistoryEntryId(history, restored.revision!)).toBe(id);
    expect(history.some(entry => entry.id === id)).toBe(true);
  });
  it('previews without changing the live project and reports missing media', async () => {
    const { root, project } = await fixture();
    project.nodes[Object.keys(project.nodes)[0]].artifacts.mediaUrl = 'assets/missing-take.mp4';
    await ProjectService.saveProject(project);
    const saved = await saveProjectPoint(root, project.revision ?? 0);
    project.name = 'Current film'; await ProjectService.saveProject(project);
    const livePath = path.join(root, '.studio/project.json');
    const before = await fs.readFile(livePath, 'utf8');
    const preview = await previewProjectHistory(root, saved.savePoint.id);
    expect(preview.summary.name).toBe('Original film');
    expect(preview.changes).toContain('Project name: Current film → Original film');
    expect(preview.missingMedia).toContain('assets/missing-take.mp4');
    expect(await fs.readFile(livePath, 'utf8')).toBe(before);
  });
  it('rejects stale restores, malformed identifiers, and damaged snapshots without changing the project', async () => {
    const { root, project, id } = await fixture();
    project.name = 'Keep current'; await ProjectService.saveProject(project);
    await expect(restoreProjectHistory(root, id, 0)).rejects.toMatchObject({ statusCode: 409 });
    await expect(previewProjectHistory(root, '../project')).rejects.toMatchObject({ statusCode: 400 });
    await fs.appendFile(path.join(root, '.studio/history', id + '.json'), ' ');
    await expect(restoreProjectHistory(root, id, project.revision!)).rejects.toMatchObject({ statusCode: 422 });
    expect((await ProjectService.loadProject(root)).name).toBe('Keep current');
  });
  it('does not restore over live generation jobs', async () => {
    const { root, project, id } = await fixture();
    project.nodes[Object.keys(project.nodes)[0]].metadata.status = 'generating';
    await ProjectService.saveProject(project);
    await expect(restoreProjectHistory(root, id, project.revision!)).rejects.toMatchObject({ statusCode: 409 });
    expect((await ProjectService.loadProject(root)).revision).toBe(project.revision);
  });
  it('opens a historical state as an independent copy without sharing media or restarting jobs', async () => {
    const { root, project } = await fixture();
    await fs.writeFile(path.join(root, 'assets', 'take.mp4'), 'media');
    project.nodes[Object.keys(project.nodes)[0]].metadata.status = 'generating';
    await ProjectService.saveProject(project);
    const saved = await saveProjectPoint(root, project.revision!);
    project.name = 'Current film'; project.nodes[Object.keys(project.nodes)[0]].metadata.status = 'idle';
    await ProjectService.saveProject(project);
    const copy = await ProjectService.duplicateProject(root, { historyId: saved.savePoint.id, revision: project.revision });
    roots.push(copy.projectRoot);
    expect(copy.name).toBe('Original film copy');
    expect(copy.id).not.toBe(project.id);
    expect(Object.values(copy.nodes).some(node => node.metadata.status === 'generating')).toBe(false);
    await fs.writeFile(path.join(copy.projectRoot, 'assets', 'take.mp4'), 'changed');
    expect(await fs.readFile(path.join(root, 'assets', 'take.mp4'), 'utf8')).toBe('media');
    expect((await ProjectService.loadProject(root)).name).toBe('Current film');
  });
  it('moves backward and forward without losing the original entries or the persistent cursor', async () => {
    const { root, project, id } = await fixture();
    project.name = 'Later direction'; await ProjectService.saveProject(project);
    const later = (await listProjectHistory(project)).find(entry => entry.revision === project.revision)!;
    const earlierState = await restoreProjectHistory(root, id, project.revision!);
    expect(currentHistoryEntryId(await listProjectHistory(earlierState), earlierState.revision!)).toBe(id);
    const laterState = await restoreProjectHistory(root, later.id, earlierState.revision!);
    expect(laterState.name).toBe('Later direction');
    const history = await listProjectHistory(laterState);
    expect(currentHistoryEntryId(history, laterState.revision!)).toBe(later.id);
    expect(history.filter(entry => !entry.restoredFromId)).toHaveLength(2);
    laterState.name = 'New edit after moving'; await ProjectService.saveProject(laterState);
    const edited = await listProjectHistory(laterState);
    expect(currentHistoryEntryId(edited, laterState.revision!)).toBe(edited[0].id);
  });

});
