import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { ProjectService } from '../../src/services/projectService.js';

it('saves starting positions, and accepts only an unchanged blocking base on stale revisions', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'stage-route-'));
  vi.stubEnv('VERCEL', '1');
  const app = (await import('../../src/index.js')).default;
  try {
    const host = { host: 'localhost:3030' };
    const session = await app.inject({ url: '/api/session', headers: host });
    const headers = { ...host, 'x-studio-token': session.json().token };
    const project = await ProjectService.initProject(path.join(root, 'project'), 'Stage', {
      initGit: false, basePresetId: 'naturalist_doc',
    });
    const script = Object.values(project.nodes).find(node => node.stage === 'script')!;
    // Scene nodes belong to a Script scene: give "stage" its own.
    script.artifacts.scenes = [...script.artifacts.scenes!, {
      ...script.artifacts.scenes![0], id: 'sc_stage', elements: [{ id: 'act_stage', kind: 'action', description: 'Stage.' }],
    }];
    project.nodes.stage = { ...script, stage: 'scene', id: 'stage', parentId: script.id, modelEngine: 'codex-cli', artifacts: { scriptSceneId: 'sc_stage' } };
    // The Previs holds the Scene's set.
    project.nodes.set = { ...project.nodes.stage, stage: 'previs', type: 'previs.threejs', id: 'set', parentId: 'stage', artifacts: {}, previsShots: {} };
    await ProjectService.saveProject(project);
    const url = `/api/projects/${project.id}/nodes/set`;
    const first = { name: 'A', shape: 'box', color: '#abcdef', size: [1, 2, 1], position: [0, 1, 0] };
    const stage = { objects: [{ ...first, lookAt: 'B' }, { ...first, name: 'B', position: [1, 1, 0] }], axis: { a: 'A', b: 'B' } };
    const save = (blocking: unknown, base: unknown) => app.inject({ method: 'PUT', url: url + '/previs-blocking',
      headers, payload: { blocking, base, revision: 0 } });
    expect((await save({ objects: [{ ...first, endPosition: first.position }] }, null)).statusCode).toBe(422);
    const wall = await save({ objects: [{ ...first, name: 'Wall', kind: 'wall' }] }, null);
    expect([wall.statusCode, wall.json().error]).toEqual([422, 'Walls, buildings and roads belong to the 3D set of the place.']);
    const saved = await save(stage, null);
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.json().project.nodes.set.previsBlocking.objects[0].facingDeg).toBe(90);
    expect((await save({ objects: [] }, null)).statusCode).toBe(409);
    expect((await save({ objects: [] }, saved.json().project.nodes.set.previsBlocking)).statusCode).toBe(200);
  } finally {
    await app.close();
    vi.unstubAllEnvs();
    await fs.rm(root, { recursive: true, force: true });
  }
}, 30000);
