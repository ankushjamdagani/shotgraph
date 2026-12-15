import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { computeStyleHash } from '../../src/domain/styleTreatment.js';
import { registerAssetRoutes } from '../../src/routes/assetRoutes.js';
import { ImagePipelineError } from '../../src/services/imageMediaPipeline.js';
import { SkillRegistry } from '../../src/skills/index.js';
import { registerStoryboardRoutes } from '../../src/routes/storyboardRoutes.js';
import {
  ImageProviderRegistry,
  type ImageGenerationRequest,
  type ImageProvider,
} from '../../src/services/imageProviders.js';
import type { FilmProject } from '../../src/services/projectService.js';
import { readLineageSnapshot } from '../../src/observability/lineageSnapshot.js';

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
      mutateProject: vi.fn(),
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
    modelPolicy: 'catalog',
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
        createdAt: '2026-11-29T00:00:00.000Z',
        variants: [
          {
            id: 'v1',
            label: 'Default',
            promptDelta: '',
            angle: 'portrait',
            generation: { providerId: 'gemini', modelId: 'gemini-old' },
            createdAt: '2026-11-29T00:00:00.000Z',
            media: {
              mediaUrl: 'assets/library/asset_hero/ref.png', source: 'generated',
              providerId: 'gemini', modelId: 'gemini-old', contentHash: 'ref-hash', createdAt: '2026-11-29T00:00:00.000Z',
            },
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

    vi.mocked(ProjectService.mutateProject).mockImplementation(async (_root, updater) => {
      const fresh = structuredClone(project);
      if (await updater(fresh) !== false) await ProjectService.saveProject(fresh);
      return fresh;
    });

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
    registerAssetRoutes(app, {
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

  it('keeps a saved frame current through unrelated asset edits and marks it stale after a style change', async () => {
    project.styleTokens = { imageTreatment: { renderStyle: 'photographic' } };
    project.assets!.asset_unrelated = {
      ...structuredClone(project.assets!.asset_hero),
      id: 'asset_unrelated',
      name: 'Unbound prop',
    };
    const url = '/api/projects/project_1/nodes/sb_1';
    const start = await app.inject({
      method: 'POST',
      url: url + '/storyboard-panels/p1/frames',
      payload: { providerId: 'fake', style: 'cinematic_frame' },
    });
    expect(start.statusCode).toBe(202);
    expect((await waitForJob(start.json().job.id)).job.status).toBe('complete');
    const frame = project.nodes.sb_1.storyboardPanels![0].frame!;
    expect(frame.styleHash).toBe(computeStyleHash(project.styleTokens));
    const status = async () => (await app.inject({ url: url + '/storyboard-frame-status' })).json().staleFrames;
    const editAsset = (coreDescription: string) => app.inject({
      method: 'PATCH',
      url: '/api/projects/project_1/assets/asset_unrelated',
      payload: { revision: project.revision, coreDescription },
    });

    expect((await editAsset('Polished chrome')).statusCode).toBe(200);
    expect(project.nodes.sb_1.isStale).toBeFalsy();
    expect(await status()).toEqual({});

    project.styleTokens = { imageTreatment: { renderStyle: 'stop_motion' } };
    expect((await editAsset('Brushed chrome')).statusCode).toBe(200);
    expect(project.nodes.sb_1.isStale).toBe(true);
    expect(await status()).toEqual({ p1: frame.id });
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

  it('skips non-default angles even when explicitly included in a frame batch', async () => {
    const panels = project.nodes.sb_1.storyboardPanels!;
    Object.assign(panels[0], { coverageGroupId: 'g', coverageDefault: true });
    panels[1].coverageGroupId = 'g';
    const start = await app.inject({
      method: 'POST', url: '/api/projects/project_1/nodes/sb_1/storyboard-frames/batch',
      payload: { providerId: 'fake', panelIds: ['p1', 'p2'] },
    });
    expect(start.json().job.panelIds).toEqual(['p1']);
    await waitForJob(start.json().job.id);
    expect(panels[1].frame).toBeUndefined();
  });

  it('keeps hidden alternates out of prompt continuity and includes the coverage role', async () => {
    const panels = project.nodes.sb_1.storyboardPanels!;
    Object.assign(panels[0], { coverageGroupId: 'g', coverageDefault: true });
    panels.splice(1, 0, { id: 'alt', coverageGroupId: 'g', beat: '', notes: '',
      frame: { id: 'f', mediaUrl: 'assets/alternate.png', createdAt: 'now', source: 'imported' } });
    panels[2].coverage = 'reaction';
    const start = await app.inject({
      method: 'POST', url: '/api/projects/project_1/nodes/sb_1/storyboard-panels/p2/frames',
      payload: { providerId: 'fake' },
    });
    await waitForJob(start.json().job.id);
    expect(provider.calls[0].referenceImagePaths).not.toContain('assets/alternate.png');
    expect(provider.calls[0].prompt).toContain('reaction · CU');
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

  it('records the graph context on each generated frame, distinct even when two frames share one media file', async () => {
    const generate = async () => {
      const start = await app.inject({
        method: 'POST',
        url: '/api/projects/project_1/nodes/sb_1/storyboard-panels/p1/frames',
        payload: { providerId: 'fake', style: 'storyboard_sketch' },
      });
      expect((await waitForJob(start.json().job.id)).job.status).toBe('complete');
      return project.nodes.sb_1!.storyboardPanels![0]!.frame!;
    };
    const first = await generate();
    expect(first.lineage?.snapshot).toMatch(/^[0-9a-f]{64}$/);
    const snapshot = await readLineageSnapshot(tempRoot, first.lineage!.snapshot);
    expect(snapshot).toMatchObject({ targetNodeId: 'sb_1', panelId: 'p1', panel: { beat: 'Mara enters.', lens: '50mm' } });
    expect(snapshot?.chain.map((node) => node.nodeId)).toEqual(['sb_1', 'scene_1']);

    // An upstream edit that does not change the frame prompt: same bytes and media file, a new context.
    project.nodes.scene_1!.prompt = 'Upstream note added after the first frame';
    const second = await generate();
    expect(second.mediaUrl).toBe(first.mediaUrl);
    expect(second.id).not.toBe(first.id);
    expect(second.lineage?.snapshot).not.toBe(first.lineage?.snapshot);
    const takes = project.nodes.sb_1!.storyboardPanels![0]!.frameTakes!;
    expect(takes.map((take) => take.lineage)).toEqual([first.lineage, second.lineage]);
  });

  it('records the panel the job rendered when the request carries a panel snapshot', async () => {
    const start = await app.inject({
      method: 'POST',
      url: '/api/projects/project_1/nodes/sb_1/storyboard-panels/p1/frames',
      payload: { providerId: 'fake', panelSnapshot: { beat: 'Unsaved beat from the editor' } },
    });
    expect(start.statusCode, start.body).toBe(202);
    expect((await waitForJob(start.json().job.id)).job.status).toBe('complete');
    const frame = project.nodes.sb_1!.storyboardPanels![0]!.frame!;
    expect((await readLineageSnapshot(tempRoot, frame.lineage!.snapshot))?.panel?.beat).toBe('Unsaved beat from the editor');
  });

  it.each(['storyboard-panels/p1/frames', 'storyboard-frames/batch'])(
    'rejects a model from the previous provider before queuing %s',
    async (route) => {
      const response = await app.inject({
        method: 'POST',
        url: `/api/projects/project_1/nodes/sb_1/${route}`,
        payload: { providerId: 'fake', modelId: 'gemini-old' },
      });
      expect(response.statusCode).toBe(400);
      expect(response.json().error).toContain('Model "gemini-old" is not supported by image provider "fake"');
      expect(provider.calls).toEqual([]);
    },
  );

  it.each(['storyboard-panels/p1/frames', 'storyboard-frames/batch'])(
    'drops the previous model and workflow on quota fallback for %s',
    async (route) => {
      const previous = {
        ...makeProvider(),
        id: `previous-${route}`,
        generate: async () => { throw new ImagePipelineError('QUOTA_EXHAUSTED', 'Quota exceeded.', 429); },
      };
      const next = { ...makeProvider(), id: 'gemini', defaultModelId: 'gemini-default' };
      const fallbackApp = Fastify();
      registerStoryboardRoutes(fallbackApp, {
        imageRegistry: new ImageProviderRegistry([previous, next]),
        resolveProjectRoot: async () => ({ projectRoot: tempRoot, project: structuredClone(project) }),
      });
      try {
        const start = await fallbackApp.inject({
          method: 'POST',
          url: `/api/projects/project_1/nodes/sb_1/${route}`,
          payload: { providerId: previous.id, modelId: previous.defaultModelId, workflowId: 'old-workflow' },
        });
        expect(start.statusCode, start.body).toBe(202);
        expect((await waitForJob(start.json().job.id, fallbackApp)).job.status).toBe('complete');
        expect(next.calls.length).toBeGreaterThan(0);
        for (const call of next.calls) {
          expect(call.modelId).toBe('gemini-default');
          expect(call.workflowId).toBeUndefined();
        }
      } finally {
        await fallbackApp.close();
      }
    },
  );

  it('clears a saved model and workflow when switching providers or choosing Default', async () => {
    const asset = project.assets!.asset_hero!;
    asset.variants[0]!.generation = { providerId: 'comfyui', modelId: 'old-model', comfyWorkflowId: 'old-workflow' };
    const url = '/api/projects/project_1/assets/asset_hero';
    for (const generation of [{ providerId: 'fake' }, { modelId: 'fake-1' }, { modelId: null }]) {
      const result = await app.inject({
        method: 'PATCH', url,
        payload: { revision: project.revision, variantPatch: { id: 'v1', generation } },
      });
      expect(result.statusCode, result.body).toBe(200);
      const saved = result.json().project.assets.asset_hero.variants[0];
      expect(saved.generation).toMatchObject({
        providerId: 'fake', modelId: 'modelId' in generation ? generation.modelId : null, comfyWorkflowId: null,
      });
      expect(saved.media).toMatchObject({ providerId: 'gemini', modelId: 'gemini-old' });
    }
  });

  it('rejects an explicit stale asset model and drops an inherited one when switching providers', async () => {
    const variant = project.assets!.asset_hero!.variants[0]!;
    delete variant.media;
    const compile = vi.spyOn(SkillRegistry, 'execute').mockResolvedValue({ synthesizedPrompt: 'Detective' });
    const url = '/api/projects/project_1/assets/asset_hero/generations';
    try {
      const start = (requestId: string, modelId?: string) => app.inject({
        method: 'POST', url,
        payload: { revision: project.revision, requestId, variantId: 'v1', providerId: 'fake', modelId },
      });
      const rejected = await start('invalid-model', 'gemini-old');
      expect(rejected.statusCode, rejected.body).toBe(400);
      expect(compile).not.toHaveBeenCalled();
      const accepted = await start('provider-switch');
      expect(accepted.statusCode, accepted.body).toBe(200);
      await vi.waitFor(async () => {
        const poll = await app.inject(`${url}/${accepted.json().job.id}`);
        expect(poll.json().job.status).toBe('complete');
      });
      expect(provider.calls.map(call => call.modelId)).toEqual(['fake-1']);
      const saved = project.assets!.asset_hero!.variants[0]!;
      expect(saved.media).toMatchObject({ providerId: 'fake', modelId: 'fake-1' });
      expect(saved.generation).toMatchObject({ providerId: 'fake', modelId: null, comfyWorkflowId: null });
    } finally {
      compile.mockRestore();
    }
  });

  it('returns a terminal asset job with its provider error summary', async () => {
    const summary = 'Gemini image quota exceeded, retry in 10s. Choose another image provider to continue.';
    const generate = vi.spyOn(provider, 'generate').mockRejectedValue(
      new ImagePipelineError('QUOTA_EXHAUSTED', summary, 429, true, {
        status: 'RESOURCE_EXHAUSTED', message: 'Full provider diagnostic', retryDelaySec: 10,
      }),
    );
    const compile = vi.spyOn(SkillRegistry, 'execute').mockResolvedValue({ synthesizedPrompt: 'Detective' });
    const url = '/api/projects/project_1/assets/asset_hero/generations';
    try {
      const start = await app.inject({
        method: 'POST', url,
        payload: { revision: project.revision, requestId: 'asset-quota', providerId: 'fake' },
      });
      expect(start.statusCode, start.body).toBe(200);
      await vi.waitFor(async () => {
        const response = await app.inject(`${url}/${start.json().job.id}`);
        expect(response.json().job).toMatchObject({ status: 'failed', error: summary });
        expect(response.body).not.toContain('Full provider diagnostic');
      });
    } finally {
      compile.mockRestore();
      generate.mockRestore();
    }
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
