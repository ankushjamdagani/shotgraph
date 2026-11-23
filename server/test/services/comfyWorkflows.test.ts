import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { getMediaJob, mediaGenerationPlan, saveWorkflow, startMediaJob, workflowSchema } from '../../src/services/comfyWorkflows.js';
import type { FilmProject } from '../../src/services/projectService.js';

afterEach(() => vi.unstubAllGlobals());

test('deduplicates submissions, recovers provider status and reuses the output', async () => {
  const projectRoot = await mkdtemp(join(tmpdir(), 'shotgraph-comfy-'));
  const project = { projectRoot, scenes: [], nodes: { asset: { stage: 'assets' } } } as unknown as FilmProject;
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
    expect((await getMediaJob(project, job.id)).status).toBe('complete');
    expect((await startMediaJob(project, request)).status).toBe('complete');
    expect(fetch.mock.calls.filter(([url]) => new URL(url).pathname === '/prompt')).toHaveLength(1);
  } finally {
    await rm(projectRoot, { force: true, recursive: true });
  }
});


test('generation identity follows bound asset node edits and variants', () => {
  const project = { scenes: [], nodes: {
    shot: { id: 'shot', stage: 'shot', boundAssetIds: ['asset'], artifacts: {} },
    asset: { id: 'asset', stage: 'assets', prompt: 'Blue jacket', artifacts: {},
      assetMetadata: { activeVariantId: 'day', variants: [{ id: 'day', promptDescription: 'Day outfit' }] } },
    other: { id: 'other', stage: 'assets', prompt: 'Unused', artifacts: {} },
  } } as unknown as FilmProject;
  const original = mediaGenerationPlan(project, 'shot');
  expect(original).toContain('Blue jacket');
  expect(original).toContain('Day outfit');
  expect(original).not.toContain('Unused');
  project.nodes.asset.prompt = 'Green jacket';
  expect(mediaGenerationPlan(project, 'shot')).not.toBe(original);
  const edited = mediaGenerationPlan(project, 'shot');
  project.nodes.asset.assetMetadata!.variants![0].promptDescription = 'Night outfit';
  expect(mediaGenerationPlan(project, 'shot')).not.toBe(edited);
});
