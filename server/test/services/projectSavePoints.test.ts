import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ProjectService } from '../../src/services/projectService.js';
import { saveProjectPoint } from '../../src/services/projectSavePoints.js';
const roots: string[] = [];
afterEach(async () => { await Promise.all(roots.splice(0).map(root => fs.rm(root, { recursive: true, force: true }))); });
async function fixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'shotgraph-save-'));
  roots.push(root);
  const project = await ProjectService.initProject(root, 'Save fixture', { initGit: false, basePresetId: 'naturalist_doc' });
  return { root, project };
}
describe('explicit project save points', () => {
  it('keeps immutable snapshots, deduplicates unchanged saves, and does not advance project revisions', async () => {
    const { root, project } = await fixture();
    const first = await saveProjectPoint(root, project.revision ?? 0);
    const repeated = await saveProjectPoint(root, project.revision ?? 0);
    expect(repeated.savePoint).toEqual(first.savePoint);
    expect(repeated.project.revision).toBe(project.revision);
    project.name = 'Revised title';
    await ProjectService.saveProject(project);
    const next = await saveProjectPoint(root, project.revision ?? 0);
    expect(next.savePoint.id).not.toBe(first.savePoint.id);
    const original = JSON.parse(await fs.readFile(path.join(root, '.studio', 'history', first.savePoint.id + '.json'), 'utf8'));
    expect(original.name).toBe('Save fixture');
    expect(JSON.parse(await fs.readFile(path.join(root, '.studio', 'history', 'last-explicit-save.json'), 'utf8'))).toEqual(next.savePoint);
  });
  it('rejects stale saves before creating a marker', async () => {
    const { root, project } = await fixture();
    project.name = 'New revision';
    await ProjectService.saveProject(project);
    await expect(saveProjectPoint(root, (project.revision ?? 0) - 1)).rejects.toMatchObject({ statusCode: 409 });
    await expect(fs.access(path.join(root, '.studio', 'history', 'last-explicit-save.json'))).rejects.toThrow();
  });
});

it('lists automatic edits and explicit saves without duplicate revisions, including legacy snapshots', async () => {
  const { listProjectHistory } = await import('../../src/services/projectHistory.js');
  const { root, project } = await fixture();
  project.name = 'A new title';
  await ProjectService.saveProject(project);
  let history = await listProjectHistory(project);
  expect(history[0]).toMatchObject({ revision: project.revision, label: 'Renamed project', kind: 'automatic', detail: 'Save fixture → A new title' });
  expect(history).toHaveLength(2);
  const editTime = history[0].savedAt;
  await saveProjectPoint(root, project.revision ?? 0);
  history = await listProjectHistory(project);
  expect(history).toHaveLength(2);
  expect(history[0].kind).toBe('manual');
  expect(history[0].savedAt).toBe(editTime);
  await fs.rm(path.join(root, '.studio/history', history[0].id + '.meta.json'));
  expect((await listProjectHistory(project))[0]).toMatchObject({ revision: project.revision, kind: 'manual' });
});

it('saves an independent named copy and refuses existing and nested destinations', async () => {
  const { root, project } = await fixture();
  await fs.writeFile(path.join(root, 'assets', 'take.mp4'), 'source media');
  const destination = path.join(root, '..', path.basename(root) + '-save-as');
  roots.push(destination);
  const copy = await ProjectService.duplicateProject(root, { name: 'Alternate film', destination, revision: project.revision ?? 0 });
  expect(copy.id).not.toBe(project.id);
  expect(copy.name).toBe('Alternate film');
  expect(copy.projectRoot).toBe(await fs.realpath(destination));
  await fs.writeFile(path.join(destination, 'assets', 'take.mp4'), 'copy changed');
  expect(await fs.readFile(path.join(root, 'assets', 'take.mp4'), 'utf8')).toBe('source media');
  await expect(ProjectService.duplicateProject(root, { destination })).rejects.toMatchObject({ statusCode: 409 });
  expect(await fs.readFile(path.join(destination, 'assets', 'take.mp4'), 'utf8')).toBe('copy changed');
  await expect(ProjectService.duplicateProject(root, { destination: path.join(root, 'nested') })).rejects.toMatchObject({ statusCode: 400 });
});
