import { test, expect } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ProjectService } from '../../src/services/projectService.js';
import { defaultMotionComposition } from '../../src/domain/motionComposition.js';
import { getDefaultPortsForType } from '../../src/services/graphEngine.js';
import { validateGeneratedMotion } from '../../src/services/motionRuntime.js';

test('checks later generated frames without attaching invalid source or changing existing output', async () => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'generated-motion-validation-')));
  try {
    const project = await ProjectService.initProject(root, 'Validation', { initGit: false });
    project.nodes.motion = { id: 'motion', type: 'source.motion', stage: 'motion_take', parentId: 'node_shot_01', shotId: 'node_shot_01', sceneId: project.nodes.node_shot_01.sceneId, title: 'Motion', prompt: '', versionLabel: 'Variant A', modelEngine: 'external', ...getDefaultPortsForType('motion_take'), artifacts: { mediaUrl: 'assets/previous.mp4' }, metadata: { createdAt: '', status: 'ready' } };
    const before = structuredClone(project.nodes.motion), composition = { ...defaultMotionComposition(2, 4), width: 160, height: 90 };
    const job = { id: 'test', nodeId: 'motion', action: 'generate', status: 'running', progress: 0, message: '' } as const;
    await expect(validateGeneratedMotion(project, 'motion', composition, { 'index.html': '<html><body style="margin:0"><div data-shotgraph-root style="width:160px;height:90px"></div><script>window.render=t=>{if(t>0)document.createElement("canvas").getContext("2d").lineTo(1)}</script></body></html>' }, { ...job }, new AbortController().signal)).rejects.toMatchObject({ code: 'SOURCE_INVALID' });
    expect(project.nodes.motion).toEqual(before);
    const html = (transform: string) => `<html><body style="margin:0;width:100vw;height:100vh;display:flex;align-items:center;justify-content:center"><div data-shotgraph-root style="position:relative;width:160px;height:90px;transform:${transform}"><div style="position:absolute;left:-999px">Intentional offscreen animation</div></div><script>window.render=t=>{document.body.dataset.time=String(t)}</script></body></html>`;
    await expect(validateGeneratedMotion(project, 'motion', composition, { 'index.html': html('translate(-50%,-50%)') }, { ...job }, new AbortController().signal)).rejects.toMatchObject({ code: 'SOURCE_INVALID' });
    await validateGeneratedMotion(project, 'motion', composition, { 'index.html': html('none') }, { ...job }, new AbortController().signal);
    expect(await fs.readdir(path.join(root, 'compositions/motion'))).toEqual([]);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
}, 40000);
