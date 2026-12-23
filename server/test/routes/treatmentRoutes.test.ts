import { lookFieldsSchema, type TreatmentImage } from '../../src/domain/treatment.js';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  assertTreatmentPatchStage,
  registerTreatmentRoutes,
  treatmentFieldsSchema,
} from '../../src/routes/treatmentRoutes.js';
import { getDefaultPortsForType } from '../../src/services/graphEngine.js';
import type { ImageProvider, ImageProviderRegistry } from '../../src/services/imageProviders.js';
import { ProjectService, type FilmProject, type VersionNode } from '../../src/services/projectService.js';

function makeNode(id: string, stage: VersionNode['stage'], fields: Partial<VersionNode> = {}): VersionNode {
  return {
    id,
    stage,
    parentId: null,
    title: id,
    versionLabel: 'v1',
    modelEngine: 'external',
    prompt: '',
    artifacts: {},
    metadata: { createdAt: '2026-12-01T00:00:00.000Z', status: 'ready' },
    ...fields,
  };
}

function makeProject(id = 'proj_1', revision = 1): FilmProject {
  return {
    id,
    name: `Project ${id}`,
    projectRoot: `/tmp/${id}`,
    revision,
    aspectRatio: '16:9',
    fps: 24,
    styleMarkdown: '',
    styleTokens: {},
    scenes: [{ id: 'scene_1', name: 'Scene 1', order: 1, targetDurationSec: 20 }],
    edges: {},
    timelines: {},
    nodes: {
      node_story_01: makeNode('node_story_01', 'story'),
      node_treatment_a: makeNode('node_treatment_a', 'treatment', { type: 'treatment', treatment: { lookWords: 'Warm 35mm' } }),
      node_treatment_b: makeNode('node_treatment_b', 'treatment', { type: 'treatment', treatment: { lookWords: 'Cold 16mm' } }),
      node_scene_1: makeNode('node_scene_1', 'scene', { parentId: 'node_story_01', sceneId: 'scene_1' }),
    },
  };
}

const REMOTE_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

