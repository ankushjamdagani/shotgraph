import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PREVIS_DETAIL } from '../../src/domain/previsDetail.js';
import { rehearsalPanelAspectRatio } from '../../src/domain/rehearsalIntent.js';
import { currentApprovedRehearsal, rehearsalCameraDefaults } from '../../src/domain/shotRehearsal.js';
import { registerStoryboardRoutes } from '../../src/routes/storyboardRoutes.js';
import { ImageProviderRegistry, type ImageGenerationRequest, type ImageProvider } from '../../src/services/imageProviders.js';
import type { FilmProject } from '../../src/services/projectService.js';
import { resolveRehearsalContext } from '../../src/services/rehearsalContext.js';
import { COMPOSITION_INSTRUCTION } from '../../src/services/storyboardFramePrompt.js';
import { PNG_1X1, shotProject } from '../helpers/shotProject.js';

vi.mock('../../src/services/projectService.js', async () => {
  const actual = await vi.importActual<typeof import('../../src/services/projectService.js')>('../../src/services/projectService.js');
  return { ...actual, ProjectService: { loadProject: vi.fn(), mutateProject: vi.fn(), saveProject: vi.fn() } };
});
import { ProjectService } from '../../src/services/projectService.js';

function makeProvider(imageToImage = true) {
  const calls: ImageGenerationRequest[] = [];
  const provider: ImageProvider & { calls: ImageGenerationRequest[] } = {
    id: 'fake', modelPolicy: 'catalog', label: 'Fake', defaultModelId: 'fake-1', models: [{ id: 'fake-1', label: 'Fake 1' }],
    capabilities: { textToImage: true, imageToImage, multiReference: true, maxVariations: 1, aspectRatios: ['16:9', '9:16'] },
    availability: async () => ({ status: 'ready' }),
    generate: async request => {
      calls.push(request);
      return { images: [{ bytes: Buffer.from(PNG_1X1, 'base64'), mimeType: 'image/png' }], providerId: 'fake', modelId: request.modelId };
    },
    calls,
  };
  return provider;
}

/** The previs snapshot the approve route would store for the fixture, so it counts as current. */
function approveRehearsal(project: FilmProject) {
  const board = project.nodes.board_1!;
  const panel = board.storyboardPanels![0]!;
  const previs = project.nodes.previs_1!;
  const ratio = rehearsalPanelAspectRatio(panel, board.artifacts.metadata?.aspectRatio, project.aspectRatio);
  const defaults = rehearsalCameraDefaults(panel, previs.shotContextOverrides);
  previs.shotContextOverrides = { cameraMovement: 'push_in', lensFocalLength: '85mm' };
  panel.frame = undefined;
  panel.frameTakes = [];
  panel.keyframeApproval = undefined;
  previs.approvedRehearsal = {
    id: 'rehearsal_1', durationSec: 2, aspectRatio: ratio, fps: project.fps,
    camera: { cameraMovement: 'push_in', lensFocalLength: '85mm', aperture: rehearsalCameraDefaults(panel, previs.shotContextOverrides).aperture ?? defaults.aperture },
    context: resolveRehearsalContext(project, board, panel, ratio, previs),
    detailLevel: DEFAULT_PREVIS_DETAIL,
    blocking: structuredClone(previs.previsBlocking),
    frames: { startUrl: 'assets/rehearsal/previs_1/start.png', endUrl: 'assets/rehearsal/previs_1/end.png', capturedAt: '2026-01-01T00:00:00Z' },
  };
}

