import { cameraOf } from '../helpers/cameras.js';
import { buildProjectAsset } from '../../src/domain/assets.js';
import { makeRehearsalCurrent, refreshFixtureFrames, shotProject } from '../helpers/shotProject.js';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { getMediaJob, imageDimensionsForAspect, inspectMediaJob, mediaGenerationPlan, runComfyImageWorkflow, saveWorkflow, startMediaJob, workflowSchema } from '../../src/services/comfyWorkflows.js';
import { computeStyleHash } from '../../src/domain/styleTreatment.js';
import type { FilmProject } from '../../src/services/projectService.js';

afterEach(() => vi.unstubAllGlobals());

test('a job that was turned down has failed, and one that got lost on the way is not made twice', async () => {
  const projectRoot = await mkdtemp(join(tmpdir(), 'shotgraph-comfy-'));
  const project = { projectRoot, scenes: [], nodes: { asset: { stage: 'assets' } } } as unknown as FilmProject;
  let answer = () => new Response('Out of memory', { status: 400 });
  vi.stubGlobal('fetch', vi.fn(async (endpoint: string) => new URL(endpoint).pathname === '/object_info' ? Response.json({ Example: {} }) : answer()));
  try {
    const workflow = await saveWorkflow(project, workflowSchema.parse({
      name: 'Image fixture', kind: 'image', prompt: { nodeId: 'prompt', input: 'text' }, outputNodeId: 'save',
      workflow: { prompt: { class_type: 'Example', inputs: { text: '' } }, save: { class_type: 'Example', inputs: {} } },
    }));
    const refused = await startMediaJob(project, { nodeId: 'asset', workflowId: workflow.id, prompt: 'A bridge' });
    expect(refused).toMatchObject({ status: 'failed', error: 'ComfyUI returned HTTP 400 for /prompt.' });
    answer = () => { throw new Error('socket hang up'); };
    const lost = await startMediaJob(project, { nodeId: 'asset', workflowId: workflow.id, prompt: 'A river' });
    expect(lost).toMatchObject({ status: 'submitting', error: expect.stringContaining('unknown') });
  } finally {
    await rm(projectRoot, { recursive: true, force: true });
  }
});

test('deduplicates submissions, recovers provider status and reuses the output', async () => {
  const projectRoot = await mkdtemp(join(tmpdir(), 'shotgraph-comfy-'));
  const project = { projectRoot, scenes: [], styleTokens: { palette: { primary: 'red' } }, nodes: { asset: { stage: 'assets' } } } as unknown as FilmProject;
  const promptId = '10d88d0f-4a0e-493a-bce5-bf88673bcae5';
  const fetch = vi.fn(async (endpoint: string) => {
    const path = new URL(endpoint).pathname;
    if (path === '/object_info') return Response.json({ Example: {} });
    if (path === '/prompt') return Response.json({ prompt_id: promptId });
    if (path === `/history/${promptId}`) return Response.json({
      [promptId]: {
        status: { status_str: 'success', completed: true },
        outputs: { save: { images: [{ filename: 'image.png', subfolder: '', type: 'output' }] } },
      },
    });
    if (path === '/view') return new Response(new Uint8Array([1, 2, 3]));
    throw new Error(`Unexpected request: ${path}`);
  });
  vi.stubGlobal('fetch', fetch);
  try {
    const workflow = await saveWorkflow(project, workflowSchema.parse({
      name: 'Image fixture',
      kind: 'image',
      workflow: { prompt: { class_type: 'Example', inputs: { text: '' } }, save: { class_type: 'Example', inputs: {} } },
      prompt: { nodeId: 'prompt', input: 'text' },
      outputNodeId: 'save',
    }));
    const request = { nodeId: 'asset', workflowId: workflow.id, prompt: 'Bridge reference' };
    const [job, same] = await Promise.all([startMediaJob(project, request), startMediaJob(project, request)]);
    expect(job.id).toBe(same.id);
    expect(job.status).toBe('waiting');
    expect(job.styleHash).toBe(computeStyleHash(project.styleTokens));
    expect((await getMediaJob(project, job.id)).status).toBe('complete');
    expect((await startMediaJob(project, request)).status).toBe('complete');
    expect(fetch.mock.calls.filter(([url]) => new URL(url).pathname === '/prompt')).toHaveLength(1);
    const changed = { ...project, styleTokens: { palette: { primary: 'blue' } } };
    const next = await inspectMediaJob(changed, request);
    expect(next.reviewId).not.toBe(job.id);
    expect(next.cachedJob).toBeUndefined();
  } finally {
    await rm(projectRoot, { force: true, recursive: true });
  }
});


