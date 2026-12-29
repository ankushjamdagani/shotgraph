import { cameraOf } from '../helpers/cameras.js';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FilmProject } from '../../src/services/projectService.js';
import { registerShotRoutes } from '../../src/routes/shotRoutes.js';
import { PNG_1X1, shotProject } from '../helpers/shotProject.js';

vi.mock('../../src/services/projectService.js', async () => {
  const actual = await vi.importActual<typeof import('../../src/services/projectService.js')>('../../src/services/projectService.js');
  return { ...actual, ProjectService: { loadProject: vi.fn(), mutateProject: vi.fn(), saveProject: vi.fn() } };
});
import { ProjectService } from '../../src/services/projectService.js';

describe('shot routes', () => {
  let app: FastifyInstance;
  let root: string;
  let project: FilmProject;

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'shot-routes-'));
    project = { ...shotProject(), projectRoot: root };
    vi.mocked(ProjectService.mutateProject).mockImplementation(async (_root, updater) => {
      const fresh = structuredClone(project);
      if (await updater(fresh) !== false) project = fresh;
      return structuredClone(project);
    });
    app = Fastify();
    app.setErrorHandler((error: any, _request, reply) => reply.code(error.statusCode || 500).send({ success: false, error: error.message }));
    registerShotRoutes(app, { resolveProjectRoot: async () => ({ projectRoot: root, project: structuredClone(project) }) });
    await app.ready();
  });
  afterEach(async () => {
    await app.close();
    await fs.rm(root, { recursive: true, force: true });
  });

  describe('POST rehearsal-frames', () => {
    const post = (payload: unknown, previs = 'previs_1') => app.inject({ method: 'POST', url: `/api/projects/project_1/nodes/${previs}/shots/panel_1/rehearsal-frames`, payload: payload as object });

    it('stores the start and end PNGs under project media and records them on the approved rehearsal', async () => {
      const response = await post({ rehearsalId: 'rehearsal_1', startBase64: `data:image/png;base64,${PNG_1X1}`, endBase64: PNG_1X1 });
      expect(response.statusCode).toBe(200);
      const { frames } = response.json();
      expect(frames.startUrl).toMatch(/^assets\/rehearsal\/previs_1\/rehearsal_1-start-[0-9a-f]{12}\.png$/);
      expect(frames.endUrl).toMatch(/^assets\/rehearsal\/previs_1\/rehearsal_1-end-[0-9a-f]{12}\.png$/);
      await expect(fs.readFile(path.join(root, frames.startUrl))).resolves.toEqual(Buffer.from(PNG_1X1, 'base64'));
      expect(project.nodes.shot_1.sourceRehearsal?.frames).toEqual(frames);
      expect(cameraOf(project.nodes.previs_1.previsShots!.panel_1).approvedRehearsal?.frames).toMatchObject({ startUrl: frames.startUrl, endUrl: frames.endUrl });
    });

    it('uses the start frame for both ends when no end frame is sent', async () => {
      const { frames } = (await post({ rehearsalId: 'rehearsal_1', startBase64: PNG_1X1 })).json();
      expect(frames.endUrl).toBe(frames.startUrl);
    });

    it('leaves a different adopted rehearsal intact', async () => {
      const adopted = project.nodes.shot_1.sourceRehearsal!;
      adopted.id = 'earlier';
      const previous = structuredClone(adopted.frames);
      expect((await post({ rehearsalId: 'rehearsal_1', startBase64: PNG_1X1 })).statusCode).toBe(200);
      expect(project.nodes.shot_1.sourceRehearsal?.frames).toEqual(previous);
    });

    it('refuses frames for a rehearsal that is not the approved one, a non-previs node and non-PNG bytes', async () => {
      expect((await post({ rehearsalId: 'other', startBase64: PNG_1X1 })).statusCode).toBe(409);
      expect((await post({ rehearsalId: 'rehearsal_1', startBase64: PNG_1X1 }, 'board_1')).statusCode).toBe(404);
      const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32)]).toString('base64');
      expect((await post({ rehearsalId: 'rehearsal_1', startBase64: jpeg })).statusCode).toBe(400);
      expect((await post({ rehearsalId: 'rehearsal_1' })).statusCode).toBeGreaterThanOrEqual(400);
    });
  });

  describe('GET bundle', () => {
    const get = (shot = 'shot_1', query = '') => app.inject({ url: `/api/projects/project_1/shots/${shot}/bundle${query}` });

    it('builds, stores and renders the bundle for every adapter', async () => {
      const response = await get('shot_1', '?seed=4');
      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(body).toMatchObject({ success: true, ready: true, blockers: [], previous: null });
      expect(body.bundle.controls.seed).toBe(4);
      expect(body.path).toBe(`.studio/bundles/shot_1/${body.hash}.json`);
      await expect(fs.stat(path.join(root, body.path))).resolves.toBeTruthy();
      expect(Object.keys(body.renderings).sort()).toEqual(['comfyui', 'higgsfield', 'kling', 'veo']);
      expect(body.renderings.kling.request.image).toBe(body.bundle.images.startFrame.url);
      expect(body.capabilities.kling.exclusions[0]).toMatchObject({ when: 'endFrame', drops: 'cameraPreset' });
    });

    it('applies the trim window and is stable for the same inputs', async () => {
      const first = (await get('shot_1', '?trimIn=0.5&trimOut=1')).json();
      expect(first.bundle.motion).toMatchObject({ cutDurationSec: 0.5, trim: { inSec: 0.5, outSec: 1 } });
      expect((await get('shot_1', '?trimIn=0.5&trimOut=1')).json().hash).toBe(first.hash);
    });

    it('reports blockers instead of a bundle while no keyframe is approved', async () => {
      project = { ...shotProject({ approvedKeyframe: false }), projectRoot: root };
      const body = (await get()).json();
      expect(body).toMatchObject({ success: true, ready: false, bundle: null, renderings: null });
      expect(body.blockers[0]).toMatch(/approved keyframe/);
    });

    it('404s for an unknown shot', async () => {
      expect((await get('board_1')).statusCode).toBe(404);
    });
  });
});
