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
  // The copy carries its own idea, which becomes the film's idea once it is active.
  const kept = await ProjectService.loadProject(project.projectRoot);
  kept.nodes[copy.storyId].artifacts.writingIdea!.pitch = 'The kept idea.';
  await ProjectService.saveProject(kept);

  const { impact } = await post(project.id, 'graph-deletion', { nodeIds: [storyId], revision: await revision(), action: 'preview' });
  expect(impact.blocker).toBeUndefined();
  expect(impact.sceneIds.length).toBeGreaterThan(0);

  const { project: after } = await post(project.id, 'graph-deletion', { nodeIds: [storyId], revision: await revision(), action: 'remove' });
  expect(after.nodes[storyId]).toBeUndefined();
  expect(after.nodes[scriptId]).toBeUndefined();
  expect(after.activeStoryId).toBe(copy.storyId);
  expect(after.activeScriptId).toBe(copy.scriptId);
  const idea = (Object.values(after.nodes) as any[]).find((node) => node.stage === 'ideation');
  expect(idea.artifacts.pitch).toBe('The kept idea.');
  expect(after.nodes[copy.storyId].artifacts.writingIdea).toBeUndefined();

  // The last story leaves none behind, and none of its scripts.
  const { project: empty } = await post(project.id, 'graph-deletion', { nodeIds: [copy.storyId], revision: await revision(), action: 'remove' });
  expect(empty.activeStoryId).toBeUndefined();
  expect((Object.values(empty.nodes) as any[]).filter((node) => ['story', 'script', 'scene'].includes(node.stage))).toEqual([]);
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