test('uses the approved Shot keyframe as a Shot workflow reference and allows an explicit override', async () => {
  const projectRoot = await mkdtemp(join(tmpdir(), 'shotgraph-comfy-board-'));
  const reference = 'assets/board.png';
  const project = makeRehearsalCurrent({ ...shotProject(), projectRoot });
  project.nodes.shot_1.keyframes!.takes[0].mediaUrl = reference;
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ Example: {} })));
  try {
    await mkdir(join(projectRoot, 'assets'));
    await writeFile(join(projectRoot, reference), 'board image');
    await writeFile(join(projectRoot, 'assets/override.png'), 'other image');
    const workflow = await saveWorkflow(project, workflowSchema.parse({
      name: 'Video fixture', kind: 'video',
      workflow: { prompt: { class_type: 'Example', inputs: { text: '', image: '' } } },
      prompt: { nodeId: 'prompt', input: 'text' },
      reference: { nodeId: 'prompt', input: 'image' },
      outputNodeId: 'prompt',
    }));
    const request = { nodeId: 'shot_1', workflowId: workflow.id, prompt: 'Mara enters.' };
    expect((await inspectMediaJob(project, request)).reference).toBe(reference);
    expect((await inspectMediaJob(project, { ...request, reference: 'assets/override.png' })).reference)
      .toBe('assets/override.png');
  } finally {
    await rm(projectRoot, { force: true, recursive: true });
  }
});

test('builds ComfyUI review prompt from plan action followed by extraDirection, with and without rehearsal', async () => {
  const projectRoot = await mkdtemp(join(tmpdir(), 'shotgraph-comfy-extra-'));
  const reference = 'assets/board.png';
  const project = makeRehearsalCurrent({ ...shotProject(), projectRoot });
  project.nodes.shot_1.keyframes!.takes[0].mediaUrl = reference;
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ Example: {} })));
  try {
    await mkdir(join(projectRoot, 'assets'));
    await writeFile(join(projectRoot, reference), 'board image');
    const workflow = await saveWorkflow(project, workflowSchema.parse({
      name: 'Video fixture', kind: 'video',
      workflow: { prompt: { class_type: 'Example', inputs: { text: '', image: '' } } },
      prompt: { nodeId: 'prompt', input: 'text' },
      reference: { nodeId: 'prompt', input: 'image' },
      outputNodeId: 'prompt',
    }));

    const base = await inspectMediaJob(project, { nodeId: 'shot_1', workflowId: workflow.id });
    expect(base.prompt).toContain('Mara crosses the doorway and stops at the brass key.');

    project.nodes.shot_1.extraDirection = 'Slowly, glancing at the window.';
    const withExtra = await inspectMediaJob(project, { nodeId: 'shot_1', workflowId: workflow.id, note: 'Turn left.' });
    // Every word a person is shown is a word the model gets.
    expect(withExtra.request.rows.slice(0, 3)).toEqual([
      { key: 'action', text: 'Mara crosses the doorway and stops at the brass key.' },
      { key: 'every', text: 'Slowly, glancing at the window.' },
      { key: 'this', text: 'Turn left.' },
    ]);
    for (const { text } of withExtra.request.rows) for (const part of text.split(/[;,\n]/)) expect(withExtra.prompt).toContain(part.trim());
    expect(withExtra.request.pictures).toEqual([{ role: 'frame', path: reference }]);
    expect(withExtra.request.cannot).toContain('It uses its own length.');
    expect(withExtra.prompt).toContain('Mara crosses the doorway and stops at the brass key.');
    expect(withExtra.prompt).toContain('Slowly, glancing at the window.');
    expect(withExtra.prompt.indexOf('Mara crosses the doorway and stops at the brass key.')).toBeLessThan(
      withExtra.prompt.indexOf('Slowly, glancing at the window.'),
    );

    delete project.nodes.shot_1.sourceRehearsal;
    delete cameraOf(project.nodes.previs_1.previsShots!.panel_1).approvedRehearsal;
    project.nodes.shot_1.keyframes!.takes[0].source = 'imported';
    const { planSignature } = await import('../../src/domain/shotBundleReadiness.js');
    project.nodes.shot_1.keyframes!.approval = {
      startFrameId: 'frame_start',
      approvedAt: '2026-01-01T00:00:00Z',
      planSignature: planSignature(project, project.nodes.board_1, project.nodes.board_1.shotList![0]),
    };
    const withoutRehearsal = await inspectMediaJob(project, { nodeId: 'shot_1', workflowId: workflow.id });
    expect(withoutRehearsal.prompt).toContain('Mara crosses the doorway and stops at the brass key.');
    expect(withoutRehearsal.prompt).toContain('Slowly, glancing at the window.');
    expect(withoutRehearsal.prompt.indexOf('Mara crosses the doorway and stops at the brass key.')).toBeLessThan(
      withoutRehearsal.prompt.indexOf('Slowly, glancing at the window.'),
    );
  } finally {
    await rm(projectRoot, { force: true, recursive: true });
  }
});

