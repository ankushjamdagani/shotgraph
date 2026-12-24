import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { ProjectService } from '../../src/services/projectService.js';

let app: typeof import('../../src/index.js').default;
let root: string;
let headers: Record<string, string>;

beforeAll(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'story-deletion-'));
  vi.stubEnv('VERCEL', '1');
  app = (await import('../../src/index.js')).default;
  const host = { host: 'localhost:3030' };
  const session = await app.inject({ url: '/api/session', headers: host });
  headers = { ...host, 'x-studio-token': session.json().token };
}, 30_000);

afterAll(async () => {
  await app?.close();
  await fs.rm(root, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

const post = async (id: string, route: string, payload: object) => {
  const res = await app.inject({ method: 'POST', url: `/api/projects/${id}/${route}`, headers, payload });
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
};

it('deletes a story with its script and scenes, and hands over to the story that is left', async () => {
  const project = await ProjectService.initProject(path.join(root, 'branch'), 'Branch', { initGit: false, basePresetId: 'naturalist_doc' });
  const storyId = project.activeStoryId!;
  const scriptId = project.activeScriptId!;
  const revision = async () => (await ProjectService.loadProject(project.projectRoot)).revision ?? 0;
  const copy = await post(project.id, 'writing/drafts', { revision: await revision(), name: 'Kept', storyId, scriptId });
  // The copy is in use as soon as it is made. The first story keeps its own idea, which comes back with it.
  expect(copy.project.activeStoryId).toBe(copy.storyId);
  expect(copy.project.activeScriptId).toBe(copy.scriptId);
  const kept = await ProjectService.loadProject(project.projectRoot);
  kept.nodes[storyId].artifacts.writingIdea!.pitch = 'The kept idea.';
  await ProjectService.saveProject(kept);

  const { impact } = await post(project.id, 'graph-deletion', { nodeIds: [copy.storyId], revision: await revision(), action: 'preview' });
  expect(impact.blocker).toBeUndefined();
  expect(impact.sceneIds.length).toBeGreaterThan(0);

  const { project: after } = await post(project.id, 'graph-deletion', { nodeIds: [copy.storyId], revision: await revision(), action: 'remove' });
  expect(after.nodes[copy.storyId]).toBeUndefined();
  expect(after.nodes[copy.scriptId]).toBeUndefined();
  expect(after.activeStoryId).toBe(storyId);
  expect(after.activeScriptId).toBe(scriptId);
  const idea = (Object.values(after.nodes) as any[]).find((node) => node.stage === 'ideation');
  expect(idea.artifacts.pitch).toBe('The kept idea.');
  expect(after.nodes[storyId].artifacts.writingIdea).toBeUndefined();

  // The last story leaves none behind, and none of its scripts.
  const { project: empty } = await post(project.id, 'graph-deletion', { nodeIds: [storyId], revision: await revision(), action: 'remove' });
  expect(empty.activeStoryId).toBeUndefined();
  expect((Object.values(empty.nodes) as any[]).filter((node) => ['story', 'script', 'scene'].includes(node.stage))).toEqual([]);
});

it('gives three stories the idea each was written from, whichever is in use', async () => {
  const project = await ProjectService.initProject(path.join(root, 'ideas'), 'Ideas', { initGit: false, basePresetId: 'naturalist_doc' });
  const first = project.activeStoryId!;
  const load = () => ProjectService.loadProject(project.projectRoot);
  const revision = async () => (await load()).revision ?? 0;
  const pitch = async () => Object.values((await load()).nodes).find((node) => node.stage === 'ideation')!;
  const setPitch = async (text: string) => {
    const film = await load();
    Object.values(film.nodes).find((node) => node.stage === 'ideation')!.artifacts.pitch = text;
    await ProjectService.saveProject(film);
  };
  const use = async (id: string) => post(project.id, `nodes/${id}/activate-variant`, { revision: await revision() });
  await setPitch('At night.');
  const copy = await post(project.id, 'writing/drafts', { revision: await revision(), name: 'Dawn', storyId: first });
  await setPitch('At dawn.');
  const third = (await post(project.id, 'nodes', { stage: 'story', parentId: (await pitch()).id, title: 'Third', activate: true })).node.id;
  expect((await load()).activeStoryId).toBe(third);
  expect((await load()).activeScriptId).toBeUndefined();
  for (const [id, text] of [[first, 'At night.'], [copy.storyId, 'At dawn.'], [first, 'At night.'], [third, 'At dawn.']]) {
    await use(id);
    expect((await pitch()).artifacts.pitch).toBe(text);
  }
});

it('copies a script beside the one it came from', async () => {
  const project = await ProjectService.initProject(path.join(root, 'script'), 'Script', { initGit: false, basePresetId: 'naturalist_doc' });
  const source = project.nodes[project.activeScriptId!];
  const res = await app.inject({ method: 'POST', url: '/api/tree/branch', headers,
    payload: { projectId: project.id, parentNodeId: source.id, versionLabel: 'Script copy', prompt: source.prompt ?? '' } });
  expect(res.statusCode, res.body).toBe(200);
  const { node, project: after } = res.json();
  expect(node.parentId).toBe(source.parentId);
  expect(after.activeScriptId).toBe(source.id);
  expect(node.artifacts.scenes).toHaveLength(source.artifacts.scenes!.length);
  const scenes = (scriptId: string) => (Object.values(after.nodes) as any[]).filter((n) => n.stage === 'scene' && n.parentId === scriptId);
  expect(scenes(node.id)).toHaveLength(scenes(source.id).length);
});

it('deleting the last script closes its cut', async () => {
  const project = await ProjectService.initProject(path.join(root, 'last-script'), 'Last script', { initGit: false, basePresetId: 'naturalist_doc' });
  const opened = (await post(project.id, 'film-timeline', {})).project;
  expect(opened.timelines[opened.activeWorkingCutId].filmScriptId).toBe(project.activeScriptId);
  const { project: after } = await post(project.id, 'graph-deletion', { nodeIds: [project.activeScriptId], revision: opened.revision, action: 'remove' });
  expect(after.activeScriptId).toBeUndefined();
  expect(after.activeWorkingCutId).toBeUndefined();
});
