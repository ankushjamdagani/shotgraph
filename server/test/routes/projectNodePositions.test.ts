import Fastify from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  applyNodePositions,
  nodePositionsBodySchema,
  projectPatchBodySchema,
} from '../../src/services/projectPatch.js';
import type { FilmProject } from '../../src/services/projectService.js';

function makeProject(revision = 2): FilmProject {
  return {
    id: 'proj_1',
    name: 'Test Film',
    revision,
    aspectRatio: '16:9',
    fps: 24,
    scenes: [],
    edges: {},
    timelines: {},
    nodes: {
      node_idea: {
        id: 'node_idea',
        parentId: null,
        stage: 'ideation',
        title: 'Idea',
        prompt: '',
        versionLabel: 'v1',
        modelEngine: 'external',
        position: { x: 0, y: 0 },
        artifacts: {},
        metadata: { createdAt: '2026-01-01T00:00:00Z', status: 'idle' },
      } as any,
      node_editor: {
        id: 'node_editor',
        parentId: null,
        type: 'editor.video',
        stage: 'assembly',
        title: 'Video',
        prompt: '',
        versionLabel: 'v1',
        modelEngine: 'external',
        position: { x: 400, y: 120 },
        artifacts: {},
        metadata: { createdAt: '2026-01-01T00:00:00Z', status: 'idle' },
      } as any,
    },
  } as unknown as FilmProject;
}

function buildTestServer(project: FilmProject, saveProject = vi.fn(async () => {})) {
  const server = Fastify();
  server.setErrorHandler((error: any, _request, reply) => {
    const status = error instanceof z.ZodError ? 400 : error.statusCode || 500;
    reply.code(status).send({
      success: false,
      error: error instanceof z.ZodError
        ? error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')
        : error.message,
    });
  });
  server.patch('/api/projects/:id', async (req, reply) => {
    const updates = projectPatchBodySchema.parse(req.body);
    if (updates.revision !== undefined && updates.revision !== (project.revision || 0)) {
      return reply.code(409).send({ success: false, error: 'Project changed. Reload before saving.' });
    }
    Object.assign(project, updates);
    await saveProject();
    return { success: true, project };
  });
  server.patch('/api/projects/:id/node-positions', async (req, reply) => {
    const { positions, revision } = nodePositionsBodySchema.parse(req.body);
    if (revision !== (project.revision || 0)) {
      return reply.code(409).send({ success: false, error: 'Project changed. Reload before saving.' });
    }
    applyNodePositions(project, positions);
    await saveProject();
    return { success: true, project };
  });
  return { server, saveProject };
}

describe('project node-positions and PATCH /api/projects/:id schema', () => {
  it('merges moved node positions and keeps nodes added after the client view', async () => {
    const project = makeProject(2);
    const { server, saveProject } = buildTestServer(project);

    const res = await server.inject({
      method: 'PATCH',
      url: '/api/projects/proj_1/node-positions',
      payload: {
        positions: {
          node_idea: { x: 150, y: 80 },
          unknown_node: { x: 999, y: 999 },
        },
        revision: 2,
      },
    });

    expect(res.statusCode).toBe(200);
    expect(saveProject).toHaveBeenCalledOnce();
    expect(project.nodes.node_idea.position).toEqual({ x: 150, y: 80 });
    expect(project.nodes.node_editor).toBeDefined();
    expect(project.nodes.node_editor.position).toEqual({ x: 400, y: 120 });
    expect(project.nodes.unknown_node).toBeUndefined();
  });

  it('rejects nodes in PATCH /api/projects/:id with 400', async () => {
    const project = makeProject(2);
    const { server } = buildTestServer(project);

    const res = await server.inject({
      method: 'PATCH',
      url: '/api/projects/proj_1',
      payload: {
        nodes: project.nodes,
        revision: 2,
      },
    });

    expect(res.statusCode).toBe(400);
    expect(res.json().success).toBe(false);
  });

  it('returns 409 when node-positions has a stale revision', async () => {
    const project = makeProject(5);
    const { server, saveProject } = buildTestServer(project);

    const res = await server.inject({
      method: 'PATCH',
      url: '/api/projects/proj_1/node-positions',
      payload: {
        positions: { node_idea: { x: 10, y: 20 } },
        revision: 4,
      },
    });

    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ success: false, error: 'Project changed. Reload before saving.' });
    expect(saveProject).not.toHaveBeenCalled();
  });
});