test('generation identity follows bound asset library edits and variants', () => {
  const project = {
    scenes: [],
    assets: {
      asset: {
        id: 'asset',
        schemaVersion: 1,
        name: 'Hero',
        category: 'character',
        coreDescription: 'Blue jacket',
        modelEngine: 'antigravity-cli',
        defaultVariantId: 'day',
        variants: [
          {
            id: 'day',
            label: 'Day',
            angle: 'portrait',
            promptDelta: 'Day outfit',
            generation: { providerId: 'comfyui' },
            createdAt: '2026-11-28T00:00:00.000Z',
          },
        ],
        createdAt: '2026-11-28T00:00:00.000Z',
        updatedAt: '2026-11-28T00:00:00.000Z',
      },
      other: {
        id: 'other',
        schemaVersion: 1,
        name: 'Other',
        category: 'character',
        coreDescription: 'Unused',
        modelEngine: 'antigravity-cli',
        defaultVariantId: 'v1',
        variants: [{ id: 'v1', label: 'Default', angle: 'portrait', generation: { providerId: 'comfyui' }, createdAt: '2026-11-28T00:00:00.000Z' }],
        createdAt: '2026-11-28T00:00:00.000Z',
        updatedAt: '2026-11-28T00:00:00.000Z',
      },
    },
    nodes: {
      shot: { id: 'shot', stage: 'shot', assetBindings: [{ assetId: 'asset', variantId: 'day' }], artifacts: {} },
    },
  } as unknown as FilmProject;
  const original = mediaGenerationPlan(project, 'shot');
  expect(original).toContain('Blue jacket');
  expect(original).toContain('Day outfit');
  expect(original).not.toContain('Unused');
  project.assets!.asset.coreDescription = 'Green jacket';
  expect(mediaGenerationPlan(project, 'shot')).not.toBe(original);
  const edited = mediaGenerationPlan(project, 'shot');
  project.assets!.asset.variants[0].promptDelta = 'Night outfit';
  expect(mediaGenerationPlan(project, 'shot')).not.toBe(edited);
});


