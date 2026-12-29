import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, vi } from 'vitest';
import type { ScreenplayScene } from '../../src/domain/screenplay.js';
import { ProjectService, type FilmProject } from '../../src/services/projectService.js';

let app: typeof import('../../src/index.js').default;
let root: string;
let headers: Record<string, string>;
let counter = 0;
export const SCRIPT_ID = 'node_scene_01_v1';

/** Call it at the top of a test file. */
export function useApp() {
beforeAll(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'project-undo-'));
  vi.stubEnv('VERCEL', '1');
  app = (await import('../../src/index.js')).default;
  headers = { host: 'localhost:3030' };
  headers['x-studio-token'] = (await app.inject({ url: '/api/session', headers })).json().token;
}, 30_000);
afterAll(async () => {
  await app?.close();
  if (root) await fs.rm(root, { recursive: true, force: true });
  vi.unstubAllEnvs();
});
}

/** The sample film, and tabs that have it open. */
export async function film() {
  counter += 1;
  const body = (await app.inject({
    method: 'POST', url: '/api/projects/create', headers,
    payload: { name: `Undo ${counter}`, path: path.join(root, `undo-${counter}`), basePresetId: 'naturalist_doc', emptyDAG: false },
  })).json();
  const { id, projectRoot } = (body.project ?? body) as FilmProject;
  const load = () => ProjectService.loadProject(projectRoot);
  const change = (updater: (project: FilmProject) => void) => ProjectService.mutateProject(projectRoot, updater);
  const tab = (name: string) => {
    const mine = { ...headers, 'x-studio-session': `session-${name}-${counter}` };
    const send = (method: 'POST' | 'PATCH' | 'PUT' | 'DELETE', url: string, payload?: object, extra = {}) =>
      app.inject({ method, url: url.startsWith('/tree/') ? `/api${url}` : `/api/projects/${id}${url}`, headers: { ...mine, ...extra }, payload });
    const history = async () => (await app.inject({ url: `/api/projects/${id}/undo`, headers: mine })).json().history as Record<'undo' | 'redo', { id: string; label: string } | undefined>;
    const step = async (direction: 'undo' | 'redo') => send('POST', '/undo', { direction, stepId: (await history())[direction]?.id ?? 'none' });
    const script = async (edit: (scenes: ScreenplayScene[]) => ScreenplayScene[] | void, more = {}, extra = {}) => {
      const { metadata: _metadata, ...artifacts } = structuredClone((await load()).nodes[SCRIPT_ID].artifacts);
      const scenes = edit(artifacts.scenes!) ?? artifacts.scenes;
      const res = await send('PATCH', `/nodes/${SCRIPT_ID}`, { artifacts: { ...artifacts, scenes }, ...more }, extra);
      expect(res.statusCode, res.body).toBe(200);
    };
    return { send, history, step, script };
  };
  // The first save fills in what the sample leaves out.
  await tab('setup').script(() => undefined);
  const get = async (url: string) => (await app.inject({ url: `/api/projects/${id}${url}`, headers })).json();
  return { id, projectRoot, load, change, get, me: tab('a'), other: tab('b') };
}

/** Everything a step may change. */
export const content = (project: FilmProject) => JSON.parse(JSON.stringify({ ...project, revision: 0, activePathNodeIds: 0 },
  (key, value) => (key === 'traceHistory' || key === 'updatedAt' || (key === 'metadata' && Object.keys(value).every((entry) => entry === 'traceHistory')) ? undefined : value)));
