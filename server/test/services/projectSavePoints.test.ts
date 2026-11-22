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
  const project = await ProjectService.initProject(root, 'Save fixture', { initGit: false });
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
