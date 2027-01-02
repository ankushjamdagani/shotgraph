import { cameraOf } from '../helpers/cameras.js';
import { activeShot } from '../../src/domain/activeChoices.js';
import { shotLayout } from '../../src/domain/shotSet.js';
import { registerShotKeyframeRoutes } from '../../src/routes/shotKeyframeRoutes.js';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rehearsalPanelAspectRatio } from '../../src/domain/rehearsalIntent.js';
import { currentApprovedRehearsal, rehearsalCameraDefaults } from '../../src/domain/shotRehearsal.js';
import { cancelStoryboardJob, registerStoryboardRoutes } from '../../src/routes/storyboardRoutes.js';
import { ImageProviderRegistry, type ImageGenerationRequest, type ImageProvider } from '../../src/services/imageProviders.js';
import type { FilmProject } from '../../src/services/projectService.js';
import { resolveRehearsalContext } from '../../src/services/rehearsalContext.js';
import { COMPOSITION_INSTRUCTION, DETAILED_PLACE_INSTRUCTION, buildStoryboardFramePrompt, resolveShotComposition } from '../../src/services/storyboardFramePrompt.js';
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
  const panel = board.shotList![0]!;
  const previs = project.nodes.previs_1!;
  const shot = cameraOf(previs.previsShots!.panel_1);
  const ratio = rehearsalPanelAspectRatio(panel, board.artifacts.metadata?.aspectRatio, project.aspectRatio);
  const defaults = rehearsalCameraDefaults(panel, shot.camera);
  shot.camera = { cameraMovement: 'push_in', lensFocalLength: '85mm' };
  panel.frame = undefined;
  panel.frameTakes = [];
  project.nodes.shot_1.keyframes = undefined;
  shot.approvedRehearsal = {
    id: 'rehearsal_1', durationSec: 2, aspectRatio: ratio, fps: project.fps,
    camera: { cameraMovement: 'push_in', lensFocalLength: '85mm', aperture: rehearsalCameraDefaults(panel, shot.camera).aperture ?? defaults.aperture },
    context: resolveRehearsalContext(project, board, panel, ratio, previs),
    detailLevel: 'look',
    ownChanges: structuredClone(shot.changes), blocking: shotLayout(project, previs, board.shotList, 'panel_1'),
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
    for (const register of [registerStoryboardRoutes, registerShotKeyframeRoutes]) register(app, {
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

  const shotUrl = '/api/projects/project_1/nodes/shot_1';
  const base = '/api/projects/project_1/nodes/board_1/plans/panel_1';
  async function generate(payload: object, batch = false) {
    const start = await app.inject({ method: 'POST', url: batch ? '/api/projects/project_1/nodes/board_1/keyframes/batch' : `${shotUrl}/keyframes${'frameId' in payload ? '/change' : ''}`, payload: { which: 'start', ...payload } });
    if (start.statusCode !== 202) return start;
    for (let attempt = 0; attempt < 200; attempt += 1) {
      const body = (await app.inject({ url: `/api/projects/project_1/nodes/${batch ? 'board_1' : 'shot_1'}/plan-jobs/${start.json().job.id}` })).json();
      if (body.job.status === 'complete' || body.job.status === 'failed') return { statusCode: 200, json: () => body } as any;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    throw new Error('timed out');
  }

  const notes = [{ x: .22, y: .31, text: 'Fix the lamp' }];
  const status = async () => (await app.inject({ url: shotUrl + '/keyframes/status' })).json().takes;
  it.each([1, 4])('changes a frame with limit %i, inheriting freshness and keeping the original', async limit => {
    provider.capabilities.multiReference = limit > 1;
    await generate({ providerId: 'fake', style: 'cinematic_frame', refinement: { negative: 'Logos' } });
    const first = project.nodes.shot_1.keyframes!.takes[0];
    const result = await generate({ frameId: first.id, providerId: 'fake', notes, marked: PNG_1X1 });
    expect(result.json().job).toMatchObject({ status: 'complete', changeOf: first.id });
    const paths = provider.calls[1].referenceImagePaths!;
    expect(paths[0]).toBe(first.mediaUrl);
    expect(paths).toHaveLength(limit === 1 ? 1 : 2);
    if (paths[1]) await expect(fs.access(path.join(root, paths[1]))).rejects.toThrow();
    const changed = project.nodes.shot_1.keyframes!.takes[1];
    expect(changed).toMatchObject({ source: 'generated', changedFrom: { frameId: first.id, notes }, madeInSec: expect.any(Number),
      madeFrom: first.madeFrom, promptHash: first.promptHash, negativePrompt: expect.stringContaining('Logos') });
    expect((await status())[changed.id]).toBe('fresh');
    project.nodes.board_1.shotList![0].action = 'Another action';
    expect((await status())[changed.id]).toBe('stale');
  });

  it('changes an imported end without a camera and validates its picture and notes', async () => {
    delete project.nodes.shot_1.sourceRehearsal;
    const frame = (await app.inject({ method: 'POST', url: shotUrl + '/keyframes/import', payload: { which: 'end', base64: PNG_1X1 } })).json().frame;
    const body = { providerId: 'fake', which: 'end', frameId: frame.id, notes };
    expect((await generate({ ...body, which: 'start' })).statusCode).toBe(422);
    expect((await generate({ ...body, notes: [] })).statusCode).not.toBe(200);
    expect((await generate({ ...body, marked: 'bad' })).statusCode).toBe(400);
    const job = (await generate(body)).json().job;
    expect((await status())[job.frameId]).toBe('imported');
    provider.capabilities.imageToImage = false;
    expect((await generate(body)).statusCode).toBe(422);
    provider.capabilities.imageToImage = true;
    await fs.unlink(path.join(root, frame.mediaUrl));
    expect((await generate(body)).statusCode).toBe(422);
  });

  it.each(['failure', 'cancel'])('removes a marked copy after %s', async outcome => {
    await generate({ providerId: 'fake' });
    const frameId = project.nodes.shot_1.keyframes!.selection.startFrameId;
    let copy = '';
    provider.generate = async (request, signal) => {
      copy = path.join(root, request.referenceImagePaths![1]);
      await fs.access(copy);
      if (outcome === 'cancel' && !signal.aborted) await new Promise(resolve => signal.addEventListener('abort', resolve));
      throw new Error('Stopped');
    };
    const job = (await app.inject({ method: 'POST', url: shotUrl + '/keyframes/change',
      payload: { which: 'start', providerId: 'fake', frameId, notes, marked: PNG_1X1 } })).json().job;
    await vi.waitFor(() => expect(copy).toBeTruthy());
    if (outcome === 'cancel') cancelStoryboardJob(project.id, job.id);
    await vi.waitFor(async () => expect(fs.access(copy)).rejects.toThrow());
    await vi.waitFor(async () => expect((await app.inject({ url: `${shotUrl}/plan-jobs/${job.id}` })).json().job.status).toMatch(/failed|cancelled/));
    // The frame it was to change is still there and fine.
    expect(project.nodes.shot_1.keyframes!.errors?.start).toBeUndefined();
  });

  it('only promotes the first result and respects a selection made while waiting', async () => {
    const releases: (() => void)[] = [];
    const original = provider.generate;
    provider.generate = async (...args) => {
      await new Promise<void>(resolve => releases.push(resolve));
      return original(...args);
    };
    const launch = (direction: string) => generate({ providerId: 'fake', direction });
    const first = launch('one'), second = launch('two');
    await vi.waitFor(() => expect(releases).toHaveLength(2));
    releases[0]();
    await first;
    releases[1]();
    await second;
    const keys = project.nodes.shot_1.keyframes!;
    expect(keys.selection.startFrameId).toBe(keys.takes[0].id);
    const third = launch('three');
    await vi.waitFor(() => expect(releases).toHaveLength(3));
    keys.selection.startFrameId = keys.takes[1].id;
    releases[2]();
    await third;
    expect(project.nodes.shot_1.keyframes!.selection.startFrameId).toBe(keys.takes[1].id);
  });

  it('excludes changing continuity pictures from the hash even when they displace other pictures', async () => {
    await generate({ providerId: 'fake' });
    const shot = project.nodes.shot_1, node = project.nodes.board_1;
    const build = (before: string) => buildStoryboardFramePrompt({ project, node, shot, before, which: 'end',
      keyframe: true, panel: node.shotList![0], style: 'cinematic_frame', supportedAspectRatios: ['16:9'],
      composition: resolveShotComposition(project, shot, 'end'), refinement: { shotBefore: true } });
    const initial = build('before.png');
    expect(initial.pictures?.sent.map(p => p.role)).toEqual(expect.arrayContaining(['other_end', 'shot_before']));
    shot.keyframes!.takes[0].mediaUrl = 'another.png';
    const later = build('redrawn.png');
    expect(initial.referenceImagePaths).not.toEqual(later.referenceImagePaths);
    expect(initial.promptHash).toBe(later.promptHash);
  });

  it('the fixture rehearsal counts as current', () => {
    expect(currentApprovedRehearsal(project, project.nodes.previs_1, 'panel_1')?.id).toBe('rehearsal_1');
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
    const frame = project.nodes.shot_1.keyframes!.takes[0];
    expect(frame).toMatchObject({
      kind: 'keyframe', which: 'start',
      compositionSource: { kind: 'previs', rehearsalId: 'rehearsal_1', previsNodeId: 'previs_1', frameUrl: 'assets/rehearsal/previs_1/start.png', which: 'start' },
    });
    // Generating the keyframe does not un-approve the rehearsal it came from.
    expect(currentApprovedRehearsal(project, project.nodes.previs_1, 'panel_1')?.id).toBe('rehearsal_1');
  });

  it.each(['detail', 'plan'] as const)('a frame staged in a %s 3D set keeps or replaces what it shows', async kind => {
    const now = '2026-12-24T00:00:00.000Z';
    const version = { id: 'version_1', kind, createdAt: now, cost: {} as never };
    // The place's newest version is not the one the shot was approved in.
    const newer = { ...version, id: 'version_2', kind: kind === 'detail' ? 'plan' as const : 'detail' as const };
    project.builtPlaces = { place_1: { id: 'place_1', name: 'Street', versionId: 'version_2', versions: [version, newer], createdAt: now, updatedAt: now } };
    const shot = project.nodes.shot_1;
    shot.sourceRehearsal = { ...shot.sourceRehearsal!, context: { ...shot.sourceRehearsal!.context!, builtPlace: { placeId: 'place_1', versionId: 'version_1' } } };
    const composition = resolveShotComposition(project, shot, 'start');
    expect(Boolean(composition?.detailedPlace)).toBe(kind === 'detail');
    const board = project.nodes.board_1;
    const { prompt } = buildStoryboardFramePrompt({ project, node: board, panel: board.shotList![0], style: 'cinematic_frame', supportedAspectRatios: ['16:9'], keyframe: true, composition });
    expect(prompt).toContain(kind === 'detail' ? DETAILED_PLACE_INSTRUCTION : COMPOSITION_INSTRUCTION);
    expect(prompt).not.toContain(kind === 'detail' ? COMPOSITION_INSTRUCTION : DETAILED_PLACE_INSTRUCTION);
  });

  it('says beforehand exactly what is sent, and saves it with the frame', async () => {
    await fs.mkdir(path.join(root, 'assets/rehearsal/previs_1'), { recursive: true });
    await fs.writeFile(path.join(root, 'assets/rehearsal/previs_1/start.png'), Buffer.from(PNG_1X1, 'base64'));
    const refinement = { direction: 'Warmer light', negative: 'Text' };
    const before = structuredClone(project);
    const asked = (await app.inject({ method: 'POST', url: `${shotUrl}/keyframes/inputs`, payload: { which: 'start', providerId: 'fake', refinement } })).json();
    expect(project).toEqual(before);
    await generate({ providerId: 'fake', style: 'cinematic_frame', refinement });
    const [call] = provider.calls;
    expect(asked.pictures.sent.map((picture: { path: string }) => picture.path)).toEqual(call!.referenceImagePaths);
    expect(asked).toMatchObject({ prompt: call!.prompt, negative: call!.negativePrompt });
    expect(asked.sections.find(({ key }: { key: string }) => key === 'frame_direction').text).toContain('Warmer light');
    expect(project.nodes.shot_1.keyframes!.takes[0]).toMatchObject({ madeFrom: asked.pictures, negativePrompt: asked.negative });
  });

  it('draws a keyframe in the film look even when the board style is a sketch', async () => {
    const finished = (await generate({ providerId: 'fake', style: 'storyboard_sketch' })).json();
    expect(finished.job.status).toBe('complete');
    const [call] = provider.calls;
    expect(call!.prompt).toMatch(/^Final-look keyframe/);
    expect(call!.prompt).not.toMatch(/graphite pencil|black-and-white pencil storyboard/i);
    expect(call!.negativePrompt ?? '').not.toContain('full-colour painting');
  });

  it('includes request refinement direction and negative in the keyframe prompt, stored frame, and status', async () => {
    const finished = (await generate({
      providerId: 'fake',
      refinement: { direction: '  Warm golden rim light on the coat  ', negative: '  lens flare, modern glasses  ' },
    })).json();
    expect(finished.job.status).toBe('complete');
    expect(provider.calls[0]!.prompt).toContain('Frame direction: Warm golden rim light on the coat');
    expect(provider.calls[0]!.negativePrompt).toContain('lens flare, modern glasses');
    const frame = project.nodes.shot_1.keyframes!.takes[0]!;
    expect(frame.refinement).toEqual({
      direction: 'Warm golden rim light on the coat',
      negative: 'lens flare, modern glasses',
    });
    const status = await app.inject({ url: `${shotUrl}/keyframes/status` });
    expect(status.statusCode).toBe(200);
    expect(status.json()).toMatchObject({ takes: { [frame.id]: 'fresh' } });
  });

  it('draws the end keyframe from the end frame without replacing the start frame', async () => {
    await generate({ providerId: 'fake', style: 'cinematic_frame' });
    const start = project.nodes.shot_1.keyframes!.takes[0];
    await generate({ providerId: 'fake', style: 'cinematic_frame', which: 'end' });
    const keys = project.nodes.shot_1.keyframes!;
    expect(provider.calls[1]!.referenceImagePaths![0]).toBe('assets/rehearsal/previs_1/end.png');
    expect(provider.calls[1].referenceImagePaths?.[1]).toBe(start.mediaUrl);
    expect(keys.selection.startFrameId).toBe(start.id);
    expect(keys.takes[1]).toMatchObject({ kind: 'keyframe', which: 'end', compositionSource: { which: 'end', frameUrl: 'assets/rehearsal/previs_1/end.png' } });
    expect(keys.takes).toHaveLength(2);
  });

  it('says which views the newest approved camera has, before the shot takes it over', async () => {
    const status = async () => (await app.inject({ url: `${shotUrl}/keyframes/status` })).json();
    const now = structuredClone(currentApprovedRehearsal(project, project.nodes.previs_1, 'panel_1')!);
    project.nodes.shot_1.sourceRehearsal = now;
    expect((await status()).next).toBeUndefined();
    project.nodes.shot_1.sourceRehearsal = { ...now, id: 'rehearsal_0', frames: { startUrl: 'assets/rehearsal/previs_1/old.png', endUrl: '', capturedAt: now.frames!.capturedAt } };
    expect(await status()).toMatchObject({
      rehearsal: { kind: 'update_available' }, composition: { start: 'assets/rehearsal/previs_1/old.png' },
      next: { start: 'assets/rehearsal/previs_1/start.png', end: 'assets/rehearsal/previs_1/end.png' },
    });
    expect((await status()).composition.end).toBeUndefined();
    expect(project.nodes.shot_1.sourceRehearsal!.id).toBe('rehearsal_0');
  });

  it('an unrehearsed Shot draws an uncomposed start, and cannot draw an end keyframe', async () => {
    project.nodes.shot_1.sourceRehearsal = undefined;
    expect((await generate({ providerId: 'fake' })).json().job.status).toBe('complete');
    expect(provider.calls[0]!.prompt).not.toContain(COMPOSITION_INSTRUCTION);
    expect(project.nodes.shot_1.keyframes!.takes[0].kind).toBe('keyframe');
    const end = await generate({ providerId: 'fake', which: 'end' });
    expect(end.statusCode).toBe(422);
    expect(end.json().error).toMatch(/end keyframe/);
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
    const approve = (payload: object) => app.inject({ method: 'POST', url: `${shotUrl}/keyframe-approval`, payload: { approved: true, ...payload } });

    it('approves a generated frame, then withdraws the approval', async () => {
      await generate({ providerId: 'fake' });
      const frame = project.nodes.shot_1.keyframes!.takes[0];
      const response = await approve({ startFrameId: frame.id });
      expect(response.json().approval).toMatchObject({ startFrameId: frame.id });
      expect(project.nodes.shot_1.keyframes!.approval?.startFrameId).toBe(frame.id);
      expect((await approve({ approved: false })).json().approval).toBeNull();
      expect(project.nodes.shot_1.keyframes!.approval).toBeUndefined();
    });

    it('refuses frames the panel does not have', async () => {
      expect((await approve({})).statusCode).toBe(422);
      expect((await approve({ startFrameId: 'nope' })).statusCode).toBe(422);
    });
  });

  it.each(['plan', 'rehearsal'])('retains a stale result when the %s changes in flight', async change => {
    const original = provider.generate;
    provider.generate = async (...args) => {
      if (change === 'plan') project.nodes.board_1.shotList![0].action += ' Changed';
      else project.nodes.shot_1.sourceRehearsal!.id = 'other';
      return original(...args);
    };
    const result = await generate({ providerId: 'fake' });
    expect(result.json()).toMatchObject({ stale: true, job: { counts: { stale: 1, completed: 0 } } });
    expect(project.nodes.shot_1.keyframes!.selection).toEqual({});
    expect(project.nodes.shot_1.keyframes!.takes).toHaveLength(1);
  });

  it('imports both ends unrehearsed, checks roles, end intent and the Shot style gate', async () => {
    delete project.nodes.shot_1.sourceRehearsal;
    const post = (route: string, payload: object) => app.inject({ method: 'POST', url: shotUrl + route, payload });
    const startFrameId = (await post('/keyframes/import', { which: 'start', base64: PNG_1X1 })).json().frame.id;
    const endFrameId = (await post('/keyframes/import', { which: 'end', base64: PNG_1X1 })).json().frame.id;
    expect((await post('/keyframes/select', { which: 'start', frameId: endFrameId })).statusCode).toBe(422);
    expect((await post('/keyframes/select', { which: 'end', frameId: endFrameId })).statusCode).toBe(200);
    const approve = (input: object) => post('/keyframe-approval', { approved: true, startFrameId, ...input });
    expect((await approve({ startFrameId: endFrameId })).statusCode).toBe(422);
    expect((await approve({ endFrameId: startFrameId })).statusCode).toBe(422);
    expect((await post('/keyframes/end-intent', { endFrame: 'wanted' })).statusCode).toBe(200);
    expect((await approve({})).statusCode).toBe(422);
    project.nodes.treatment_1 = {
      id: 'treatment_1', stage: 'treatment', type: 'treatment', parentId: null, title: 'Treatment', prompt: '',
      modelEngine: 'external', versionLabel: 'v1', artifacts: {}, treatment: {},
      metadata: { status: 'ready', createdAt: '2026-01-01T00:00:00Z' },
    };
    project.nodes.story_1 = {
      id: 'story_1', stage: 'story', parentId: null, title: 'Story', prompt: '',
      modelEngine: 'external', versionLabel: 'v1', artifacts: {},
      metadata: { status: 'ready', createdAt: '2026-01-01T00:00:00Z' },
    };
    project.edges = {
      ...project.edges,
      edge_tr_1: { id: 'edge_tr_1', sourceNodeId: 'treatment_1', sourcePortId: 'out_treatment', targetNodeId: 'story_1', targetPortId: 'in_treatment', type: 'treatment' },
    };
    project.nodes.board_1.parentId = 'story_1';
    project.nodes.board_1.lookShift = { lookWords: 'Saturated azulejo blues and tram yellow' };
    project.styleTokens!.negativeConstraints = ['Lisbon: azulejo blues, tram yellow'];
    const conflict = await approve({ endFrameId });
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json().needsDecision).toEqual(conflict.json().conflicts);
    expect(conflict.json()).toMatchObject({ code: 'style_conflict', source: { direction: 'shot', nodeId: 'shot_1' }, fingerprint: expect.any(String) });
    expect((await approve({ endFrameId, acknowledgeStyleConflict: true })).statusCode).toBe(200);
    expect((await app.inject({ url: shotUrl + '/keyframes/status' })).json()).toMatchObject({
      approval: { status: 'approved' }, composition: {}, takes: { [startFrameId]: 'imported', [endFrameId]: 'imported' },
    });
    const projectUrl = shotUrl.slice(0, shotUrl.indexOf('/nodes/'));
    expect((await app.inject({ url: projectUrl + '/shot-approvals' })).json()).toMatchObject({
      approvals: { shot_1: 'approved' },
    });
    // Taking the end out takes it out of the approval too, or the next take would still end on it.
    expect((await post('/keyframes/end-intent', { endFrame: 'none' })).statusCode).toBe(200);
    expect(project.nodes.shot_1.keyframes!.approval).toMatchObject({ startFrameId });
    expect(project.nodes.shot_1.keyframes!.approval).not.toHaveProperty('endFrameId');
  });

  it('deduplicates and cancels a Shot job before it can select a result', async () => {
    let finish!: () => void;
    const waiting = new Promise<void>(resolve => { finish = resolve; });
    const original = provider.generate;
    provider.generate = async (...args) => { await waiting; return original(...args); };
    const enqueue = () => app.inject({ method: 'POST', url: shotUrl + '/keyframes',
      payload: { which: 'start', providerId: 'fake', requestId: 'dedupe' } });
    const job = (await enqueue()).json().job;
    expect(job).toMatchObject({ kind: 'keyframe', nodeId: 'shot_1' });
    expect((await enqueue()).json().job.id).toBe(job.id);
    expect(cancelStoryboardJob(project.id, job.id)?.status).toBe('cancelled');
    finish();
    await new Promise(resolve => setImmediate(resolve));
    expect(project.nodes.shot_1.keyframes).toBeUndefined();
  });

  it('accepts multipart artwork without a rehearsal', async () => {
    delete project.nodes.shot_1.sourceRehearsal;
    const form = new FormData();
    form.set('which', 'end');
    form.set('file', new Blob([new Uint8Array(Buffer.from(PNG_1X1, 'base64'))], { type: 'image/png' }), 'end.png');
    const request = new Request('http://localhost', { method: 'POST', body: form });
    const response = await app.inject({ method: 'POST', url: shotUrl + '/keyframes/import',
      headers: { 'content-type': request.headers.get('content-type')! }, payload: Buffer.from(await request.arrayBuffer()) });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json().frame).toMatchObject({ kind: 'keyframe', which: 'end', source: 'imported' });
  });

  it('creates a rehearsed Shot from the selected current Previs and composes both ends', async () => {
    delete project.nodes.shot_1;
    const result = await generate({ providerId: 'fake', scope: 'default', which: 'both' }, true);
    expect(result.json().job.counts).toEqual({ completed: 2, skipped: 0, stale: 0, failed: 0 });
    const id = activeShot(project, 'board_1', project.nodes.board_1.shotList![0].id)!.id;
    expect(project.nodes[id]).toMatchObject({ parentId: 'previs_1', sourceRehearsal: { id: 'rehearsal_1' } });
    expect(project.nodes[id].keyframes!.takes.map(t => t.compositionSource?.which)).toEqual(['start', 'end']);
  });

  it('leaves a frame to the batch that is already making it', async () => {
    const plan = project.nodes.board_1.shotList![0].id;
    let release = () => {};
    const held = new Promise<void>(resolve => { release = resolve; });
    const draw = provider.generate;
    provider.generate = async (...args) => { await held; return draw(...args); };
    const batchUrl = '/api/projects/project_1/nodes/board_1/keyframes/batch';
    const ask = (scope: object) => app.inject({ method: 'POST', url: batchUrl, payload: { providerId: 'fake', which: 'start', ...scope } });
    const first = (await ask({ scope: 'all' })).json().job;
    const second = (await ask({ scope: 'selected', planIds: [plan] })).json().job;
    expect(first.items.map((item: { planId: string }) => item.planId)).toContain(plan);
    expect(second.items).toEqual([]);
    release();
    await vi.waitFor(() => expect(provider.calls).toHaveLength(first.items.length));
  });

  it('previews, creates and reuses Shots in one batch, skipping fresh approvals and imports', async () => {
    const panels = project.nodes.board_1.shotList!;
    await generate({ providerId: 'fake' });
    const startFrameId = project.nodes.shot_1.keyframes!.selection.startFrameId;
    await app.inject({ method: 'POST', url: shotUrl + '/keyframe-approval', payload: { approved: true, startFrameId } });
    await app.inject({ method: 'POST', url: shotUrl + '/keyframes/import', payload: { which: 'end', base64: PNG_1X1 } });
    project.nodes.board_1.shotList!.push({ id: 'p2', action: 'Turn', notes: '' });
    const preview = await app.inject({ url: '/api/projects/project_1/nodes/board_1/keyframes/batch-preview?scope=all&which=both' });
    expect(preview.json().panels).toEqual([
      { planId: panels[0].id, shotId: 'shot_1', willCreateShot: false, ends: [] },
      { planId: 'p2', willCreateShot: true, ends: ['start', 'end'] },
    ]);
    const result = await generate({ providerId: 'fake', scope: 'all', which: 'both', onlyMissing: false }, true);
    expect(result.json().job.counts).toEqual({ completed: 1, skipped: 2, failed: 1, stale: 0 });
    expect(result.json().job.items).toEqual([{ nodeId: 'board_1', planId: 'p2', status: 'failed', error: expect.stringMatching(/end keyframe/) }]);
    const id = activeShot(project, 'board_1', project.nodes.board_1.shotList![1].id)!.id;
    expect(project.nodes[id]).toMatchObject({ stage: 'shot', parentId: 'previs_1', keyframes: { errors: { end: expect.stringMatching(/end keyframe/) } } });
    const again = await generate({ providerId: 'fake', scope: 'all' }, true);
    expect(again.json().job.counts).toEqual({ completed: 0, skipped: 2, failed: 0, stale: 0 });
    expect(activeShot(project, 'board_1', 'p2')?.id).toBe(id);
    expect(Object.values(project.nodes).filter(n => n.stage === 'shot')).toHaveLength(2);
  });

  describe('diagram.svg', () => {
    it('serves the diagram drawn from the panel spec', async () => {
      const response = await app.inject({ url: `${base}/diagram.svg` });
      expect(response.statusCode).toBe(200);
      expect(response.headers['content-type']).toMatch(/^image\/svg\+xml/);
      expect(response.body).toContain('data-shot-size="CU"');
      expect(response.body).toContain('data-move="push_in"');
      expect(response.body).toContain('data-direction="R->L"');
      expect(response.body).toMatch(/data-role="duration"[^>]*>2s</);
      expect((await app.inject({ url: `${base}/diagram.svg?aspectRatio=9:16` })).statusCode).toBe(200);
      expect(response.body).toBe((await app.inject({ url: `${base}/diagram.svg` })).body);
    });

    it('404s for an unknown panel', async () => {
      expect((await app.inject({ url: '/api/projects/project_1/nodes/board_1/plans/nope/diagram.svg' })).statusCode).toBe(404);
    });
  });
});
