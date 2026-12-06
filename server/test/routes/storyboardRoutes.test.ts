import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { registerStoryboardRoutes } from '../../src/routes/storyboardRoutes.js';
import {
  ImageProviderRegistry,
  type ImageGenerationRequest,
  type ImageProvider,
} from '../../src/services/imageProviders.js';
import type { FilmProject } from '../../src/services/projectService.js';

const PNG_1X1 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

vi.mock('../../src/services/projectService.js', async () => {
  const actual = await vi.importActual<typeof import('../../src/services/projectService.js')>(
    '../../src/services/projectService.js',
  );
  return {
    ...actual,
    ProjectService: {
      loadProject: vi.fn(),
      saveProject: vi.fn(),
    },
  };
});

import { ProjectService } from '../../src/services/projectService.js';

interface FakeProvider extends ImageProvider {
  calls: ImageGenerationRequest[];
}

function makeProvider(overrides?: Partial<ImageProvider['capabilities']>): FakeProvider {
  const calls: ImageGenerationRequest[] = [];
  const provider: FakeProvider = {
    id: 'fake',
    label: 'Fake provider',
    defaultModelId: 'fake-1',
    models: [{ id: 'fake-1', label: 'Fake 1' }],
    capabilities: {
      textToImage: true,
      imageToImage: true,
      multiReference: true,
      maxVariations: 1,
      aspectRatios: ['16:9', '9:16'],
      ...overrides,
    },
    availability: async () => ({ status: 'ready' }),
    generate: async (request) => {
      calls.push(request);
      return {
        images: [{ bytes: Buffer.from(PNG_1X1, 'base64'), mimeType: 'image/png' }],
        providerId: 'fake',
        modelId: request.modelId,
      };
    },
    calls,
  };
  return provider;
}

function makeProject(): FilmProject {
  const scene = {
    id: 'scene_1',
    stage: 'scene',
    parentId: null,
    sceneId: 'prod_scene_1',
    title: 'Scene',
    versionLabel: 'v1',
    modelEngine: 'antigravity-cli',
    prompt: '',
    assetBindings: [{ assetId: 'asset_hero' }],
    artifacts: {
      environment: {
        locationLook: 'Rain-soaked alley',
        timeAndWeather: 'Night',
        lightingSetup: 'Neon rim',
      },
      blocking: { spatialLayout: 'Mara left', cameraAxisNote: 'Camera-left of Mara' },
      continuity: { enteringState: 'Soaked coat', exitingState: 'Torn sleeve' },
    },
    metadata: { createdAt: '2026-11-29T00:00:00.000Z', status: 'idle' },
  };

  const storyboard = {
    id: 'sb_1',
    stage: 'storyboard',
    parentId: 'scene_1',
    sceneId: 'prod_scene_1',
    title: 'Board',
    versionLabel: 'v1',
    modelEngine: 'antigravity-cli',
    prompt: '',
    artifacts: { metadata: { aspectRatio: '2.39:1' } },
    metadata: { createdAt: '2026-11-29T00:00:00.000Z', status: 'idle' },
    storyboardPanels: [
      {
        id: 'p1',
        beat: 'Mara enters.',
        shotSize: 'MCU',
        lens: '50mm',
        movement: 'Push-In',
        notes: '',
        duration: 4,
        reference: 'assets/library/hero.png',
      },
      {
        id: 'p2',
        beat: 'She looks up.',
        shotSize: 'CU',
        lens: '85mm',
        movement: 'Static',
        notes: '',
        duration: 3,
      },
    ],
  };

  return {
    id: 'project_1',
    name: 'Test',
    projectRoot: '/tmp/test',
    revision: 0,
    aspectRatio: '16:9',
    assets: {
      asset_hero: {
        id: 'asset_hero',
        name: 'Mara',
        category: 'character',
        coreDescription: 'Detective',
        defaultVariantId: 'v1',
        variants: [
          {
            id: 'v1',
            label: 'Default',
            promptDelta: '',
            angle: 'portrait',
            media: { mediaUrl: 'assets/library/asset_hero/ref.png' },
          },
        ],
      },
    },
    scenes: [],
    edges: {},
    timelines: {},
    nodes: { scene_1: scene, sb_1: storyboard },
  } as unknown as FilmProject;
}

