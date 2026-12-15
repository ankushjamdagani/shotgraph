import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ProjectService } from '../../src/services/projectService.js';
import { validateProject } from '../../src/services/projectValidation.js';

let app: typeof import('../../src/index.js').default;
let root: string;
let headers: Record<string, string>;

beforeAll(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-action-models-'));
  vi.stubEnv('VERCEL', '1');
  app = (await import('../../src/index.js')).default;
  const host = { host: 'localhost:3030' };
  const session = await app.inject({ url: '/api/session', headers: host });
  expect(session.statusCode, session.body).toBe(200);
  headers = { ...host, 'x-studio-token': session.json().token };
}, 30_000);

afterAll(async () => {
  await app?.close();
  if (root) await fs.rm(root, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

describe('PATCH /api/projects/:id/ai/action-models & projectValidation', () => {
  it('validates action keys and catalog membership, and allows clearing with null', async () => {
    const project = await ProjectService.initProject(path.join(root, 'film'), 'film', {
      initGit: false,
      basePresetId: 'naturalist_doc',
    });

    const unknownAction = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${project.id}/ai/action-models`,
      headers,
      payload: { revision: project.revision ?? 0, action: 'unknown.action', modelId: 'engine:claude-cli' },
    });
    expect(unknownAction.statusCode).toBe(400);

    const nonCatalogModel = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${project.id}/ai/action-models`,
      headers,
      payload: { revision: project.revision ?? 0, action: 'idea.sharpen', modelId: 'engine:nonexistent' },
    });
    expect(nonCatalogModel.statusCode).toBe(400);

    const validPatch = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${project.id}/ai/action-models`,
      headers,
      payload: { revision: project.revision ?? 0, action: 'idea.sharpen', modelId: ' engine:claude-cli ' },
    });
    expect(validPatch.statusCode, validPatch.body).toBe(200);
    const updated = validPatch.json().project;
    expect(updated.aiActionModels).toEqual({ 'idea.sharpen': 'engine:claude-cli' });

    const clearPatch = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${project.id}/ai/action-models`,
      headers,
      payload: { revision: updated.revision ?? 0, action: 'idea.sharpen', modelId: null },
    });
    expect(clearPatch.statusCode, clearPatch.body).toBe(200);
    expect(clearPatch.json().project.aiActionModels).toBeUndefined();
  });

  it('validates aiActionModels as a closed schema while allowing disappeared catalog ids on load', async () => {
    const project = await ProjectService.initProject(path.join(root, 'film-val'), 'film-val', {
      initGit: false,
      basePresetId: 'naturalist_doc',
    });

    project.aiActionModels = { 'keyframe.generate': 'workflow:removed-workflow-id' };
    expect(() => validateProject(project)).not.toThrow();

    (project.aiActionModels as Record<string, string>)['not.a.real.action'] = 'engine:claude-cli';
    expect(() => validateProject(project)).toThrow();
  });
});
