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
    targetDurationSec: 20,
    aspectRatio: '16:9',
    fps: 24,
    styleMarkdown: '',
    styleTokens: {},
    scenes: [{ id: 'scene_1', name: 'Scene 1', order: 1, targetDurationSec: 20 }],
    edges: {},
    timelines: {},
    nodes: {
      node_story_01: makeNode('node_story_01', 'story'),
      node_treatment_a: makeNode('node_treatment_a', 'treatment', { type: 'treatment', treatment: { mood: 'Calm' } }),
      node_treatment_b: makeNode('node_treatment_b', 'treatment', { type: 'treatment', treatment: { mood: 'Tense' } }),
      node_scene_1: makeNode('node_scene_1', 'scene', { parentId: 'node_story_01', sceneId: 'scene_1' }),
    },
  };
}

describe('treatment routes (production handlers)', () => {
  let projects: Record<string, FilmProject>;
  let app: FastifyInstance;

  beforeEach(async () => {
    projects = {
      proj_1: makeProject('proj_1', 1),
      proj_2: {
        ...makeProject('proj_2', 1),
        nodes: {
          other_treatment: makeNode('other_treatment', 'treatment', { type: 'treatment', treatment: { mood: 'Other' } }),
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
          treatment: treatmentFieldsSchema.optional(),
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
      payload: { direction: { mood: 'Calm' } },
    });
    expect(rejectDirection.statusCode).toBe(400);

    const wrongTreatmentStage = await app.inject({
      method: 'PATCH',
      url: '/api/projects/proj_1/nodes/node_story_01',
      payload: { treatment: { mood: 'Calm' } },
    });
    expect(wrongTreatmentStage.statusCode).toBe(422);

    const wrongLookShiftStage = await app.inject({
      method: 'PATCH',
      url: '/api/projects/proj_1/nodes/node_story_01',
      payload: { lookShift: { mood: 'Tense' } },
    });
    expect(wrongLookShiftStage.statusCode).toBe(422);

    const okTreatment = await app.inject({
      method: 'PATCH',
      url: '/api/projects/proj_1/nodes/node_treatment_a',
      payload: { treatment: { mood: 'Dreamlike', shotLength: '6s' } },
    });
    expect(okTreatment.statusCode).toBe(200);
    expect(projects.proj_1.nodes.node_treatment_a.treatment).toEqual({ mood: 'Dreamlike', shotLength: '6s' });

    const okLookShift = await app.inject({
      method: 'PATCH',
      url: '/api/projects/proj_1/nodes/node_scene_1',
      payload: { lookShift: { monochrome: true } },
    });
    expect(okLookShift.statusCode).toBe(200);
    expect(projects.proj_1.nodes.node_scene_1.lookShift).toEqual({ monochrome: true });
  });
});

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);