describe('keyframes', () => {
  let app: FastifyInstance;
  let root: string;
  let project: FilmProject;
  let provider: ReturnType<typeof makeProvider>;

  async function boot(imageToImage = true) {
    provider = makeProvider(imageToImage);
    app = Fastify();
    app.setErrorHandler((error: any, _request, reply) => reply.code(error.statusCode || 500).send({ success: false, error: error.message }));
    registerStoryboardRoutes(app, {
      imageRegistry: new ImageProviderRegistry([provider]),
      resolveProjectRoot: async () => ({ projectRoot: root, project: structuredClone(project) }),
    });
    await app.ready();
  }

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'keyframe-routes-'));
    project = { ...shotProject(), projectRoot: root };
    approveRehearsal(project);
    vi.mocked(ProjectService.loadProject).mockImplementation(async () => structuredClone(project));
    vi.mocked(ProjectService.saveProject).mockImplementation(async next => { project = structuredClone(next); });
    vi.mocked(ProjectService.mutateProject).mockImplementation(async (_root, updater) => {
      const fresh = structuredClone(project);
      if (await updater(fresh) !== false) project = fresh;
      return structuredClone(project);
    });
    await boot();
  });
  afterEach(async () => {
    await app.close();
    await fs.rm(root, { recursive: true, force: true });
  });

  const base = '/api/projects/project_1/nodes/board_1/storyboard-panels/panel_1';
  async function generate(payload: object) {
    const start = await app.inject({ method: 'POST', url: `${base}/frames`, payload });
    if (start.statusCode !== 202) return start;
    for (let attempt = 0; attempt < 200; attempt += 1) {
      const body = (await app.inject({ url: `/api/projects/project_1/nodes/board_1/storyboard-jobs/${start.json().job.id}` })).json();
      if (body.job.status === 'complete' || body.job.status === 'failed') return { statusCode: 200, json: () => body } as any;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    throw new Error('timed out');
  }

  it('the fixture rehearsal counts as current', () => {
    expect(currentApprovedRehearsal(project, project.nodes.previs_1)?.id).toBe('rehearsal_1');
  });

  it('draws a keyframe over the previs start frame: first reference, explicit instruction, recorded on the take', async () => {
    await fs.mkdir(path.join(root, 'assets/rehearsal/previs_1'), { recursive: true });
    await fs.writeFile(path.join(root, 'assets/rehearsal/previs_1/start.png'), Buffer.from(PNG_1X1, 'base64'));
    const finished = (await generate({ providerId: 'fake', style: 'cinematic_frame' })).json();
    expect(finished.job.status).toBe('complete');
    const [call] = provider.calls;
    expect(call!.referenceImagePaths![0]).toBe('assets/rehearsal/previs_1/start.png');
    expect(call!.prompt).toContain(COMPOSITION_INSTRUCTION);
    expect(call!.prompt).toContain('match this composition, camera position and subject placement exactly; render in the project style');
    const frame = project.nodes.board_1!.storyboardPanels![0]!.frame!;
    expect(frame).toMatchObject({
      kind: 'keyframe', which: 'start',
      compositionSource: { kind: 'previs', rehearsalId: 'rehearsal_1', previsNodeId: 'previs_1', frameUrl: 'assets/rehearsal/previs_1/start.png', which: 'start' },
    });
    // Generating the keyframe does not un-approve the rehearsal it came from.
    expect(currentApprovedRehearsal(project, project.nodes.previs_1)?.id).toBe('rehearsal_1');
  });

  it('draws a keyframe in the film look even when the board style is a sketch', async () => {
    const finished = (await generate({ providerId: 'fake', style: 'storyboard_sketch' })).json();
    expect(finished.job.status).toBe('complete');
    const [call] = provider.calls;
    expect(call!.prompt).toMatch(/^Final-look keyframe/);
    expect(call!.prompt).not.toMatch(/graphite pencil|black-and-white pencil storyboard/i);
    expect(call!.negativePrompt ?? '').not.toContain('full-colour painting');
  });

  it('draws the end keyframe from the end frame without replacing the start frame', async () => {
    await generate({ providerId: 'fake', style: 'cinematic_frame' });
    const start = project.nodes.board_1!.storyboardPanels![0]!.frame!;
    await generate({ providerId: 'fake', style: 'cinematic_frame', which: 'end' });
    const panel = project.nodes.board_1!.storyboardPanels![0]!;
    expect(provider.calls[1]!.referenceImagePaths![0]).toBe('assets/rehearsal/previs_1/end.png');
    expect(panel.frame!.id).toBe(start.id);
    expect(panel.endFrame).toMatchObject({ kind: 'keyframe', which: 'end', compositionSource: { which: 'end', frameUrl: 'assets/rehearsal/previs_1/end.png' } });
    expect(panel.frameTakes).toHaveLength(2);
  });

  it('a panel without approved rehearsal frames still draws a plain storyboard frame, and cannot draw an end keyframe', async () => {
    project.nodes.previs_1!.approvedRehearsal!.frames = undefined;
    expect((await generate({ providerId: 'fake' })).json().job.status).toBe('complete');
    expect(provider.calls[0]!.prompt).not.toContain(COMPOSITION_INSTRUCTION);
    expect(project.nodes.board_1!.storyboardPanels![0]!.frame!.kind).toBeUndefined();
    const end = await generate({ providerId: 'fake', which: 'end' });
    expect(end.json().job.status).toBe('failed');
    expect(end.json().job.error).toMatch(/end keyframe/);
  });

  it('refuses a provider that cannot take a composition image', async () => {
    await app.close();
    await boot(false);
    const body = (await generate({ providerId: 'fake' })).json();
    expect(body.job.status).toBe('failed');
    expect(body.job.error).toMatch(/cannot take a composition image/);
    expect(provider.calls).toHaveLength(0);
  });

  describe('approval', () => {
    const approve = (payload: object) => app.inject({ method: 'POST', url: `${base}/keyframe-approval`, payload });

    it('approves a generated frame, then withdraws the approval', async () => {
      await generate({ providerId: 'fake' });
      const frame = project.nodes.board_1!.storyboardPanels![0]!.frame!;
      const response = await approve({});
      expect(response.json().keyframeApproval).toMatchObject({ startFrameId: frame.id });
      expect(project.nodes.board_1!.storyboardPanels![0]!.keyframeApproval?.startFrameId).toBe(frame.id);
      expect((await approve({ approved: false })).json().keyframeApproval).toBeNull();
      expect(project.nodes.board_1!.storyboardPanels![0]!.keyframeApproval).toBeUndefined();
    });

    it('refuses frames the panel does not have', async () => {
      expect((await approve({})).statusCode).toBe(422);
      expect((await approve({ startFrameId: 'nope' })).statusCode).toBe(422);
    });
  });

  describe('schematic.svg', () => {
    it('serves the schematic drawn from the panel spec', async () => {
      const response = await app.inject({ url: `${base}/schematic.svg` });
      expect(response.statusCode).toBe(200);
      expect(response.headers['content-type']).toMatch(/^image\/svg\+xml/);
      expect(response.body).toContain('data-shot-size="CU"');
      expect(response.body).toContain('data-move="push_in"');
      expect(response.body).toContain('data-direction="R->L"');
      expect(response.body).toMatch(/data-role="duration"[^>]*>2s</);
      expect((await app.inject({ url: `${base}/schematic.svg?aspectRatio=9:16` })).statusCode).toBe(200);
      expect(response.body).toBe((await app.inject({ url: `${base}/schematic.svg` })).body);
    });

    it('404s for an unknown panel', async () => {
      expect((await app.inject({ url: '/api/projects/project_1/nodes/board_1/storyboard-panels/nope/schematic.svg' })).statusCode).toBe(404);
    });
  });
});
