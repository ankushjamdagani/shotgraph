import { cameraOf } from '../helpers/cameras.js';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { ProjectService } from '../../src/services/projectService.js';
import { saveWorkflow, workflowSchema } from '../../src/services/comfyWorkflows.js';
import { shotApprovalState } from '../../src/services/frameFreshness.js';
import { takeFlag } from '../../src/domain/takeFreshness.js';
import { makeRehearsalCurrent, shotProject } from '../helpers/shotProject.js';

const PNG_1X1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

it('saves and clears extraDirection via shot-brief and keeps frames and takes across camera changes', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'shot-shoot-'));
  vi.stubEnv('VERCEL', '1');
  vi.stubEnv('STUDIO_HOME', path.join(root, '.home'));
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ Example: {} })));
  const app = (await import('../../src/index.js')).default;
  try {
    const host = { host: 'localhost:3030' };
    const session = await app.inject({ url: '/api/session', headers: host });
    const headers = { ...host, 'x-studio-token': session.json().token };

    const init = await ProjectService.initProject(root, 'Shoot', { initGit: false, basePresetId: 'naturalist_doc' });
    const base = shotProject();
    const project = makeRehearsalCurrent({
      ...init,
      ...base,
      id: init.id,
      schemaVersion: init.schemaVersion,
      revision: init.revision,
      projectRoot: root,
      edges: init.edges,
      timelines: init.timelines,
      scenes: [...init.scenes, ...base.scenes],
      assets: { ...init.assets, ...base.assets },
      nodes: { ...init.nodes, ...base.nodes },
    });
    await fs.mkdir(path.join(root, '.studio'), { recursive: true });
    await fs.mkdir(path.join(root, 'assets'), { recursive: true });
    await fs.writeFile(path.join(root, 'assets/frame_start.png'), Buffer.from(PNG_1X1, 'base64'));
    project.nodes.shot_1.keyframes!.takes[0].source = 'imported';
    project.nodes.shot_1.keyframes!.takes[0].mediaUrl = 'assets/frame_start.png';
    project.nodes.shot_1.keyframes!.approval = {
      startFrameId: 'frame_start',
      approvedAt: '2026-01-01T00:00:00Z',
    };
    project.nodes.take_1 = {
      id: 'take_1',
      stage: 'footage',
      parentId: 'shot_1',
      shotId: 'shot_1',
      title: 'Take 1',
      prompt: '',
      modelEngine: 'external',
      versionLabel: 'v1',
      artifacts: { mediaUrl: 'assets/take_1.mp4' },
      generatedAgainst: { startFrameId: 'frame_start', rehearsalId: 'rehearsal_1' },
      metadata: { status: 'ready', createdAt: '2026-01-01T00:00:00Z' },
    };
    project.nodes.take_2 = {
      id: 'take_2',
      stage: 'footage',
      parentId: 'shot_1',
      shotId: 'shot_1',
      title: 'Take 2',
      prompt: '',
      modelEngine: 'external',
      versionLabel: 'v1',
      artifacts: { mediaUrl: 'assets/take_2.mp4' },
      generatedAgainst: { startFrameId: 'frame_start', rehearsalId: 'rehearsal_1' },
      metadata: { status: 'ready', createdAt: '2026-01-02T00:00:00Z' },
    };
    const workflow = await saveWorkflow(project, workflowSchema.parse({
      name: 'Video',
      kind: 'video',
      workflow: { prompt: { class_type: 'Example', inputs: { text: '', image: '' } } },
      prompt: { nodeId: 'prompt', input: 'text' },
      reference: { nodeId: 'prompt', input: 'image' },
      outputNodeId: 'prompt',
    }));
    await ProjectService.saveProject(project);

    // A1: PATCH shot-brief sets and clears extraDirection
    const patchBrief = (extraDirection: string) => app.inject({
      method: 'PATCH',
      url: `/api/projects/${project.id}/nodes/shot_1/shot-brief`,
      headers,
      payload: { extraDirection, performanceBeatIds: [] },
    });
    const setRes = await patchBrief('  Slowly, glancing at the window  ');
    expect(setRes.statusCode, setRes.body).toBe(200);
    expect(setRes.json().brief.extraDirection).toBe('Slowly, glancing at the window');
    expect(setRes.json().brief.actionSource).toBeUndefined();
    expect(setRes.json().brief.planAction).toBeUndefined();

    const clearRes = await patchBrief('   ');
    expect(clearRes.statusCode, clearRes.body).toBe(200);
    expect(clearRes.json().brief.extraDirection).toBe('');
    expect((await ProjectService.loadProject(root)).nodes.shot_1.extraDirection).toBeUndefined();

    // A2: Camera re-approved -> frame flagged and its takes flagged
    const loaded = await ProjectService.loadProject(root);
    cameraOf(loaded.nodes.previs_1.previsShots!.panel_1).approvedRehearsal!.id = 'rehearsal_2';
    await ProjectService.saveProject(loaded);
    const pull1 = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/nodes/shot_1/pull-rehearsal`,
      headers,
      payload: { rehearsalId: 'rehearsal_2' },
    });
    expect(pull1.statusCode, pull1.body).toBe(200);
    const afterPull = await ProjectService.loadProject(root);
    expect(shotApprovalState(afterPull, afterPull.nodes.shot_1).status).toBe('reconfirm');
    expect(takeFlag(afterPull.nodes.shot_1, afterPull.nodes.take_1)).toBe('camera_changed');
    expect(takeFlag(afterPull.nodes.shot_1, afterPull.nodes.take_2)).toBe('camera_changed');

    // Keep on the frame -> approved and video generation review allowed
    const keepFrame = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/nodes/shot_1/keyframe-approval/keep`,
      headers,
    });
    expect(keepFrame.statusCode, keepFrame.body).toBe(200);
    const afterKeep = await ProjectService.loadProject(root);
    expect(shotApprovalState(afterKeep, afterKeep.nodes.shot_1).status).toBe('approved');
    const reviewRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/shot-video/comfyui/review`,
      headers,
      payload: { nodeId: 'shot_1', modelId: workflow.id },
    });
    expect(reviewRes.statusCode, reviewRes.body).toBe(200);

    // Keep on take_1 clears only take_1
    const keepTake = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/nodes/take_1/keep-video-take`,
      headers,
    });
    expect(keepTake.statusCode, keepTake.body).toBe(200);
    const afterTakeKeep = await ProjectService.loadProject(root);
    expect(takeFlag(afterTakeKeep.nodes.shot_1, afterTakeKeep.nodes.take_1)).toBe('current');
    expect(takeFlag(afterTakeKeep.nodes.shot_1, afterTakeKeep.nodes.take_2)).toBe('camera_changed');

    // Another camera change flags frame again
    cameraOf(afterTakeKeep.nodes.previs_1.previsShots!.panel_1).approvedRehearsal!.id = 'rehearsal_3';
    await ProjectService.saveProject(afterTakeKeep);
    const pull2 = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/nodes/shot_1/pull-rehearsal`,
      headers,
      payload: { rehearsalId: 'rehearsal_3' },
    });
    expect(pull2.statusCode, pull2.body).toBe(200);
    const afterSecondPull = await ProjectService.loadProject(root);
    expect(shotApprovalState(afterSecondPull, afterSecondPull.nodes.shot_1).status).toBe('reconfirm');

    // Keep refused while rehearsal is outdated
    delete cameraOf(afterSecondPull.nodes.previs_1.previsShots!.panel_1).approvedRehearsal;
    await ProjectService.saveProject(afterSecondPull);
    const refused = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/nodes/shot_1/keyframe-approval/keep`,
      headers,
    });
    expect(refused.statusCode).toBe(409);
    expect(refused.json().error).toBe('Approve the camera again first.');
  } finally {
    await fs.rm(root, { force: true, recursive: true });
  }
});
