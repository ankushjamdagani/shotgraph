import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { openFilmTimeline, populateFilmTimeline } from '../../src/services/filmTimeline.js';
import { ProjectService } from '../../src/services/projectService.js';

let app: typeof import('../../src/index.js').default;
let root: string;
let headers: Record<string, string>;

beforeAll(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'export-popover-'));
  vi.stubEnv('VERCEL', '1');
  app = (await import('../../src/index.js')).default;
  const host = { host: 'localhost:3030' };
  const session = await app.inject({ url: '/api/session', headers: host });
  headers = { ...host, 'x-studio-token': session.json().token };
}, 30_000);

afterAll(async () => {
  await app?.close();
  if (root) await fs.rm(root, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

it('the Export popover reads readiness per intent and keeps a history that turns stale when the cut changes', async () => {
  const project = await ProjectService.initProject(path.join(root, 'film'), 'film', { initGit: false, basePresetId: 'naturalist_doc' });
  openFilmTimeline(project);
  populateFilmTimeline(project);
  await ProjectService.saveProject(project);
  const cutId = project.activeWorkingCutId!;
  const status = async () => {
    const response = await app.inject({ url: `/api/projects/${project.id}/export-status?cutId=${cutId}`, headers });
    expect(response.statusCode, response.body).toBe(200);
    return response.json();
  };
  let result = await status();
  // The sample cut is all stand-ins: fine for a review export, blocked for a master.
  expect(result.readiness.offline.blocker).toBeUndefined();
  expect(result.readiness.offline.warnings.join(' ')).toMatch(/stand-in/);
  expect(result.readiness.master.blocker).toBeTruthy();
  expect(result.history).toEqual([]);
  expect(result.output).toMatchObject({ width: expect.any(Number), fps: expect.any(Number) });

  const loaded = await ProjectService.loadProject(project.projectRoot, { trackOpened: false });
  const exported = await app.inject({ method: 'POST', url: `/api/projects/${project.id}/timelines/${cutId}/source-export`, headers,
    payload: { revision: loaded.revision } });
  expect(exported.statusCode, exported.body).toBe(200);
  result = await status();
  expect(result.history).toHaveLength(1);
  expect(result.history[0]).toMatchObject({ format: 'source', detail: 'Source package', cutId, stale: false });
  expect(result.history[0].path).toMatch(/^exports\/composition\//);
  const reveal = await app.inject({ method: 'POST', url: `/api/projects/${project.id}/exports/${result.history[0].id}/reveal`, headers });
  expect(reveal.statusCode, reveal.body).toBe(200);

  const changed = await ProjectService.loadProject(project.projectRoot, { trackOpened: false });
  changed.timelines[cutId].colorSpace = 'rec2020';
  await ProjectService.saveProject(changed);
  result = await status();
  expect(result.history[0].stale).toBe(true);
});
