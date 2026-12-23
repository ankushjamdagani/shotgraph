import { buildProjectAsset } from '../../src/domain/assets.js';
import { makeRehearsalCurrent, shotProject } from '../helpers/shotProject.js';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { getMediaJob, imageDimensionsForAspect, inspectMediaJob, mediaGenerationPlan, runComfyImageWorkflow, saveWorkflow, startMediaJob, workflowSchema } from '../../src/services/comfyWorkflows.js';
import { computeStyleHash } from '../../src/domain/styleTreatment.js';
import type { FilmProject } from '../../src/services/projectService.js';

afterEach(() => vi.unstubAllGlobals());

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
    const withExtra = await inspectMediaJob(project, { nodeId: 'shot_1', workflowId: workflow.id });
    expect(withExtra.prompt).toContain('Mara crosses the doorway and stops at the brass key.');
    expect(withExtra.prompt).toContain('Slowly, glancing at the window.');
    expect(withExtra.prompt.indexOf('Mara crosses the doorway and stops at the brass key.')).toBeLessThan(
      withExtra.prompt.indexOf('Slowly, glancing at the window.'),
    );

    delete project.nodes.shot_1.sourceRehearsal;
    delete project.nodes.previs_1.previsShots!.panel_1.approvedRehearsal;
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
          camera: { aspectRatio: '16:9', cameraMovement: 'tilt' },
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