describe('treatment moodboard and style frames routes', () => {
  let tmpDir: string;
  let project: FilmProject;
  let app: FastifyInstance;
  let generatedCalls: Array<{ prompt: string; referenceImagePaths?: string[] }>;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'treatment-frames-'));
    generatedCalls = [];
    project = await ProjectService.initProject(tmpDir, 'Style Frames Test', { emptyDAG: true, basePresetId: 'editorial_grain' });
    project.nodes.node_story_01 = makeNode('node_story_01', 'story', {
      ...getDefaultPortsForType('story'),
      artifacts: { logLine: 'A courier crosses a flooded city.' },
    });
    project.nodes.node_treatment_a = makeNode('node_treatment_a', 'treatment', {
      ...getDefaultPortsForType('treatment'),
      type: 'treatment',
      treatment: { mood: 'Melancholic', look: '35mm halation' },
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
        generatedCalls.push({ prompt: req.prompt, referenceImagePaths: req.referenceImagePaths });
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
    });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    vi.restoreAllMocks();
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('adds and removes moodboard images, enforces image validation, 12-image cap, 400/404/409', async () => {
    const notTreatment = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/treatment/node_story_01/moodboard`,
      payload: { base64: TINY_PNG.toString('base64'), revision: project.revision },
    });
    expect(notTreatment.statusCode).toBe(400);

    const badImage = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/treatment/node_treatment_a/moodboard`,
      payload: { base64: Buffer.from('not-an-image').toString('base64'), revision: project.revision },
    });
    expect(badImage.statusCode).toBe(400);

    const conflict = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/treatment/node_treatment_a/moodboard`,
      payload: { base64: TINY_PNG.toString('base64'), revision: 999 },
    });
    expect(conflict.statusCode).toBe(409);

    for (let i = 0; i < 12; i++) {
      const res = await app.inject({
        method: 'POST',
        url: `/api/projects/${project.id}/treatment/node_treatment_a/moodboard`,
        payload: { base64: TINY_PNG.toString('base64'), name: `ref-${i}.png`, revision: project.revision },
      });
      expect(res.statusCode).toBe(200);
      project = res.json().project;
    }
    expect(project.nodes.node_treatment_a.moodboard).toHaveLength(12);

    const overCap = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/treatment/node_treatment_a/moodboard`,
      payload: { base64: TINY_PNG.toString('base64'), revision: project.revision },
    });
    expect(overCap.statusCode).toBe(400);

    const unknownDelete = await app.inject({
      method: 'DELETE',
      url: `/api/projects/${project.id}/treatment/node_treatment_a/moodboard/mb_missing`,
      payload: { revision: project.revision },
    });
    expect(unknownDelete.statusCode).toBe(404);

    // Missing revision is 400.
    const missingRev = await app.inject({
      method: 'DELETE',
      url: `/api/projects/${project.id}/treatment/node_treatment_a/moodboard/${project.nodes.node_treatment_a.moodboard![0].id}`,
    });
    expect(missingRev.statusCode).toBe(400);

    // Truncated PNG is rejected (400).
    const firstId = project.nodes.node_treatment_a.moodboard![0].id;
    const firstPath = project.nodes.node_treatment_a.moodboard![0].path;
    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/projects/${project.id}/treatment/node_treatment_a/moodboard/${firstId}`,
      payload: { revision: project.revision },
    });
    expect(deleted.statusCode).toBe(200);
    expect(deleted.json().project.nodes.node_treatment_a.moodboard).toHaveLength(11);
    await expect(fs.stat(path.join(tmpDir, firstPath))).rejects.toThrow();

    const truncatedPng = TINY_PNG.subarray(0, 28);
    const truncatedRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/treatment/node_treatment_a/moodboard`,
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
        url: `/api/projects/${project.id}/treatment/node_treatment_a/moodboard`,
        payload: { base64: TINY_PNG.toString('base64'), revision: project.revision },
      });
      expect(res.statusCode).toBe(400);
      expect(await fs.readdir(outsideDir)).toEqual([]);
    } finally {
      await fs.rm(outsideDir, { recursive: true, force: true });
    }
  });

  it('generates style frames with moodboard references, enforces 6-approved cap, and deletes frames', async () => {
    for (let i = 0; i < 4; i++) {
      const res = await app.inject({
        method: 'POST',
        url: `/api/projects/${project.id}/treatment/node_treatment_a/moodboard`,
        payload: { base64: TINY_PNG.toString('base64'), name: `mb-${i}.png`, revision: project.revision },
      });
      project = res.json().project;
    }

    const genRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/treatment/node_treatment_a/style-frames`,
      payload: { count: 3, providerId: 'fake-image', revision: project.revision },
    });
    expect(genRes.statusCode).toBe(200);

    // Wait for background job to append all 3 frames.
    await vi.waitFor(async () => {
      const reloaded = await ProjectService.loadProject(tmpDir);
      expect(reloaded.nodes.node_treatment_a.styleFrames).toHaveLength(3);
      project = reloaded;
    });

    expect(generatedCalls).toHaveLength(3);
    // Newest 3 moodboard refs sent, distinct prompts per frame.
    expect(generatedCalls[0].referenceImagePaths).toHaveLength(3);
    expect(new Set(generatedCalls.map((c) => c.prompt)).size).toBe(3);
    expect(generatedCalls[0].prompt).toContain('A courier crosses a flooded city.');
    expect(generatedCalls[0].prompt).toContain('cinematic still, no text, no borders, no collage');

    // Generate 4 more so we have 7 frames to test the 6-approved cap.
    const genRes2 = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/treatment/node_treatment_a/style-frames`,
      payload: { count: 4, providerId: 'fake-image', revision: project.revision },
    });
    expect(genRes2.statusCode).toBe(200);
    await vi.waitFor(async () => {
      const reloaded = await ProjectService.loadProject(tmpDir);
      expect(reloaded.nodes.node_treatment_a.styleFrames).toHaveLength(7);
      project = reloaded;
    });

    const frames = project.nodes.node_treatment_a.styleFrames!;
    for (let i = 0; i < 6; i++) {
      const patchRes = await app.inject({
        method: 'PATCH',
        url: `/api/projects/${project.id}/treatment/node_treatment_a/style-frames/${frames[i].id}`,
        payload: { approved: true, revision: project.revision },
      });
      expect(patchRes.statusCode).toBe(200);
      project = patchRes.json().project;
    }

    const seventhApprove = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${project.id}/treatment/node_treatment_a/style-frames/${frames[6].id}`,
      payload: { approved: true, revision: project.revision },
    });
    expect(seventhApprove.statusCode).toBe(400);

    const unknownPatch = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${project.id}/treatment/node_treatment_a/style-frames/sf_missing`,
      payload: { approved: true, revision: project.revision },
    });
    expect(unknownPatch.statusCode).toBe(404);

    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/projects/${project.id}/treatment/node_treatment_a/style-frames/${frames[0].id}`,
      payload: { revision: project.revision },
    });
    expect(delRes.statusCode).toBe(200);
    expect(delRes.json().project.nodes.node_treatment_a.styleFrames).toHaveLength(6);
    await expect(fs.stat(path.join(tmpDir, frames[0].path))).rejects.toThrow();
  });

  it('stops style frame generation and deletes discarded file when Treatment changes mid-job', async () => {
    const genRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/treatment/node_treatment_a/style-frames`,
      payload: { count: 2, providerId: 'fake-image', revision: project.revision },
    });
    expect(genRes.statusCode).toBe(200);

    // Mutate the treatment right after job starts so the signature mismatches on persist.
    await ProjectService.mutateProject(tmpDir, (fresh) => {
      fresh.nodes.node_treatment_a.treatment = { mood: 'Changed mid-job' };
    });

    await vi.waitFor(async () => {
      const treatmentFiles = await fs.readdir(path.join(tmpDir, 'assets', 'treatment', 'node_treatment_a')).catch(() => []);
      expect(treatmentFiles).toEqual([]);
    });
    const reloaded = await ProjectService.loadProject(tmpDir);
    expect(reloaded.nodes.node_treatment_a.styleFrames ?? []).toHaveLength(0);
  });
});