describe('treatment routes (production handlers)', () => {
  let projects: Record<string, FilmProject>;
  let app: FastifyInstance;

  beforeEach(async () => {
    projects = {
      proj_1: makeProject('proj_1', 1),
      proj_2: {
        ...makeProject('proj_2', 1),
        nodes: {
          other_treatment: makeNode('other_treatment', 'treatment', { type: 'treatment', treatment: { lookWords: 'Other look' } }),
          other_story: makeNode('other_story', 'story'),
        },
      },
    };

    vi.spyOn(ProjectService, 'saveProject').mockImplementation(async (proj) => {
      proj.revision = (proj.revision ?? 0) + 1;
      projects[proj.id] = proj;
    });

    app = Fastify();
    app.setErrorHandler((error: any, _request: any, reply: any) => {
      const status = error instanceof z.ZodError ? 400 : error.statusCode || 500;
      reply.code(status).send({ success: false, error: error.message });
    });

    registerTreatmentRoutes(app, {
      resolveProjectRoot: async (id: string) => {
        const project = projects[id];
        return { projectRoot: project?.projectRoot ?? `/tmp/${id}`, project };
      },
    });

    app.patch('/api/projects/:id/nodes/:nodeId', async (req: any, reply: any) => {
      const { id, nodeId } = req.params as { id: string; nodeId: string };
      const project = projects[id];
      if (!project) return reply.code(404).send({ success: false, error: 'Project not found' });
      const patch = z
        .object({
          treatment: lookFieldsSchema.optional(),
          lookShift: treatmentFieldsSchema.optional(),
        })
        .strict()
        .parse(req.body);
      const existing = project.nodes[nodeId];
      const stageError = assertTreatmentPatchStage(existing, patch);
      if (stageError) {
        return reply.code(stageError.statusCode).send({ error: stageError.error });
      }
      await ProjectService.updateNode(project, nodeId, patch);
      return { success: true, node: project.nodes[nodeId], project };
    });

    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    vi.restoreAllMocks();
  });

  it('rejects non-treatment source (400), non-story target (400), missing project (404), and ids from another project (400)', async () => {
    const missingProj = await app.inject({
      method: 'POST',
      url: '/api/projects/unknown/treatment-links',
      payload: { revision: 1, treatmentId: 'node_treatment_a', storyId: 'node_story_01' },
    });
    expect(missingProj.statusCode).toBe(404);

    const nonTreatmentSource = await app.inject({
      method: 'POST',
      url: '/api/projects/proj_1/treatment-links',
      payload: { revision: 1, treatmentId: 'node_scene_1', storyId: 'node_story_01' },
    });
    expect(nonTreatmentSource.statusCode).toBe(400);

    const nonStoryTarget = await app.inject({
      method: 'POST',
      url: '/api/projects/proj_1/treatment-links',
      payload: { revision: 1, treatmentId: 'node_treatment_a', storyId: 'node_scene_1' },
    });
    expect(nonStoryTarget.statusCode).toBe(400);

    const crossProjectSource = await app.inject({
      method: 'POST',
      url: '/api/projects/proj_1/treatment-links',
      payload: { revision: 1, treatmentId: 'other_treatment', storyId: 'node_story_01' },
    });
    expect(crossProjectSource.statusCode).toBe(400);

    const crossProjectTarget = await app.inject({
      method: 'POST',
      url: '/api/projects/proj_1/treatment-links',
      payload: { revision: 1, treatmentId: 'node_treatment_a', storyId: 'other_story' },
    });
    expect(crossProjectTarget.statusCode).toBe(400);
  });

  it('returns 409 on revision mismatch, replaces an existing link, and unlinks on remove=true', async () => {
    const mismatch = await app.inject({
      method: 'POST',
      url: '/api/projects/proj_1/treatment-links',
      payload: { revision: 0, treatmentId: 'node_treatment_a', storyId: 'node_story_01' },
    });
    expect(mismatch.statusCode).toBe(409);

    const linkedA = await app.inject({
      method: 'POST',
      url: '/api/projects/proj_1/treatment-links',
      payload: { revision: 1, treatmentId: 'node_treatment_a', storyId: 'node_story_01' },
    });
    expect(linkedA.statusCode).toBe(200);
    expect(Object.values(projects.proj_1.edges ?? {})).toHaveLength(1);
    expect(Object.values(projects.proj_1.edges ?? {})[0]).toMatchObject({
      type: 'treatment',
      sourceNodeId: 'node_treatment_a',
      targetNodeId: 'node_story_01',
    });

    const replacedB = await app.inject({
      method: 'POST',
      url: '/api/projects/proj_1/treatment-links',
      payload: { revision: 2, treatmentId: 'node_treatment_b', storyId: 'node_story_01' },
    });
    expect(replacedB.statusCode).toBe(200);
    expect(Object.values(projects.proj_1.edges ?? {})).toHaveLength(1);
    expect(Object.values(projects.proj_1.edges ?? {})[0].sourceNodeId).toBe('node_treatment_b');

    const unlinked = await app.inject({
      method: 'POST',
      url: '/api/projects/proj_1/treatment-links',
      payload: { revision: 3, treatmentId: 'node_treatment_b', storyId: 'node_story_01', remove: true },
    });
    expect(unlinked.statusCode).toBe(200);
    expect(Object.values(projects.proj_1.edges ?? {})).toHaveLength(0);
  });

  it('enforces strict PATCH for treatment, lookShift, and rejects direction', async () => {
    const rejectDirection = await app.inject({
      method: 'PATCH',
      url: '/api/projects/proj_1/nodes/node_story_01',
      payload: { direction: { feel: 'Calm' } },
    });
    expect(rejectDirection.statusCode).toBe(400);

    const wrongTreatmentStage = await app.inject({
      method: 'PATCH',
      url: '/api/projects/proj_1/nodes/node_story_01',
      payload: { treatment: { lookWords: 'Warm 35mm' } },
    });
    expect(wrongTreatmentStage.statusCode).toBe(422);

    const wrongLookShiftStage = await app.inject({
      method: 'PATCH',
      url: '/api/projects/proj_1/nodes/node_story_01',
      payload: { lookShift: { feel: 'Tense' } },
    });
    expect(wrongLookShiftStage.statusCode).toBe(422);

    const rejectTreatmentFeel = await app.inject({
      method: 'PATCH',
      url: '/api/projects/proj_1/nodes/node_treatment_a',
      payload: { treatment: { feel: 'Calm' } },
    });
    expect(rejectTreatmentFeel.statusCode).toBe(400);

    const okTreatment = await app.inject({
      method: 'PATCH',
      url: '/api/projects/proj_1/nodes/node_treatment_a',
      payload: { treatment: { lookWords: 'Dreamlike 35mm', lighting: 'Soft tungsten' } },
    });
    expect(okTreatment.statusCode).toBe(200);
    expect(projects.proj_1.nodes.node_treatment_a.treatment).toEqual({ lookWords: 'Dreamlike 35mm', lighting: 'Soft tungsten' });

    const okLookShift = await app.inject({
      method: 'PATCH',
      url: '/api/projects/proj_1/nodes/node_scene_1',
      payload: { lookShift: { palette: 'black_and_white' } },
    });
    expect(okLookShift.statusCode).toBe(200);
    expect(projects.proj_1.nodes.node_scene_1.lookShift).toEqual({ palette: 'black_and_white' });
  });
});

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);