test('runs a standalone image workflow with prompt, seed and aspect bindings', async () => {
  const projectRoot = await mkdtemp(join(tmpdir(), 'shotgraph-comfy-image-'));
  const project = { projectRoot, scenes: [], styleTokens: { palette: { primary: 'red' } }, nodes: { asset: { stage: 'assets' } } } as unknown as FilmProject;
  const promptId = '5f0f06ec-8a1d-4e1e-9f36-2f4a14a5bc11';
  const submitted: any[] = [];
  const fetch = vi.fn(async (endpoint: string, init?: RequestInit) => {
    const path = new URL(endpoint).pathname;
    if (path === '/object_info') return Response.json({ Example: {} });
    if (path === '/prompt') {
      submitted.push(JSON.parse(String(init?.body)));
      return Response.json({ prompt_id: promptId });
    }
    if (path === `/history/${promptId}`) return Response.json({
      [promptId]: {
        status: { status_str: 'success', completed: true },
        outputs: { save: { images: [{ filename: 'image.png', subfolder: '', type: 'output' }] } },
      },
    });
    if (path === '/view') return new Response(new Uint8Array([9, 8, 7]));
    throw new Error(`Unexpected request: ${path}`);
  });
  vi.stubGlobal('fetch', fetch);
  try {
    const workflow = await saveWorkflow(project, workflowSchema.parse({
      name: 'Asset image fixture',
      kind: 'image',
      workflow: {
        prompt: { class_type: 'Example', inputs: { text: '', seed: 0, width: 0, height: 0 } },
        save: { class_type: 'Example', inputs: {} },
      },
      prompt: { nodeId: 'prompt', input: 'text' },
      seed: { nodeId: 'prompt', input: 'seed' },
      width: { nodeId: 'prompt', input: 'width' },
      height: { nodeId: 'prompt', input: 'height' },
      outputNodeId: 'save',
    }));
    const result = await runComfyImageWorkflow({
      projectRoot,
      workflow,
      prompt: 'Mara in the rain',
      seed: 7,
      aspectRatio: '3:4',
    });
    expect(Array.from(result.bytes)).toEqual([9, 8, 7]);
    expect(result.mimeType).toBe('image/png');
    expect(submitted).toHaveLength(1);
    expect(submitted[0].prompt.prompt.inputs).toMatchObject({
      text: 'Mara in the rain',
      seed: 7,
      width: 768,
      height: 1024,
    });
  } finally {
    await rm(projectRoot, { force: true, recursive: true });
  }
});

test('maps aspect ratios to 64-pixel-aligned dimensions', () => {
  expect(imageDimensionsForAspect('3:4')).toEqual({ width: 768, height: 1024 });
  expect(imageDimensionsForAspect('16:9')).toEqual({ width: 1024, height: 576 });
  expect(imageDimensionsForAspect('2.39:1')).toEqual({ width: 1024, height: 448 });
  expect(imageDimensionsForAspect(undefined)).toBeUndefined();
});

