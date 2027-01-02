import { computeStyleHash } from '../../src/domain/styleTreatment.js';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveNodeAssets } from '../../src/domain/assets.js';
import { findCharacterByName } from '../../src/domain/assetReferences.js';
import { registerAssetRoutes } from '../../src/routes/assetRoutes.js';
import * as fileSafety from '../../src/services/fileSafety.js';
import {
  ImageProviderRegistry,
  type ImageGenerationRequest,
  type ImageGenerationResult,
  type ImageProvider,
} from '../../src/services/imageProviders.js';
import { ProjectService, type FilmProject } from '../../src/services/projectService.js';
import { SkillRegistry } from '../../src/skills/index.js';

function fakePngBytes(tag = 1): Buffer {
  // 24-byte PNG header + IHDR-like bytes so detectImageFormat & readImageDimensions succeed
  return Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x10, 0x00, 0x00, 0x00, tag,
  ]);
}

function createProject(projectRoot: string): FilmProject {
  const now = '2026-01-01T00:00:00.000Z';
  return {
    id: 'proj_1',
    revision: 0,
    name: 'Test Project',
    projectRoot,
    targetDurationSec: 30,
    aspectRatio: '16:9',
    fps: 24,
    scenes: [],
    timelines: {},
    assets: {
      asset_1: {
        id: 'asset_1',
        schemaVersion: 1,
        name: 'Hero',
        category: 'character',
        coreDescription: 'Red jacket',
        modelEngine: 'antigravity-cli',
        defaultVariantId: 'var_1',
        variants: [
          {
            id: 'var_1',
            label: 'Default',
            angle: 'portrait',
            generation: { providerId: 'mock', aspectRatio: '3:4' },
            media: {
              mediaUrl: 'assets/asset_1/old_var_1.png',
              source: 'generated',
              providerId: 'mock',
              contentHash: 'oldhash1',
              createdAt: now,
            },
            createdAt: now,
          },
          {
            id: 'var_2',
            label: 'Raincoat',
            angle: 'full_body',
            generation: { providerId: 'mock', aspectRatio: '3:4' },
            media: {
              mediaUrl: 'assets/asset_1/old_var_2.png',
              source: 'generated',
              providerId: 'mock',
              contentHash: 'oldhash2',
              createdAt: now,
            },
            createdAt: now,
          },
        ],
        createdAt: now,
        updatedAt: now,
      },
    },
    nodes: {
      scene_implicit_id: {
        id: 'scene_implicit_id',
        stage: 'scene',
        title: 'Scene Implicit (stored default)',
        versionLabel: 'v1',
        parentId: null,
        modelEngine: 'antigravity-cli',
        prompt: '',
        assetBindings: [{ assetId: 'asset_1', variantId: 'var_1' }],
        artifacts: {},
        metadata: { createdAt: now, status: 'idle' },
      },
      scene_implicit_omit: {
        id: 'scene_implicit_omit',
        stage: 'scene',
        title: 'Scene Implicit (omitted variantId)',
        versionLabel: 'v1',
        parentId: null,
        modelEngine: 'antigravity-cli',
        prompt: '',
        assetBindings: [{ assetId: 'asset_1' }],
        artifacts: {},
        metadata: { createdAt: now, status: 'idle' },
      },
      scene_pinned: {
        id: 'scene_pinned',
        stage: 'scene',
        title: 'Scene Pinned (explicit var_2)',
        versionLabel: 'v1',
        parentId: null,
        modelEngine: 'antigravity-cli',
        prompt: '',
        assetBindings: [{ assetId: 'asset_1', variantId: 'var_2' }],
        artifacts: {},
        metadata: { createdAt: now, status: 'idle' },
      },
    },
    edges: {},
  } as unknown as FilmProject;
}

async function pollJobUntilSettled(
  server: ReturnType<typeof Fastify>,
  jobId: string,
): Promise<{ status: string; error?: string; updatedVariantId?: string; createdVariantIds: string[] }> {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const res = await server.inject({
      method: 'GET',
      url: `/api/projects/proj_1/assets/asset_1/generations/${jobId}`,
    });
    const body = res.json();
    if (body.job.status === 'complete' || body.job.status === 'failed') {
      return body.job;
    }
    await new Promise((r) => setTimeout(r, 15));
  }
  throw new Error('Timed out waiting for asset generation job');
}

