import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { ProjectService } from '../../src/services/projectService.js';
import { runModelJson } from '../../src/runners/modelRunner.js';

vi.mock('../../src/runners/modelRunner.js', async importOriginal => ({
  ...await importOriginal<typeof import('../../src/runners/modelRunner.js')>(), runModelJson: vi.fn(),
}));

it('returns a scene draft without saving and accepts only an unchanged blocking base on stale revisions', async () => {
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
    vi.mocked(runModelJson).mockResolvedValueOnce(stage);
    const response = await app.inject({ method: 'POST', url: url + '/set/suggest', headers });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json().layout.objects[0].facingDeg).toBe(90);
    expect((await ProjectService.loadProject(project.projectRoot)).nodes.set.previsBlocking).toBeUndefined();
    const save = (blocking: unknown, base: unknown) => app.inject({ method: 'PUT', url: url + '/previs-blocking',
      headers, payload: { blocking, base, revision: 0 } });
    expect((await save({ objects: [{ ...first, endPosition: first.position }] }, null)).statusCode).toBe(422);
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