test('an approved rehearsal supplies the shot format, continuity and moving marks, with the cast as it is now', () => {
  const project = {
    aspectRatio: '16:9',
    fps: 24,
    scenes: [],
    assets: { mara: buildProjectAsset({ id: 'mara', name: 'Mara', coreDescription: 'Blue jacket' }) },
    nodes: {
      shot: {
        id: 'shot', stage: 'shot', prompt: 'Mara crosses the doorway.', artifacts: {}, assetBindings: [{ assetId: 'mara' }],
        sourceRehearsal: {
          id: 'approved',
          durationSec: 3,
          aspectRatio: '4:3',
          fps: 24,
          camera: { aspectRatio: '16:9', cameraMovement: 'tilt_up' },
          context: {
            panel: { id: 'p1', look: 'Camera left', travel: 'runs right', lookTarget: 'door', transition: 'Match Cut' },
            scene: {
              environment: { practicals: 'Sodium practicals' },
              continuity: { enteringState: 'Mara carries the brass key' },
            },
            assets: [{ id: 'mara', name: 'Mara', coreDescription: 'An older red jacket' }],
          },
          blocking: { camera: { subjects: ['Mara'], angle: 'eye', side: 'left' }, objects: [{ name: 'Mara', kind: 'actor', shape: 'cylinder', color: '#aabbcc', size: [0.5, 1.7, 0.5], position: [0, 1, 0], endPosition: [1.5, 1, 0] }] },
        },
      },
    },
  } as unknown as FilmProject;

  const plan = JSON.parse(mediaGenerationPlan(project, 'shot')!);
  expect(plan).toMatchObject({ aspectRatio: '4:3', duration: 3, rehearsalId: 'approved' });
  expect(plan.brief).toContain('Sodium practicals');
  expect(plan.brief).toContain('Mara moves screen-right');
  expect(plan.brief).not.toMatch(/metres|\(\d/);
  expect(plan.brief).not.toContain('Match Cut');
  expect(plan.continuity).toContain('Camera left');
  expect(plan.continuity).toContain('Panel travel: runs right');
  expect(plan.continuity).toContain('Look target: door');
  expect(plan.continuity).toContain('Mara carries the brass key');
  expect(plan.assets).toEqual([{ id: 'mara', description: expect.stringContaining('Blue jacket') }]);
});

test('validates bound end frame and move clips, tracks clip hashes in reviewId, and reports missing move clip input', async () => {
  const projectRoot = await mkdtemp(join(tmpdir(), 'shotgraph-comfy-move-'));
  const startUrl = 'assets/start.png';
  const endUrl = 'assets/end.png';
  const standInsUrl = 'assets/standins.mp4';
  const cleanUrl = 'assets/clean.mp4';
  const project = makeRehearsalCurrent({ ...shotProject(), projectRoot });
  project.nodes.shot_1.keyframes!.takes[0].mediaUrl = startUrl;
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ Example: {} })));
  try {
    await mkdir(join(projectRoot, 'assets'), { recursive: true });
    await writeFile(join(projectRoot, startUrl), 'start png bytes');
    await writeFile(join(projectRoot, endUrl), 'end png bytes');
    await writeFile(join(projectRoot, standInsUrl), 'standins mp4 v1');
    await writeFile(join(projectRoot, cleanUrl), 'clean mp4 v1');

    const fullWorkflow = await saveWorkflow(project, workflowSchema.parse({
      name: 'Video with move clip',
      kind: 'video',
      workflow: {
        prompt: { class_type: 'Example', inputs: { text: '' } },
        start: { class_type: 'Example', inputs: { image: '' } },
        end: { class_type: 'Example', inputs: { image: '' } },
        motion: { class_type: 'Example', inputs: { video: '' } },
        clean: { class_type: 'Example', inputs: { video: '' } },
        save: { class_type: 'Example', inputs: {} },
      },
      prompt: { nodeId: 'prompt', input: 'text' },
      reference: { nodeId: 'start', input: 'image' },
      endReference: { nodeId: 'end', input: 'image' },
      motionReference: { nodeId: 'motion', input: 'video' },
      cleanMotionReference: { nodeId: 'clean', input: 'video' },
      outputNodeId: 'save',
    }));

    const basicWorkflow = await saveWorkflow(project, workflowSchema.parse({
      name: 'Video without move clip',
      kind: 'video',
      workflow: {
        prompt: { class_type: 'Example', inputs: { text: '' } },
        start: { class_type: 'Example', inputs: { image: '' } },
        save: { class_type: 'Example', inputs: {} },
      },
      prompt: { nodeId: 'prompt', input: 'text' },
      reference: { nodeId: 'start', input: 'image' },
      outputNodeId: 'save',
    }));

    // Bound endReference missing -> 409
    await expect(inspectMediaJob(project, { nodeId: 'shot_1', workflowId: fullWorkflow.id }))
      .rejects.toMatchObject({ statusCode: 409, message: 'Approve an end keyframe first, or use a workflow without an end frame.' });

    // Approve end frame, still missing move clip -> 409
    project.nodes.shot_1.keyframes!.takes.push({
      id: 'frame_end',
      mediaUrl: endUrl,
      source: 'imported',
      createdAt: '2026-01-01T00:00:00Z',
      kind: 'keyframe',
      which: 'end',
    });
    project.nodes.shot_1.keyframes!.approval!.endFrameId = 'frame_end';
    const { shotFingerprint } = await import('../../src/domain/shotBundleReadiness.js');
    project.nodes.shot_1.keyframes!.approval!.keptFor = shotFingerprint(project, 'shot_1');
    await expect(inspectMediaJob(project, { nodeId: 'shot_1', workflowId: fullWorkflow.id }))
      .rejects.toMatchObject({ statusCode: 409, message: "Capture this shot's move clip in Previs first." });

    // Attach move clips -> review succeeds, and changing clip bytes changes reviewId
    project.nodes.shot_1.sourceRehearsal!.clips = {
      standInsUrl,
      cleanUrl,
      fps: 24,
      durationSec: 2,
      capturedAt: '2026-01-01T00:00:00Z',
    };
    const firstReview = await inspectMediaJob(project, { nodeId: 'shot_1', workflowId: fullWorkflow.id });
    await writeFile(join(projectRoot, standInsUrl), 'standins mp4 v2');
    const secondReview = await inspectMediaJob(project, { nodeId: 'shot_1', workflowId: fullWorkflow.id });
    expect(secondReview.reviewId).not.toBe(firstReview.reviewId);

    // Workflow without move clip input surfaces unsupported reason when shot has clips
    const basicReview = await inspectMediaJob(project, { nodeId: 'shot_1', workflowId: basicWorkflow.id });
    expect(basicReview.unsupportedSettings).toContain(
      'This model has no input for the move. It gets the move in words.',
    );
  } finally {
    await rm(projectRoot, { force: true, recursive: true });
  }
});