describe('storyboard frame routes', () => {
  let app: FastifyInstance;
  let tempRoot: string;
  let project: FilmProject;
  let provider: FakeProvider;

  beforeEach(async () => {
    tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'storyboard-routes-'));
    project = makeProject();
    provider = makeProvider();

    (ProjectService.loadProject as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      async () => structuredClone(project),
    );
    (ProjectService.saveProject as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      async (next: FilmProject) => {
        project = structuredClone(next);
      },
    );

    app = Fastify();
    app.setErrorHandler((error: any, _request, reply) => {
      reply
        .code(error.statusCode || 500)
        .send({ success: false, error: error.message });
    });
    registerStoryboardRoutes(app, {
      imageRegistry: new ImageProviderRegistry([provider]),
      resolveProjectRoot: async () => ({ projectRoot: tempRoot, project: structuredClone(project) }),
    });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    await fs.rm(tempRoot, { recursive: true, force: true });
  });

  async function waitForJob(jobId: string, client: FastifyInstance = app): Promise<any> {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const response = await client.inject({
        method: 'GET',
        url: `/api/projects/project_1/nodes/sb_1/storyboard-jobs/${jobId}`,
      });
      const body = response.json();
      if (body.job?.status === 'complete' || body.job?.status === 'failed') return body;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error('Timed out waiting for storyboard job');
  }

  it('generates a frame asynchronously, writes the file, and leaves the reference input untouched', async () => {
    const start = await app.inject({
      method: 'POST',
      url: '/api/projects/project_1/nodes/sb_1/storyboard-panels/p1/frames',
      payload: { providerId: 'fake', style: 'storyboard_sketch' },
    });
    expect(start.statusCode).toBe(202);
    const jobId = start.json().job.id;

    const finished = await waitForJob(jobId);
    expect(finished.job.status).toBe('complete');
    const panel = project.nodes.sb_1!.storyboardPanels![0]!;
    expect(panel.reference).toBe('assets/library/hero.png');
    expect(panel.frame?.source).toBe('generated');
    expect(panel.frame?.mediaUrl).toMatch(/^assets\/storyboard\/sb_1\/p1\//);
    expect(panel.frame?.aspectRatio).toBe('2.39:1');
    expect(panel.frame?.renderAspectRatio).toBe('16:9');
    expect(panel.frameTakes).toHaveLength(1);
    await expect(fs.access(path.join(tempRoot, panel.frame!.mediaUrl))).resolves.toBeUndefined();
    expect(provider.calls).toHaveLength(1);
    expect(provider.calls[0]!.referenceImagePaths).toEqual([
      'assets/library/hero.png',
      'assets/library/asset_hero/ref.png',
    ]);
  });

  it('deduplicates an in-flight request by requestId', async () => {
    const payload = { providerId: 'fake', requestId: 'req-1' };
    const send = () => app.inject({
      method: 'POST',
      url: '/api/projects/project_1/nodes/sb_1/storyboard-panels/p1/frames',
      payload,
    });
    const [first, second] = await Promise.all([send(), send()]);
    expect(second.json().job.id).toBe(first.json().job.id);
    await waitForJob(first.json().job.id);
    expect(provider.calls).toHaveLength(1);
  });

  it('batch-generates only missing panels and completes both', async () => {
    const start = await app.inject({
      method: 'POST',
      url: '/api/projects/project_1/nodes/sb_1/storyboard-frames/batch',
      payload: { providerId: 'fake', onlyMissing: true },
    });
    expect(start.statusCode).toBe(202);
    const finished = await waitForJob(start.json().job.id);
    expect(finished.job.status).toBe('complete');
    expect(finished.job.completedPanelIds.sort()).toEqual(['p1', 'p2']);
    expect(project.nodes.sb_1!.storyboardPanels!.every((panel) => panel.frame)).toBe(true);
  });

  it('regenerates only stale panels on a second batch', async () => {
    const first = await app.inject({
      method: 'POST',
      url: '/api/projects/project_1/nodes/sb_1/storyboard-frames/batch',
      payload: { providerId: 'fake', onlyMissing: true },
    });
    await waitForJob(first.json().job.id);

    project.nodes.sb_1!.storyboardPanels![0]!.beat = 'Mara turns back.';
    const second = await app.inject({
      method: 'POST',
      url: '/api/projects/project_1/nodes/sb_1/storyboard-frames/batch',
      payload: { providerId: 'fake', onlyMissing: true },
    });
    expect(second.statusCode).toBe(202);
    expect(second.json().job.panelIds).toEqual(['p1']);
    await waitForJob(second.json().job.id);
  });

  it('marks generated frames stale after scene lighting changes and refreshes their provenance', async () => {
    const url = '/api/projects/project_1/nodes/sb_1';
    const generate = () => app.inject({
      method: 'POST',
      url: url + '/storyboard-frames/batch',
      payload: { providerId: 'fake', style: 'cinematic_frame' },
    });
    const first = await generate();
    await waitForJob(first.json().job.id);
    const status = async () => (await app.inject({
      method: 'GET',
      url: url + '/storyboard-frame-status?providerId=fake',
    })).json().staleFrames;
    expect(await status()).toEqual({});
    const original = project.nodes.sb_1!.storyboardPanels![0]!.frame!;
    expect(original.style).toBe('cinematic_frame');
    project.nodes.scene_1!.artifacts.environment!.lightingSetup = 'Soft daylight';
    expect(await status()).toMatchObject({ p1: original.id });
    const second = await generate();
    expect(second.statusCode).toBe(202);
    await waitForJob(second.json().job.id);
    const refreshed = project.nodes.sb_1!.storyboardPanels![0]!.frame!;
    expect(refreshed.prompt).toContain('Soft daylight');
    expect(refreshed.id).not.toBe(original.id);
    expect(refreshed.mediaUrl).toBe(original.mediaUrl);
    expect(await status()).toEqual({});
  });

  it('requires an explicit ComfyUI workflow before queuing generation', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/projects/project_1/nodes/sb_1/storyboard-panels/p1/frames',
      payload: { providerId: 'comfyui' },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error).toContain('workflow');
  });

  it('imports a frame into the output slot without treating it as a reference', async () => {
    const image = Buffer.concat([Buffer.from(PNG_1X1, 'base64'), Buffer.alloc(800 * 1024)]);
    const response = await app.inject({
      method: 'POST',
      url: '/api/projects/project_1/nodes/sb_1/storyboard-panels/p2/import',
      payload: { base64: `data:image/png;base64,${image.toString('base64')}` },
    });
    expect(response.statusCode).toBe(200);
    const panel = project.nodes.sb_1!.storyboardPanels![1]!;
    expect(panel.frame?.source).toBe('imported');
    expect(panel.reference).toBeUndefined();
  });

  it('drops reference images for text-only providers and reuses prompt aspect mapping', async () => {
    const textOnly = makeProvider({ imageToImage: false, multiReference: false });
    const textOnlyApp = Fastify();
    registerStoryboardRoutes(textOnlyApp, {
      imageRegistry: new ImageProviderRegistry([textOnly]),
      resolveProjectRoot: async () => ({ projectRoot: tempRoot, project: structuredClone(project) }),
    });
    await textOnlyApp.ready();

    const start = await textOnlyApp.inject({
      method: 'POST',
      url: '/api/projects/project_1/nodes/sb_1/storyboard-panels/p1/frames',
      payload: { providerId: 'fake' },
    });
    await waitForJob(start.json().job.id, textOnlyApp);
    expect(textOnly.calls[0]!.referenceImagePaths).toEqual([]);
    expect(textOnly.calls[0]!.aspectRatio).toBe('16:9');
    await textOnlyApp.close();
  });
});