describe('assetRoutes Phase 4', () => {
  let tmpDir: string;
  let project: FilmProject;
  let generateImpl: (req: ImageGenerationRequest) => Promise<ImageGenerationResult>;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'asset-routes-test-'));
    await fs.mkdir(path.join(tmpDir, 'assets', 'asset_1'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'assets', 'asset_1', 'old_var_1.png'), fakePngBytes(1));
    await fs.writeFile(path.join(tmpDir, 'assets', 'asset_1', 'old_var_2.png'), fakePngBytes(2));

    project = createProject(tmpDir);

    generateImpl = async (req) => ({
      images: Array.from({ length: req.count ?? 1 }, (_, i) => ({
        bytes: fakePngBytes(10 + i),
        mimeType: 'image/png',
        seed: 100 + i,
      })),
      providerId: 'mock',
      modelId: req.modelId || 'mock-v1',
    });

    vi.spyOn(SkillRegistry, 'execute').mockResolvedValue({
      synthesizedPrompt: 'synthesized prompt',
      negativeGuards: '',
    });
    vi.spyOn(ProjectService, 'saveProject').mockResolvedValue(undefined);
    vi.spyOn(ProjectService, 'mutateProject').mockImplementation(async (_root, updater) => {
      const fresh = structuredClone(project);
      if (await updater(fresh) !== false) await ProjectService.saveProject(fresh);
      project = fresh;
      return project;
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await fs.rm(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  });

  function buildServer(voiceService?: unknown) {
    const mockProvider: ImageProvider = {
      id: 'mock',
      modelPolicy: 'catalog',
      label: 'Mock Provider',
      defaultModelId: 'mock-v1',
      models: [{ id: 'mock-v1', label: 'Mock v1' }],
      capabilities: {
        textToImage: true,
        imageToImage: true,
        multiReference: false,
        maxVariations: 4,
        aspectRatios: ['1:1', '3:4', '16:9'],
      },
      availability: async () => ({ status: 'ready' }),
      generate: async (req) => generateImpl(req),
    };

    const server = Fastify();
    registerAssetRoutes(server, {
      imageRegistry: new ImageProviderRegistry([mockProvider]),
      resolveProjectRoot: async () => ({ projectRoot: tmpDir, project }),
      voiceService: voiceService as never,
    });
    return server;
  }

  it('replaces target variant media for image 1 and creates new variants for images 2..n in generate mode', async () => {
    project.styleTokens = { imageTreatment: { renderStyle: 'photographic' } };
    const server = buildServer();
    const res = await server.inject({
      method: 'POST',
      url: '/api/projects/proj_1/assets/asset_1/generations',
      payload: {
        revision: 0,
        requestId: 'req_replace_gen',
        variantId: 'var_1',
        providerId: 'mock',
        mode: 'generate',
        outputTarget: 'replace',
        count: 2,
      },
    });
    expect(res.statusCode).toBe(200);
    const job = await pollJobUntilSettled(server, res.json().job.id);

    expect(job.status).toBe('complete');
    expect(job.updatedVariantId).toBe('var_1');
    expect(job.createdVariantIds).toHaveLength(1);

    const asset = project.assets!.asset_1;
    expect(asset.variants).toHaveLength(3);
    expect(asset.variants[0].media?.mediaUrl).not.toBe('assets/asset_1/old_var_1.png');
    expect(asset.variants[2].id).toBe(job.createdVariantIds[0]);
    expect(asset.variants[2].media?.mediaUrl).toBeTruthy();
    const styleHash = computeStyleHash(project.styleTokens);
    expect(asset.variants[0].media?.styleHash).toBe(styleHash);
    expect(asset.variants[2].media?.styleHash).toBe(styleHash);
  });

  it('rejects an unknown explicit variant before starting and uses the default when omitted', async () => {
    const server = buildServer();
    const generate = vi.fn(generateImpl);
    generateImpl = generate;
    project.assets!.asset_1.defaultVariantId = 'var_2';
    const request = (payload: Record<string, unknown>) => server.inject({
      method: 'POST',
      url: '/api/projects/proj_1/assets/asset_1/generations',
      payload: { revision: 0, requestId: 'req_default_target', outputTarget: 'replace', ...payload },
    });
    const missing = await request({ variantId: 'var_deleted' });
    expect(missing.statusCode).toBe(404);
    expect(generate).not.toHaveBeenCalled();

    const accepted = await request({});
    expect(accepted.statusCode).toBe(200);
    expect(await pollJobUntilSettled(server, accepted.json().job.id))
      .toMatchObject({ status: 'complete', updatedVariantId: 'var_2' });
  });

  it.each([false, true])('preserves newer settings and handles a media change (%s)', async (mediaChanged) => {
    const server = buildServer();
    const generate = generateImpl;
    const generation = { providerId: 'comfyui', modelId: 'new-model', comfyWorkflowId: 'new-workflow' };
    const original = project.assets!.asset_1.variants[0].media!;
    const newerMedia = { ...original, mediaUrl: 'assets/asset_1/newer.png' };
    generateImpl = async (req) => {
      const variant = project.assets!.asset_1.variants[0];
      variant.generation = generation;
      if (mediaChanged) variant.media = newerMedia;
      return generate(req);
    };
    const response = await server.inject({
      method: 'POST',
      url: '/api/projects/proj_1/assets/asset_1/generations',
      payload: { revision: 0, requestId: `req_concurrent_edit_${mediaChanged}`, variantId: 'var_1', outputTarget: 'replace' },
    });
    expect(response.statusCode).toBe(200);
    const job = await pollJobUntilSettled(server, response.json().job.id);
    expect(job.status).toBe('complete');
    const { variants } = project.assets!.asset_1;
    expect(variants[0].generation).toEqual(generation);
    if (mediaChanged) {
      expect(variants[0].media).toEqual(newerMedia);
      expect(job.updatedVariantId).toBeUndefined();
      expect(job.createdVariantIds).toHaveLength(1);
    } else {
      expect(job.updatedVariantId).toBe('var_1');
      expect(job.createdVariantIds).toEqual([]);
    }
    const output = variants.find(variant => variant.id === (job.updatedVariantId ?? job.createdVariantIds[0]));
    expect(output?.media).toMatchObject({ providerId: 'mock', modelId: 'mock-v1' });
  });

  it('fails the job when the target variant was deleted during generation instead of falling back to variants[0]', async () => {
    const server = buildServer();
    generateImpl = async (req) => {
      // Simulate target variant deletion mid-flight
      project.assets!.asset_1.variants = project.assets!.asset_1.variants.filter(
        (v) => v.id !== 'var_2',
      );
      return {
        images: [{ bytes: fakePngBytes(20), mimeType: 'image/png' }],
        providerId: 'mock',
        modelId: req.modelId || 'mock-v1',
      };
    };

    const res = await server.inject({
      method: 'POST',
      url: '/api/projects/proj_1/assets/asset_1/generations',
      payload: {
        revision: 0,
        requestId: 'req_deleted_target',
        variantId: 'var_2',
        providerId: 'mock',
        mode: 'generate',
        outputTarget: 'replace',
      },
    });
    expect(res.statusCode).toBe(200);
    const job = await pollJobUntilSettled(server, res.json().job.id);

    expect(job.status).toBe('failed');
    expect(job.error).toBe('The variant was deleted during generation');
    // var_1 must remain untouched
    expect(project.assets!.asset_1.variants[0].media?.mediaUrl).toBe('assets/asset_1/old_var_1.png');
  });

  it('puts a voice sample onto the newest project, and refuses an outdated one before making it', async () => {
    const synthesizeInlineTake = vi.fn(async () => {
      project = { ...structuredClone(project), name: 'Renamed meanwhile', revision: 1 };
      return { audioUrl: 'assets/voice/samples/new.wav', createdAt: '2026-01-02T00:00:00.000Z' };
    });
    const server = buildServer({ synthesizeInlineTake });
    const audition = (revision: number) => server.inject({ method: 'POST', url: '/api/projects/proj_1/assets/asset_1/voice-sample',
      payload: { revision, sampleText: 'Hello', settings: { providerId: 'mock', modelId: 'm', voiceId: 'v', language: 'en-US' } } });
    expect((await audition(9)).statusCode).toBe(409);
    expect(synthesizeInlineTake).not.toHaveBeenCalled();
    const made = await audition(0);
    expect(made.statusCode, made.body).toBe(200);
    expect(project.name).toBe('Renamed meanwhile');
    expect(project.assets!.asset_1.voiceProfile?.sampleAudioUrl).toBe('assets/voice/samples/new.wav');
  });

  it('saves the project before trashing old media', async () => {
    const events: string[] = [];
    vi.spyOn(ProjectService, 'saveProject').mockImplementation(async () => {
      events.push('saveProject');
    });
    vi.spyOn(fileSafety, 'moveToTrash').mockImplementation(async () => {
      events.push('moveToTrash');
    });

    const server = buildServer();
    const res = await server.inject({
      method: 'POST',
      url: '/api/projects/proj_1/assets/asset_1/generations',
      payload: {
        revision: 0,
        requestId: 'req_save_before_trash',
        variantId: 'var_1',
        providerId: 'mock',
        mode: 'generate',
        outputTarget: 'replace',
      },
    });
    expect(res.statusCode).toBe(200);
    const job = await pollJobUntilSettled(server, res.json().job.id);

    expect(job.status).toBe('complete');
    expect(events).toEqual(['saveProject', 'moveToTrash']);
  });

  it('moves only bindings that follow the default when makeDefault is true in generation or via PATCH defaultVariantId', async () => {
    const server = buildServer();

    // 1. Generation with outputTarget: 'variant' + makeDefault: true creates var_new and makes it default
    const genRes = await server.inject({
      method: 'POST',
      url: '/api/projects/proj_1/assets/asset_1/generations',
      payload: {
        revision: 0,
        requestId: 'req_make_default',
        variantId: 'var_1',
        providerId: 'mock',
        mode: 'generate',
        outputTarget: 'variant',
        makeDefault: true,
      },
    });
    const job = await pollJobUntilSettled(server, genRes.json().job.id);
    expect(job.status).toBe('complete');
    const createdId = job.createdVariantIds[0];

    expect(project.assets!.asset_1.defaultVariantId).toBe(createdId);
    // A binding that names var_1 is an explicit pin, even though var_1 was the default
    expect(project.nodes.scene_implicit_id.assetBindings).toEqual([
      { assetId: 'asset_1', variantId: 'var_1' },
    ]);
    // Implicit binding with omitted variantId stays omitted (follows default)
    expect(project.nodes.scene_implicit_omit.assetBindings).toEqual([{ assetId: 'asset_1' }]);
    // Explicit pin to var_2 stays pinned to var_2
    expect(project.nodes.scene_pinned.assetBindings).toEqual([
      { assetId: 'asset_1', variantId: 'var_2' },
    ]);

    // 2. PATCH defaultVariantId back to var_1 never rewrites pinned bindings
    const patchRes = await server.inject({
      method: 'PATCH',
      url: '/api/projects/proj_1/assets/asset_1',
      payload: {
        revision: 0,
        defaultVariantId: 'var_1',
      },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(project.assets!.asset_1.defaultVariantId).toBe('var_1');
    expect(project.nodes.scene_implicit_id.assetBindings).toEqual([
      { assetId: 'asset_1', variantId: 'var_1' },
    ]);
    expect(project.nodes.scene_implicit_omit.assetBindings).toEqual([{ assetId: 'asset_1' }]);
    expect(project.nodes.scene_pinned.assetBindings).toEqual([
      { assetId: 'asset_1', variantId: 'var_2' },
    ]);
  });

  it('applies category framing defaults on create and preserves explicit overrides', async () => {
    const server = buildServer();

    const envRes = await server.inject({
      method: 'POST',
      url: '/api/projects/proj_1/assets',
      payload: {
        name: 'Neon Alley',
        category: 'environment',
      },
    });
    expect(envRes.statusCode).toBe(200);
    const envAsset = envRes.json().asset;
    expect(envAsset.variants[0].angle).toBe('wide_plate');
    expect(envAsset.variants[0].generation.aspectRatio).toBe('16:9');

    const propRes = await server.inject({
      method: 'POST',
      url: '/api/projects/proj_1/assets',
      payload: {
        name: 'Brass Key',
        category: 'prop',
      },
    });
    expect(propRes.statusCode).toBe(200);
    const propAsset = propRes.json().asset;
    expect(propAsset.variants[0].angle).toBe('portrait');
    expect(propAsset.variants[0].generation.aspectRatio).toBe('1:1');

    const explicitRes = await server.inject({
      method: 'POST',
      url: '/api/projects/proj_1/assets',
      payload: {
        name: 'Custom Set',
        category: 'environment',
        angle: 'elevation',
        generation: { aspectRatio: '4:3' },
      },
    });
    expect(explicitRes.statusCode).toBe(200);
    const explicitAsset = explicitRes.json().asset;
    expect(explicitAsset.variants[0].angle).toBe('elevation');
    expect(explicitAsset.variants[0].generation.aspectRatio).toBe('4:3');
  });

  it('keeps "Also called" names apart from tags, drops repeats and refuses a name another asset answers to', async () => {
    const server = buildServer();
    const create = (payload: object) => server.inject({ method: 'POST', url: '/api/projects/proj_1/assets', payload });
    const patch = (id: string, payload: object) =>
      server.inject({ method: 'PATCH', url: `/api/projects/proj_1/assets/${id}`, payload: { revision: 0, ...payload } });

    const tom = (await create({ name: 'Tom', aliases: ['The keeper', 'the KEEPER'], tags: ['Family', 'family', 'Night'] })).json().asset;
    expect(tom.aliases).toEqual(['The keeper']);
    expect(tom.tags).toEqual(['Family', 'Night']);
    expect(findCharacterByName(project.assets, 'THE KEEPER')?.id).toBe(tom.id);
    expect(findCharacterByName(project.assets, 'family')).toBeUndefined();

    const refused = await patch('asset_1', { aliases: ['Tom'] });
    expect(refused.statusCode).toBe(400);
    expect(refused.json().error).toBe('"Tom" already means Tom.');
    expect((await patch('asset_1', { name: 'The Keeper' })).statusCode).toBe(400);
    expect((await create({ name: 'Boat', category: 'prop', aliases: ['Tom'] })).statusCode).toBe(200);

    const copy = (await server.inject({ method: 'POST', url: `/api/projects/proj_1/assets/${tom.id}/duplicate`, payload: {} })).json();
    expect(copy.asset.aliases).toBeUndefined();
    expect(copy.asset.tags).toEqual(['Family', 'Night']);
  });

  it('changes cast in one save, and refuses an old revision or a bad change', async () => {
    const server = buildServer();
    project.nodes.scene_cast = { id: 'scene_cast', stage: 'scene', parentId: null, title: 'Cast', artifacts: {}, shotList: [{ id: 'p1', action: '', notes: '' }] } as never;
    const cast = (revision: number, change: object) => server.inject({ method: 'POST', url: '/api/projects/proj_1/cast', payload: { revision, changes: [change] } });
    const add = { kind: 'scene', sceneNodeId: 'scene_cast', assetId: 'asset_1', present: true };
    expect((await cast(7, add)).statusCode).toBe(409);
    expect((await cast(0, { ...add, assetId: 'gone' })).statusCode).toBe(400);
    expect((await cast(0, add)).json().project.nodes.scene_cast.assetBindings).toEqual([{ assetId: 'asset_1' }]);
  });

  it('links words in one named save, adds the person to the scene, and refuses an old revision or a taken name', async () => {
    const server = buildServer();
    const kitten = (await server.inject({ method: 'POST', url: '/api/projects/proj_1/assets', payload: { name: 'The Tiny Kitten' } })).json().asset;
    project.nodes.script_n = { id: 'script_n', stage: 'script', parentId: null, title: 'Script', artifacts: { scenes: [
      { id: 'n', setting: 'INT', elements: [{ id: 'x', kind: 'action', description: 'The kitten sleeps.' }] }] } } as never;
    project.nodes.scene_n = { id: 'scene_n', stage: 'scene', parentId: 'script_n', title: 'n', artifacts: { scriptSceneId: 'n' } } as never;
    const choose = (revision: number, choice: object) => server.inject({ method: 'POST', url: '/api/projects/proj_1/asset-names', payload: { revision, choice } });
    const link = { kind: 'link', assetId: kitten.id, words: 'The kitten' };
    expect((await choose(7, link)).statusCode).toBe(409);
    expect((await choose(0, { ...link, words: project.assets!.asset_1.name })).statusCode).toBe(400);
    const saved = (await choose(0, link)).json().project;
    expect(saved.assets[kitten.id].aliases).toEqual(['The kitten']);
    expect(resolveNodeAssets(saved, 'scene_n').map((entry) => entry.asset.id)).toEqual([kitten.id]);
    expect(vi.mocked(ProjectService.saveProject).mock.lastCall?.[1]).toEqual({ historyLabel: 'Linked “The kitten”' });
    const other = (await server.inject({ method: 'POST', url: '/api/projects/proj_1/assets', payload: { name: 'The Tiny Kitten' } })).json().asset;
    await choose(0, { kind: 'means', scriptId: 'script_n', sceneId: 'n', words: 'The Tiny Kitten', assetId: other.id });
    project.nodes.script_n.artifacts.scenes![0].elements[0] = { id: 'x', kind: 'action', description: 'The Tiny Kitten sleeps.' };
    expect(resolveNodeAssets(project, 'scene_n').map((entry) => entry.asset.id)).toEqual([other.id]);
    await server.inject({ method: 'DELETE', url: `/api/projects/proj_1/assets/${other.id}` });
    expect(resolveNodeAssets(project, 'scene_n')).toEqual([]);
    expect((await choose(0, { kind: 'ignore', words: 'the dog' })).json().project.ignoredNames).toEqual(['the dog']);
  });

  it('renames with the script, marking changed scenes and keeping the voice', async () => {
    const server = buildServer();
    const { name } = project.assets!.asset_1;
    project.nodes.script_r = { id: 'script_r', stage: 'script', parentId: null, title: 'Script', artifacts: { scenes: [
      { id: 'a', setting: 'INT', elements: [{ id: 'x', kind: 'action', description: `${name} waits.` }] }, { id: 'b', setting: 'INT', elements: [] }] } } as never;
    for (const id of ['a', 'b']) project.nodes[`scene_${id}`] = { id: `scene_${id}`, stage: 'scene', parentId: 'script_r', title: id, artifacts: { scriptSceneId: id } } as never;
    const voice = structuredClone(project.assets!.asset_1.voiceProfile);
    const res = await server.inject({ method: 'PATCH', url: '/api/projects/proj_1/assets/asset_1', payload: { revision: 0, name: 'Nora', updateText: true } });
    const saved = res.json().project;
    expect(saved.nodes.script_r.artifacts.scenes[0].elements[0].description).toBe('Nora waits.');
    expect([saved.nodes.scene_a.isStale, saved.nodes.scene_b.isStale]).toEqual([true, undefined]);
    expect(res.json().asset.voiceProfile).toEqual(voice);
  });

  it('deletes someone only shots show once told to, and never a speaker or a place', async () => {
    const server = buildServer();
    const remove = (query = '') => server.inject({ method: 'DELETE', url: `/api/projects/proj_1/assets/asset_1${query}` });
    project.nodes.scene_cast = { id: 'scene_cast', stage: 'scene', parentId: null, title: 'Cast', artifacts: {}, shotList: [
      { id: 'p1', action: '', notes: '', subjectAssetIds: ['asset_1', 'x'], reference: 'assets/asset_1/old_var_1.png', referenceAssetId: 'asset_1', referenceVariantId: 'var_1' },
      { id: 'p2', action: '', notes: '', reference: 'https://example.com/mood.png' }] } as never;
    const asked = await remove();
    expect(asked.statusCode).toBe(409);
    expect(asked.json()).toMatchObject({ error: 'Shown in 1 shot.', canRemoveFromShots: true, needsDecision: [{ kind: 'subject' }, { kind: 'reference' }] });

    project.nodes.scene_cast.shotList![1].locationId = 'asset_1';
    for (const query of ['', '?removeFromShots=true']) expect((await remove(query)).json()).toMatchObject({ success: false, canRemoveFromShots: false });
    delete project.nodes.scene_cast.shotList![1].locationId;

    const done = await remove('?removeFromShots=true');
    expect(done.statusCode, done.body).toBe(200);
    expect(done.json().project.nodes.scene_cast.shotList).toEqual([
      { id: 'p1', action: '', notes: '', subjectAssetIds: ['x'] }, { id: 'p2', action: '', notes: '', reference: 'https://example.com/mood.png' }]);
  });
});