test('uploads start, end, and move clip bytes to loopback ComfyUI and binds each returned name', async () => {
  const { createHash } = await import('node:crypto');
  const { createServer } = await import('node:http');
  const aiProviders = await import('../../src/services/aiProviders.js');
  const projectRoot = await mkdtemp(join(tmpdir(), 'shotgraph-comfy-loopback-'));
  const startUrl = 'assets/start.png';
  const endUrl = 'assets/end.png';
  const standInsUrl = 'assets/standins.mp4';
  const cleanUrl = 'assets/clean.mp4';
  const startBytes = Buffer.from('start-png-exact-bytes');
  const endBytes = Buffer.from('end-png-exact-bytes');
  const standInsBytes = Buffer.from('standins-mp4-exact-bytes');
  const cleanBytes = Buffer.from('clean-mp4-exact-bytes');
  const sha = (buf: Buffer) => createHash('sha256').update(buf).digest('hex');

  const uploadedByField: Record<string, string> = {};
  const uploadedHashes: string[] = [];
  let submittedPrompt: Record<string, { inputs: Record<string, unknown> }> | undefined;
  let uploadCounter = 0;

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const json = (value: unknown) => {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(value));
    };
    if (url.pathname === '/object_info') return json({ Example: {} });
    if (url.pathname === '/upload/image') {
      const contentType = req.headers['content-type'] ?? '';
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const rawBody = Buffer.concat(chunks);
      const parsed = await new Response(rawBody, { headers: { 'content-type': contentType } }).formData();
      const file = parsed.get('image') as File;
      const fileBuf = Buffer.from(await file.arrayBuffer());
      uploadedHashes.push(sha(fileBuf));
      uploadCounter += 1;
      const returnedName = `comfy-input-${uploadCounter}-${file.name}`;
      uploadedByField[file.name] = returnedName;
      return json({ name: returnedName, subfolder: '', type: 'input' });
    }
    if (url.pathname === '/prompt') {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      submittedPrompt = JSON.parse(Buffer.concat(chunks).toString()).prompt;
      return json({ prompt_id: '10d88d0f-4a0e-493a-bce5-bf88673bcae5' });
    }
    res.statusCode = 404;
    return json({ error: 'Not found' });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = (server.address() as { port: number }).port;
  vi.spyOn(aiProviders, 'getAIProviders').mockResolvedValue({ comfyEndpoint: `http://127.0.0.1:${port}` } as never);

  try {
    await mkdir(join(projectRoot, 'assets'), { recursive: true });
    await writeFile(join(projectRoot, startUrl), startBytes);
    await writeFile(join(projectRoot, endUrl), endBytes);
    await writeFile(join(projectRoot, standInsUrl), standInsBytes);
    await writeFile(join(projectRoot, cleanUrl), cleanBytes);

    const project = makeRehearsalCurrent({ ...shotProject(), projectRoot });
    project.nodes.shot_1.keyframes!.takes[0].mediaUrl = startUrl;
    project.nodes.shot_1.keyframes!.takes.push({
      id: 'frame_end',
      mediaUrl: endUrl,
      source: 'imported',
      createdAt: '2026-01-01T00:00:00Z',
      kind: 'keyframe',
      which: 'end',
    });
    project.nodes.shot_1.keyframes!.approval!.endFrameId = 'frame_end';
    const { shotFingerprint } = await import('../../src/domain/shotBundleReadiness.js');
    project.nodes.shot_1.keyframes!.approval!.keptFor = shotFingerprint(project, 'shot_1');
    project.nodes.shot_1.sourceRehearsal!.clips = {
      standInsUrl,
      cleanUrl,
      fps: 24,
      durationSec: 2,
      capturedAt: '2026-01-01T00:00:00Z',
    };

    const workflow = await saveWorkflow(project, workflowSchema.parse({
      name: 'Loopback video',
      kind: 'video',
      workflow: {
        prompt: { class_type: 'Example', inputs: { text: '' } },
        start: { class_type: 'Example', inputs: { image: '' } },
        end: { class_type: 'Example', inputs: { image: '' } },
        motion: { class_type: 'Example', inputs: { video: '' } },
        clean: { class_type: 'Example', inputs: { video: '' } },
        save: { class_type: 'Example', inputs: {} },
      },
      prompt: { nodeId: 'prompt', input: 'text' },
      reference: { nodeId: 'start', input: 'image' },
      endReference: { nodeId: 'end', input: 'image' },
      motionReference: { nodeId: 'motion', input: 'video' },
      cleanMotionReference: { nodeId: 'clean', input: 'video' },
      outputNodeId: 'save',
    }));

    const review = await inspectMediaJob(project, { nodeId: 'shot_1', workflowId: workflow.id });
    const job = await startMediaJob(project, { nodeId: 'shot_1', workflowId: workflow.id, reviewId: review.reviewId });
    expect(job.status).toBe('waiting');
    expect(job.endReferenceHash).toBe(sha(endBytes));
    expect(job.motionReferenceHash).toBe(sha(standInsBytes));
    expect(job.cleanMotionReferenceHash).toBe(sha(cleanBytes));
    expect(uploadedHashes).toEqual([sha(startBytes), sha(endBytes), sha(standInsBytes), sha(cleanBytes)]);
    expect(submittedPrompt!.start.inputs.image).toBe(uploadedByField[`${job.id}.png`]);
    expect(submittedPrompt!.end.inputs.image).toBe(uploadedByField[`${job.id}-end.png`]);
    expect(submittedPrompt!.motion.inputs.video).toBe(uploadedByField[`${job.id}-motion.mp4`]);
    expect(submittedPrompt!.clean.inputs.video).toBe(uploadedByField[`${job.id}-clean-motion.mp4`]);
  } finally {
    vi.restoreAllMocks();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(projectRoot, { force: true, recursive: true });
  }
});

