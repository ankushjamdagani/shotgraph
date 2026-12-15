import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  assertTreatmentPatchStage,
  registerTreatmentRoutes,
  treatmentFieldsSchema,
} from '../../src/routes/treatmentRoutes.js';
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