describe('treatment image routes', () => {
  let tmpDir: string;
  let project: FilmProject;
  let app: FastifyInstance;
  let generatedCalls: Array<{ prompt: string; negativePrompt?: string; referenceImagePaths?: string[] }>;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'treatment-frames-'));
    generatedCalls = [];
    project = await ProjectService.initProject(tmpDir, 'Style Frames Test', { emptyDAG: true, basePresetId: 'editorial_grain' });
    project.nodes.node_story_01 = makeNode('node_story_01', 'story', {
      ...getDefaultPortsForType('story'),
      artifacts: { logLine: 'A courier crosses a flooded city.', feel: 'Melancholic' },
    });
    project.nodes.node_treatment_a = makeNode('node_treatment_a', 'treatment', {
      ...getDefaultPortsForType('treatment'),
      type: 'treatment',
      treatment: { lookWords: '35mm halation', avoid: ['neon'] },
    });
    project.edges = {
      edge_t: {
        id: 'edge_t',
        sourceNodeId: 'node_treatment_a',
        sourcePortId: 'out_treatment',
        targetNodeId: 'node_story_01',
        targetPortId: 'in_treatment',
        type: 'treatment',
      },
    };
    await ProjectService.saveProject(project);

    const fakeProvider: ImageProvider = {
      id: 'fake-image',
      label: 'Fake Image',
      modelPolicy: 'catalog',
      defaultModelId: 'fake-v1',
      models: [{ id: 'fake-v1', label: 'Fake v1' }],
      capabilities: {
        textToImage: true,
        aspectRatios: ['16:9', '1:1'],
        imageToImage: true,
        multiReference: true,
        maxVariations: 4,
      },
      availability: async () => ({ status: 'ready' }),
      generate: async (req) => {
        generatedCalls.push({ prompt: req.prompt, negativePrompt: req.negativePrompt, referenceImagePaths: req.referenceImagePaths });
        return {
          providerId: 'fake-image',
          modelId: req.modelId ?? 'fake-v1',
          images: [{ bytes: TINY_PNG, mimeType: 'image/png', seed: generatedCalls.length }],
        };
      },
    };
    const imageRegistry = {
      get: () => fakeProvider,
      list: () => [fakeProvider],
    } as unknown as ImageProviderRegistry;

    app = Fastify();
    app.setErrorHandler((error: any, _request: any, reply: any) => {
      const status = error instanceof z.ZodError ? 400 : error.statusCode || 500;
      reply.code(status).send({ success: false, error: error.message });
    });

    registerTreatmentRoutes(app, {
      resolveProjectRoot: async (id: string) => {
        if (id !== project.id) return { projectRoot: tmpDir, project: undefined };
        const loaded = await ProjectService.loadProject(tmpDir);
        project = loaded;
        return { projectRoot: tmpDir, project: loaded };
      },
      imageRegistry,
      fetchImage: async (url) => {
        if (!url.startsWith('https://images.example/')) throw Object.assign(new Error('No such image.'), { statusCode: 502 });
        return { bytes: Buffer.from(REMOTE_PNG, 'base64'), name: 'look.png' };
      },
    });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    vi.restoreAllMocks();
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('adds an image from a link, and takes either a link or a file', async () => {
    const add = (payload: Record<string, unknown>) =>
      app.inject({ method: 'POST', url: `/api/projects/${project.id}/treatment/node_treatment_a/images`, payload });
    const { revision = 0 } = await ProjectService.loadProject(tmpDir);

    expect((await add({ revision })).statusCode).toBe(400);
    expect((await add({ revision, url: 'https://images.example/look.png', base64: REMOTE_PNG })).statusCode).toBe(400);
    expect((await add({ revision, url: 'https://elsewhere.example/look.png' })).statusCode).toBe(502);

    const added = await add({ revision, url: 'https://images.example/look.png' });
    expect(added.statusCode).toBe(200);
    expect(added.json().image).toMatchObject({ name: 'look.png', source: 'uploaded' });
  });

  async function patchImage(imageId: string, change: { guide: boolean; replaceId?: string }) {
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${project.id}/treatment/node_treatment_a/images/${imageId}`,
      payload: { ...change, revision: project.revision },
    });
    if (res.statusCode === 200) project = res.json().project;
    return res;
  }

  it('guides shots with at most 2 images and swaps one out on request', async () => {
    project = await ProjectService.mutateProject(tmpDir, (fresh) => {
      fresh.nodes.node_treatment_a.images = [1, 2, 3].map((i) => ({
        id: `img_${i}`, path: `assets/treatment/node_treatment_a/img_${i}.png`,
        source: i === 1 ? 'uploaded' : 'generated', createdAt: new Date().toISOString(),
      }));
    });
    expect((await patchImage('img_1', { guide: true })).statusCode).toBe(200);
    expect((await patchImage('img_2', { guide: true })).statusCode).toBe(200);
    const refused = await patchImage('img_3', { guide: true });
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({ code: 'GUIDE_LIMIT', guideIds: ['img_1', 'img_2'] });
    const swapped = await patchImage('img_3', { guide: true, replaceId: 'img_1' });
    expect(swapped.statusCode).toBe(200);
    expect(swapped.json().project.nodes.node_treatment_a.images.filter((image: TreatmentImage) => image.guideAt).map((image: TreatmentImage) => image.id)).toEqual(['img_2', 'img_3']);
    expect((await patchImage('img_2', { guide: false })).statusCode).toBe(200);
    expect(project.nodes.node_treatment_a.images!.filter((image) => image.guideAt).map((image) => image.id)).toEqual(['img_3']);
  });

  it('adds and removes uploaded images, enforces image validation, 24-image cap, 400/404/409', async () => {
    const notTreatment = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/treatment/node_story_01/images`,
      payload: { base64: TINY_PNG.toString('base64'), revision: project.revision },
    });
    expect(notTreatment.statusCode).toBe(400);

    const badImage = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/treatment/node_treatment_a/images`,
      payload: { base64: Buffer.from('not-an-image').toString('base64'), revision: project.revision },
    });
    expect(badImage.statusCode).toBe(400);

    const conflict = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/treatment/node_treatment_a/images`,
      payload: { base64: TINY_PNG.toString('base64'), revision: 999 },
    });
    expect(conflict.statusCode).toBe(409);

    for (let i = 0; i < 24; i++) {
      const res = await app.inject({
        method: 'POST',
        url: `/api/projects/${project.id}/treatment/node_treatment_a/images`,
        payload: { base64: TINY_PNG.toString('base64'), name: `ref-${i}.png`, revision: project.revision },
      });
      expect(res.statusCode).toBe(200);
      project = res.json().project;
    }
    expect(project.nodes.node_treatment_a.images).toHaveLength(24);

    const overCap = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/treatment/node_treatment_a/images`,
      payload: { base64: TINY_PNG.toString('base64'), revision: project.revision },
    });
    expect(overCap.statusCode).toBe(400);

    const generationOverCap = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/treatment/node_treatment_a/images/generate`,
      payload: { count: 1, providerId: 'fake-image', revision: project.revision },
    });
    expect(generationOverCap.statusCode).toBe(400);
    expect(generatedCalls).toHaveLength(0);

    const unknownDelete = await app.inject({
      method: 'DELETE',
      url: `/api/projects/${project.id}/treatment/node_treatment_a/images/mb_missing`,
      payload: { revision: project.revision },
    });
    expect(unknownDelete.statusCode).toBe(404);

    // Missing revision is 400.
    const missingRev = await app.inject({
      method: 'DELETE',
      url: `/api/projects/${project.id}/treatment/node_treatment_a/images/${project.nodes.node_treatment_a.images![0].id}`,
    });
    expect(missingRev.statusCode).toBe(400);

    // Truncated PNG is rejected (400).
    const firstId = project.nodes.node_treatment_a.images![0].id;
    const firstPath = project.nodes.node_treatment_a.images![0].path;
    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/projects/${project.id}/treatment/node_treatment_a/images/${firstId}`,
      payload: { revision: project.revision },
    });
    expect(deleted.statusCode).toBe(200);
    expect(deleted.json().project.nodes.node_treatment_a.images).toHaveLength(23);
    await expect(fs.stat(path.join(tmpDir, firstPath))).rejects.toThrow();

    const truncatedPng = TINY_PNG.subarray(0, 28);
    const truncatedRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/treatment/node_treatment_a/images`,
      payload: { base64: truncatedPng.toString('base64'), revision: deleted.json().project.revision },
    });
    expect(truncatedRes.statusCode).toBe(400);
  });

  it('rejects symlinked assets/treatment directory', async () => {
    const outsideDir = await fs.mkdtemp(path.join(os.tmpdir(), 'outside-symlink-'));
    try {
      await fs.mkdir(path.join(tmpDir, 'assets'), { recursive: true });
      await fs.symlink(outsideDir, path.join(tmpDir, 'assets', 'treatment'));
      const res = await app.inject({
        method: 'POST',
        url: `/api/projects/${project.id}/treatment/node_treatment_a/images`,
        payload: { base64: TINY_PNG.toString('base64'), revision: project.revision },
      });
      expect(res.statusCode).toBe(400);
      expect(await fs.readdir(outsideDir)).toEqual([]);
    } finally {
      await fs.rm(outsideDir, { recursive: true, force: true });
    }
  });

  it('generates style frames with guide and upload references, enforces 2-guide cap, and deletes frames', async () => {
    for (let i = 0; i < 4; i++) {
      const res = await app.inject({
        method: 'POST',
        url: `/api/projects/${project.id}/treatment/node_treatment_a/images`,
        payload: { base64: TINY_PNG.toString('base64'), name: `mb-${i}.png`, revision: project.revision },
      });
      project = res.json().project;
    }

    const uploads = project.nodes.node_treatment_a.images!;
    expect(uploads.every((image) => image.source === 'uploaded')).toBe(true);
    expect((await patchImage(uploads[0].id, { guide: true })).statusCode).toBe(200);
    const genRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/treatment/node_treatment_a/images/generate`,
      payload: { count: 3, providerId: 'fake-image', revision: project.revision },
    });
    expect(genRes.statusCode).toBe(200);

    // Wait for background job to append all 3 frames.
    await vi.waitFor(async () => {
      const reloaded = await ProjectService.loadProject(tmpDir);
      expect(reloaded.nodes.node_treatment_a.images).toHaveLength(7);
      project = reloaded;
    });

    expect(generatedCalls).toHaveLength(3);
    expect(generatedCalls[0].negativePrompt).toContain('neon');
    expect(project.nodes.node_treatment_a.images![4]).toMatchObject({
      source: 'generated', prompt: generatedCalls[0].prompt, modelId: 'fake-v1',
    });
    // Guide first, followed by newest uploads, with distinct prompts per frame.
    expect(generatedCalls[0].referenceImagePaths).toEqual([uploads[0].path, uploads[3].path, uploads[2].path]);
    expect(generatedCalls[0].referenceImagePaths).toHaveLength(3);
    expect(new Set(generatedCalls.map((c) => c.prompt)).size).toBe(3);
    expect(generatedCalls[0].prompt).toContain('A courier crosses a flooded city.');
    expect(generatedCalls[0].prompt).toContain('cinematic still, no text, no borders, no collage');

    // Generate another batch with the same guide.
    const genRes2 = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/treatment/node_treatment_a/images/generate`,
      payload: { count: 4, providerId: 'fake-image', revision: project.revision },
    });
    expect(genRes2.statusCode).toBe(200);
    await vi.waitFor(async () => {
      const reloaded = await ProjectService.loadProject(tmpDir);
      expect(reloaded.nodes.node_treatment_a.images).toHaveLength(11);
      project = reloaded;
    });

    const frames = project.nodes.node_treatment_a.images!.filter((image) => image.source === 'generated');
    expect(frames).toHaveLength(7);
    expect((await patchImage(frames[0].id, { guide: true })).statusCode).toBe(200);
    expect((await patchImage(frames[1].id, { guide: true })).statusCode).toBe(409);

    const unknownPatch = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${project.id}/treatment/node_treatment_a/images/sf_missing`,
      payload: { guide: true, revision: project.revision },
    });
    expect(unknownPatch.statusCode).toBe(404);

    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/projects/${project.id}/treatment/node_treatment_a/images/${frames[0].id}`,
      payload: { revision: project.revision },
    });
    expect(delRes.statusCode).toBe(200);
    expect(delRes.json().project.nodes.node_treatment_a.images.filter((image: TreatmentImage) => image.source === 'generated')).toHaveLength(6);
    await expect(fs.stat(path.join(tmpDir, frames[0].path))).rejects.toThrow();
  });

  it('stops style frame generation and deletes discarded file when Treatment changes mid-job', async () => {
    const genRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/treatment/node_treatment_a/images/generate`,
      payload: { count: 2, providerId: 'fake-image', revision: project.revision },
    });
    expect(genRes.statusCode).toBe(200);

    // Mutate the treatment right after job starts so the signature mismatches on persist.
    await ProjectService.mutateProject(tmpDir, (fresh) => {
      fresh.nodes.node_treatment_a.treatment = { lookWords: 'Changed mid-job' };
    });

    await vi.waitFor(async () => {
      const treatmentFiles = await fs.readdir(path.join(tmpDir, 'assets', 'treatment', 'node_treatment_a')).catch(() => []);
      expect(treatmentFiles).toEqual([]);
    });
    const reloaded = await ProjectService.loadProject(tmpDir);
    expect(reloaded.nodes.node_treatment_a.images ?? []).toHaveLength(0);
  });
});