test('includes sorted notes after this, deduplicates leaveOut in negativePrompt, and validates after', async () => {
  const projectRoot = await mkdtemp(join(tmpdir(), 'shotgraph-comfy-notes-'));
  const reference = 'assets/board.png';
  const project = makeRehearsalCurrent({ ...shotProject(), projectRoot });
  project.nodes.shot_1.keyframes!.takes[0].mediaUrl = reference;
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
    metadata: { status: 'ready', createdAt: '2026-01-01T00:00:00Z' },
  };
  project.nodes.take_other = {
    id: 'take_other',
    stage: 'footage',
    parentId: 'shot_2',
    shotId: 'shot_2',
    title: 'Other Take',
    prompt: '',
    modelEngine: 'external',
    versionLabel: 'v1',
    artifacts: { mediaUrl: 'assets/other.mp4' },
    metadata: { status: 'ready', createdAt: '2026-01-01T00:00:00Z' },
  };
  vi.stubGlobal('fetch', vi.fn(async (endpoint: string) => {
    const path = new URL(endpoint).pathname;
    if (path === '/object_info') return Response.json({ Example: {} });
    if (path === '/upload/image') return Response.json({ name: 'uploaded.png' });
    if (path === '/prompt') return Response.json({ prompt_id: 'pid-notes' });
    throw new Error(`Unexpected: ${path}`);
  }));
  try {
    await mkdir(join(projectRoot, 'assets'));
    await writeFile(join(projectRoot, reference), 'board image');
    const withNeg = await saveWorkflow(project, workflowSchema.parse({
      name: 'Video with neg', kind: 'video',
      workflow: { prompt: { class_type: 'Example', inputs: { text: '', neg: '', image: '' } } },
      prompt: { nodeId: 'prompt', input: 'text' },
      negativePrompt: { nodeId: 'prompt', input: 'neg' },
      reference: { nodeId: 'prompt', input: 'image' },
      outputNodeId: 'prompt',
    }));
    const withoutNeg = await saveWorkflow(project, workflowSchema.parse({
      name: 'Video no neg', kind: 'video',
      workflow: { prompt: { class_type: 'Example', inputs: { text: '', image: '' } } },
      prompt: { nodeId: 'prompt', input: 'text' },
      reference: { nodeId: 'prompt', input: 'image' },
      outputNodeId: 'prompt',
    }));

    const notes = [
      { atSec: 1.5, text: 'Keep the door closed.' },
      { atSec: 0.8, text: 'She lifts it slower.' },
    ];
    const review = await inspectMediaJob(project, {
      nodeId: 'shot_1',
      workflowId: withNeg.id,
      note: 'Steadier framing.',
      notes,
      leaveOut: 'blurry, extra hands, blurry',
      after: 'take_1',
    });
    const thisIdx = review.request.rows.findIndex((r) => r.key === 'this');
    const notesIdx = review.request.rows.findIndex((r) => r.key === 'notes');
    expect(thisIdx).toBeGreaterThan(-1);
    expect(notesIdx).toBe(thisIdx + 1);
    expect(review.request.rows[notesIdx]!.text).toBe(
      'What was wrong in the take before, and what it should be:\nAt 0.8 s: She lifts it slower.\nAt 1.5 s: Keep the door closed.',
    );
    expect(review.prompt).toContain('What was wrong in the take before, and what it should be:\nAt 0.8 s: She lifts it slower.\nAt 1.5 s: Keep the door closed.');
    expect(review.prompt).not.toContain('take_1');
    expect(review.negativePrompt).toContain('extra hands');
    expect(review.negativePrompt.match(/blurry/gi)?.length).toBe(1);
    expect(review.request.cannot).not.toContain('What to leave out is not sent.');

    // Without negative input and with only leaveOut (no look negative guards)
    project.styleTokens = { negativeConstraints: [] };
    delete project.nodes.treatment_1;
    refreshFixtureFrames(project);
    const noNegBase = await inspectMediaJob(project, { nodeId: 'shot_1', workflowId: withoutNeg.id });
    const noNegLeaveOut = await inspectMediaJob(project, { nodeId: 'shot_1', workflowId: withoutNeg.id, leaveOut: 'extra hands' });
    expect(noNegLeaveOut.reviewId).not.toBe(noNegBase.reviewId);
    expect(noNegLeaveOut.request.cannot).toContain('What to leave out is not sent.');

    // Refuses after from another shot
    await expect(inspectMediaJob(project, { nodeId: 'shot_1', workflowId: withNeg.id, after: 'take_other' }))
      .rejects.toMatchObject({ statusCode: 422 });

    // Start stores asked and group
    const job = await startMediaJob(project, {
      nodeId: 'shot_1',
      workflowId: withNeg.id,
      note: 'Steadier framing.',
      notes,
      leaveOut: 'extra hands',
      after: 'take_1',
      group: 'grp_1',
    });
    expect(job.group).toBe('grp_1');
    expect(job.asked).toEqual({
      note: 'Steadier framing.',
      notes: [
        { atSec: 0.8, text: 'She lifts it slower.' },
        { atSec: 1.5, text: 'Keep the door closed.' },
      ],
      leaveOut: 'extra hands',
      after: 'take_1',
    });
  } finally {
    await rm(projectRoot, { force: true, recursive: true });
  }
});
