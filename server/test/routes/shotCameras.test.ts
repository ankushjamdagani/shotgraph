import { describe, expect, it } from 'vitest';
import { activeShot } from '../../src/domain/activeChoices.js';
import { approvedKeyframes, currentInputs, generatedAgainst, planSignature } from '../../src/domain/shotBundleReadiness.js';
import { planChanges, shotLocation } from '../../src/domain/shotCameras.js';
import { rehearsalChange, sceneChangeReach } from '../../src/domain/shotRehearsal.js';
import type { FilmProject } from '../../src/services/projectService.js';
import { validateProject } from '../../src/services/projectValidation.js';
import { buildStoryboardFramePrompt, resolveShotComposition } from '../../src/services/storyboardFramePrompt.js';
import { content, film, useApp } from '../helpers/undoFilm.js';

useApp();

const SCENE = 'node_scene_1', PREVIS = 'node_previs_1';

async function setUp(options: { withoutShot?: boolean } = {}) {
  const made = await film();
  const planId = (await made.load()).nodes[SCENE].shotList![0].id;
  if (options.withoutShot) await made.change((project) => {
    const gone = Object.values(project.nodes).filter((node) => node.stage === 'shot' && node.parentId === PREVIS).map((node) => node.id);
    for (const [id, node] of Object.entries(project.nodes)) if (gone.includes(id) || gone.includes(node.parentId ?? '')) delete project.nodes[id];
    for (const [id, edge] of Object.entries(project.edges ?? {})) if (!project.nodes[edge.sourceNodeId] || !project.nodes[edge.targetNodeId]) delete project.edges![id];
    delete project.nodes[PREVIS].previsShots;
  });
  const send = async (method: 'POST' | 'PATCH' | 'PUT' | 'DELETE', path: string, body: object = {}, status = 200, previs = PREVIS) => {
    const response = await made.me.send(method, `/nodes/${previs}/shots/${planId}${path}`, body);
    expect(response.statusCode, response.body).toBe(status);
    return response.json();
  };
  const revision = async () => (await made.load()).revision ?? 0;
  const shotOf = (project: FilmProject, previs = PREVIS) => project.nodes[previs].previsShots![planId];
  const cameras = async () => shotOf(await made.load());
  const edit = async (cameraId: string, camera: object, more: object = {}) => {
    const stored = (await cameras()).cameras.find(({ id }) => id === cameraId);
    return send('PATCH', `/cameras/${cameraId}`, { revision: await revision(), camera: { cameraMovement: 'static', ...stored?.camera, ...camera }, ...more });
  };
  const approve = async (cameraId: string, previs = PREVIS) => (await send('POST', `/cameras/${cameraId}/approve`, {}, 200, previs)) as { shotId: string; project: FilmProject; cameraId: string };
  const undo = async (direction: 'undo' | 'redo' = 'undo') => {
    const response = await made.me.step(direction);
    expect(response.statusCode, response.body).toBe(200);
  };
  return { ...made, planId, send, revision, shotOf, cameras, edit, approve, undo };
}
type SetUp = Awaited<ReturnType<typeof setUp>>;

/** The camera's stills and clips, as the browser sends them after an approval. */
const pictures = ({ change, shotOf }: SetUp, shotId: string, url: string) => change((project) => {
  const shot = shotOf(project);
  const frames = { startUrl: url, endUrl: url, capturedAt: '2026-12-30T00:00:00.000Z' } as never;
  const rehearsal = shot.cameras.find(({ id }) => id === shot.approved)!.approvedRehearsal!;
  rehearsal.frames = frames;
  project.nodes[shotId].sourceRehearsal!.frames = frames;
});

describe('cameras of a shot', () => {
  it('approves one, tries another, and gets the first approval back with its frame', async () => {
    const set = await setUp({ withoutShot: true });
    const { send, load, shotOf, edit, approve, change } = set;
    const first = await approve('in-use');
    const one = first.cameraId;
    const rehearsal = shotOf(first.project).cameras[0].approvedRehearsal!;
    expect(rehearsal).toMatchObject({ cameraId: one, cameraNumber: 1 });
    await pictures(set, first.shotId, 'assets/previs/one.png');
    await change((project) => {
      const shot = project.nodes[first.shotId];
      shot.keyframes = {
        takes: [{ id: 'frame-1', kind: 'keyframe', which: 'start', mediaUrl: 'assets/frame.png', contentHash: 'one', source: 'imported', createdAt: '2026-12-30T00:00:00.000Z' }],
        selection: { startFrameId: 'frame-1' },
        approval: { startFrameId: 'frame-1', approvedAt: '2026-12-30T00:00:00.000Z', rehearsalId: rehearsal.id,
          planSignature: planSignature(project, project.nodes[SCENE], project.nodes[SCENE].shotList![0]) },
      } as never;
    });
    const frameFits = (project: FilmProject) => currentInputs(project, project.nodes[first.shotId], project.nodes[SCENE], project.nodes[SCENE].shotList![0]);
    expect(approvedKeyframes((await load()).nodes[first.shotId])).toBeDefined();
    expect(frameFits(await load())).toBe(true);

    const { cameraId: two } = await send('POST', '/cameras', { copyOf: one });
    let project = await load();
    expect(shotOf(project)).toMatchObject({ inUse: two, approved: one, lastNumber: 2 });
    expect(shotOf(project).cameras[1].approvedRehearsal).toBeUndefined();
    await edit(two, { lensFocalLength: '85mm' });
    expect(frameFits(await load())).toBe(true);
    await approve(two);
    project = await load();
    expect(project.nodes[first.shotId]).toMatchObject({ sourceRehearsal: { cameraId: two, cameraNumber: 2 }, shotContextOverrides: { lensFocalLength: '85mm' } });
    expect(generatedAgainst(project.nodes[first.shotId])).toMatchObject({ cameraId: two, cameraNumber: 2 });
    expect(frameFits(project)).toBe(false);

    await approve(one);
    project = await load();
    expect(shotOf(project).cameras[0].approvedRehearsal!.id).toBe(rehearsal.id);
    expect(project.nodes[first.shotId].sourceRehearsal!.id).toBe(rehearsal.id);
    expect(frameFits(project)).toBe(true);
    expect(resolveShotComposition(project, project.nodes[first.shotId], 'start')).toMatchObject({ rehearsalId: rehearsal.id, cameraId: one, cameraNumber: 1 });
    validateProject(project);
  });

  it('leaves the approval and the plan alone while another camera is edited', async () => {
    const { send, load, shotOf, edit, approve, planId } = await setUp({ withoutShot: true });
    const { cameraId: one, project: before } = await approve('in-use');
    const { cameraId: two } = await send('POST', '/cameras', { copyOf: one });
    await edit(two, { shotType: 'close_up' });
    await approve(two);
    const { cameraId: three } = await send('POST', '/cameras', { copyOf: two });
    await edit(three, { lensFocalLength: '24mm' }, { plannedDurationSec: 9 });
    const project = await load();
    expect(shotOf(project)).toMatchObject({ approved: two, inUse: three });
    expect(rehearsalChange(project, project.nodes[PREVIS], planId)).toBe('current');
    expect(project.nodes[SCENE].shotList).toEqual(before.nodes[SCENE].shotList);
  });

  it('keeps the cameras of another Previs current', async () => {
    const { send, load, approve, planId, me } = await setUp({ withoutShot: true });
    await approve('in-use');
    const branched = await me.send('POST', '/tree/branch', { projectId: (await load()).id, parentNodeId: PREVIS, versionLabel: 'B', prompt: '' });
    expect(branched.statusCode, branched.body).toBe(200);
    const { node: variant } = branched.json();
    const { cameraId } = await send('PATCH', '/cameras/in-use', { revision: (await load()).revision ?? 0, camera: { cameraMovement: 'static', lensFocalLength: '85mm' }, plannedDurationSec: 7 }, 200, variant.id);
    await approve(cameraId, variant.id);
    const project = await load();
    expect(rehearsalChange(project, project.nodes[PREVIS], planId)).toBe('current');
  });

  it('makes every action one step that can be taken back and done again', async () => {
    const { send, load, edit, approve, undo } = await setUp({ withoutShot: true });
    const { cameraId: one } = await approve('in-use');
    const steps: (() => Promise<unknown>)[] = [];
    let two = '';
    steps.push(async () => { two = (await send('POST', '/cameras', { copyOf: one })).cameraId; });
    steps.push(() => edit(two, { lensFocalLength: '85mm' }));
    steps.push(() => approve(two));
    steps.push(() => send('POST', '/unapprove'));
    steps.push(() => send('POST', `/cameras/${one}/use`));
    steps.push(() => send('DELETE', `/cameras/${two}`));
    for (const step of steps) {
      const before = content(await load());
      await step();
      const after = content(await load());
      await undo();
      expect(content(await load())).toEqual(before);
      await undo('redo');
      expect(content(await load())).toEqual(after);
    }
  });

  it('takes the first approval back, and does it again, after its pictures arrived', async () => {
    const set = await setUp({ withoutShot: true });
    const { load, planId, shotOf, undo, approve } = set;
    const { shotId } = await approve('in-use');
    await pictures(set, shotId, 'assets/previs/one.png');
    await undo();
    let project = await load();
    expect(project.nodes[shotId]).toBeUndefined();
    expect(project.nodes[PREVIS].previsShots?.[planId]?.approved).toBeUndefined();
    validateProject(project);
    await undo('redo');
    project = await load();
    expect(activeShot(project, SCENE, planId)?.id).toBe(shotId);
    expect(shotOf(project).cameras[0].approvedRehearsal?.frames).toMatchObject({ startUrl: 'assets/previs/one.png' });
    validateProject(project);
  });

  it('keeps a Shot that has a take when its approval is taken back', async () => {
    const { load, planId, undo, approve, me } = await setUp({ withoutShot: true });
    const { shotId } = await approve('in-use');
    const made = await me.send('POST', '/nodes', { stage: 'footage', parentId: shotId, title: 'Take' }, { 'x-studio-session': 'someone-else' });
    expect(made.statusCode, made.body).toBe(200);
    await undo();
    const project = await load();
    expect(project.nodes[shotId]).toBeDefined();
    expect(project.nodes[PREVIS].previsShots?.[planId]?.approved).toBeUndefined();
    expect(Object.values(project.edges ?? {}).some((edge) => edge.targetNodeId === shotId)).toBe(true);
    validateProject(project);
  });

  it('does not mind sketches, asks when the plan changes, and Keep settles it with the same approval', async () => {
    const { load, change, approve, send, shotOf, planId } = await setUp({ withoutShot: true });
    const { cameraId } = await approve('in-use');
    const plan = (project: FilmProject) => project.nodes[SCENE].shotList!.find(({ id }) => id === planId)!;
    const state = async () => {
      const project = await load();
      return { change: rehearsalChange(project, project.nodes[PREVIS], planId), plan: planChanges(shotOf(project).cameras[0], plan(project)) };
    };
    const { id } = shotOf(await load()).cameras[0].approvedRehearsal!;
    await change((project) => { plan(project).reference = 'assets/reference.png'; });
    expect(await state()).toEqual({ change: 'current', plan: [] });
    await change((project) => {
      const sketch = { id: 'sketch-1', mediaUrl: 'assets/sketch.png', contentHash: 'one', source: 'imported', createdAt: '2026-12-30T00:00:00.000Z' } as never;
      Object.assign(plan(project), { frame: sketch, frameTakes: [sketch] });
    });
    expect(await state()).toEqual({ change: 'current', plan: [] });
    for (const action of ['She waits.', 'She leaves.']) {
      await change((project) => { plan(project).action = action; });
      expect(await state()).toEqual({ change: 'scene', plan: ['action'] });
      await send('POST', `/cameras/${cameraId}/keep`);
      expect(await state()).toEqual({ change: 'current', plan: [] });
      expect(shotOf(await load()).cameras[0].approvedRehearsal!.id).toBe(id);
    }
  });

  it('keeps a draft too, without approving it', async () => {
    const { load, change, send, shotOf, planId, edit } = await setUp({ withoutShot: true });
    const { cameraId } = await send('PATCH', '/cameras/in-use', { revision: (await load()).revision ?? 0, camera: { cameraMovement: 'orbit' } });
    await edit(cameraId, { lensFocalLength: '85mm' });
    await change((project) => { project.nodes[SCENE].shotList!.find(({ id }) => id === planId)!.action = 'She waits.'; });
    await send('POST', `/cameras/${cameraId}/keep`);
    const shot = shotOf(await load());
    expect(shot.cameras[0].madeFor.action).toBe('She waits.');
    expect(shot.approved).toBeUndefined();
  });

  it('saves where people stand although something else was saved since, as long as nobody moved them', async () => {
    const { send, load, revision, me, planId } = await setUp({ withoutShot: true });
    const { cameraId } = await send('PATCH', '/cameras/in-use', { revision: await revision(), camera: { cameraMovement: 'static' } });
    const old = await revision();
    await send('PATCH', `/cameras/${cameraId}`, { revision: old, plannedDurationSec: 5 });
    const { shotLayout } = await import('../../src/domain/shotSet.js');
    const project = await load();
    const base = shotLayout(project, project.nodes[PREVIS], project.nodes[SCENE].shotList, planId, cameraId) ?? null;
    const response = await me.send('PUT', `/nodes/${PREVIS}/shots/${planId}/cameras/${cameraId}/blocking`,
      { blocking: { objects: base?.objects ?? [] }, base, revision: old }, { 'x-project-revision': String(old) });
    expect(response.statusCode, response.body).toBe(200);
  });

  it('refuses what would lose an approval or use a camera of another place', async () => {
    const { send, change, approve, shotOf, cameras } = await setUp({ withoutShot: true });
    const { cameraId: one } = await approve('in-use');
    expect(await send('DELETE', `/cameras/${one}`, {}, 422)).toMatchObject({ error: 'Take back approval first.' });
    const { cameraId: two } = await send('POST', '/cameras', { copyOf: one });
    await change((project) => { shotOf(project).cameras[1].locationId = 'elsewhere'; shotOf(project).inUse = one; });
    await send('POST', `/cameras/${two}/use`, {}, 422);
    await send('POST', `/cameras/${two}/approve`, {}, 422);
    await send('POST', '/cameras/gone/use', {}, 404);
    await send('DELETE', `/cameras/${two}`);
    await send('POST', '/cameras', { copyOf: one });
    // A number is never given out twice: a take may still say it.
    expect((await cameras()).cameras.map(({ number }) => number)).toEqual([1, 3]);
  });

  it('gives the cameras of the sample film their place and their number', async () => {
    const project = await (await film()).load();
    for (const previs of Object.values(project.nodes)) for (const [planId, shot] of Object.entries(previs.previsShots ?? {})) {
      expect(shot.cameras[0].locationId).toBe('loc_sample');
      expect(shotLocation(project, previs, planId)).toBe('loc_sample');
      expect(shot.cameras[0].approvedRehearsal).toMatchObject({ cameraId: shot.cameras[0].id, cameraNumber: 1 });
    }
  });

  it('draws no frame from a camera whose approval was taken back', async () => {
    const set = await setUp({ withoutShot: true });
    const { shotId } = await set.approve('in-use');
    await pictures(set, shotId, 'assets/previs/one.png');
    await set.change((project) => { delete set.shotOf(project).approved; });
    const frame = await set.me.send('POST', `/nodes/${shotId}/keyframes`, { which: 'start', providerId: 'mock' });
    expect(frame.statusCode, frame.body).toBe(422);
    expect(frame.json().error).toBe('No camera is approved for this shot. Approve one first.');
    const base = { which: 'start', scope: 'selected', planIds: set.planId };
    const preview = async () => (await set.get(`/nodes/${SCENE}/keyframes/batch-preview?${new URLSearchParams({ ...base, providerId: 'mock' })}`)).panels;
    expect(await preview()).toMatchObject([{ shotId, ends: [] }]);
    await set.change((project) => { set.shotOf(project).approved = set.shotOf(project).cameras[0].id; });
    expect(await preview()).toMatchObject([{ shotId, ends: ['start'] }]);
  });

  it('asks before a place goes that cameras were made in, and brings them back with it', async () => {
    const { send, change, load, me, shotOf, cameras, edit, undo } = await setUp({ withoutShot: true });
    const { cameraId: here } = await send('PATCH', '/cameras/in-use', { revision: (await load()).revision ?? 0, camera: { cameraMovement: 'orbit' } });
    await change((project) => {
      project.assets!.loc_old = { ...structuredClone(project.assets!.loc_sample), id: 'loc_old', name: 'Harbour' };
      const shot = shotOf(project);
      shot.cameras.push({ ...structuredClone(shot.cameras[0]), id: 'cam_old', number: 2, locationId: 'loc_old' });
      shot.lastNumber = 2;
    });
    const asked = await me.send('DELETE', '/assets/loc_old');
    expect(asked.statusCode).toBe(409);
    expect(asked.json()).toMatchObject({ canRemoveFromShots: true, needsDecision: [{ kind: 'camera', nodeId: SCENE }] });
    expect((await me.send('DELETE', '/assets/loc_old?removeFromShots=true')).statusCode).toBe(200);
    expect((await cameras()).cameras.map(({ id }) => id)).toEqual([here]);
    await undo();
    expect((await cameras()).cameras.map(({ id }) => id)).toEqual([here, 'cam_old']);
    expect((await load()).assets!.loc_old).toBeDefined();
    await edit(here, { lensFocalLength: '85mm' });
  });

  it('lets an untouched camera follow the plan, and not one that was worked on', async () => {
    const { send, load, me, planId, cameras, edit } = await setUp({ withoutShot: true });
    const plan = (await load()).nodes[SCENE].shotList![0];
    const write = async (patch: object) => expect((await me.send('PATCH', `/nodes/${SCENE}`, { shotList: [{ ...plan, ...patch }] })).statusCode).toBe(200);
    expect((await me.send('POST', '/nodes', { stage: 'previs', parentId: SCENE, planId })).statusCode).toBe(200);
    await write({ lens: '85mm', duration: 6 });
    let [camera] = (await cameras()).cameras;
    expect(camera).toMatchObject({ plannedDurationSec: 6, madeFor: { lens: '85mm', duration: 6 } });
    expect(camera.camera?.lensFocalLength).toContain('85');
    await edit(camera.id, { cameraOffset: [0, 1, 0] });
    await write({ lens: '24mm', duration: 2 });
    [camera] = (await cameras()).cameras;
    expect(camera).toMatchObject({ plannedDurationSec: 6, madeFor: { lens: '85mm' } });
    await send('POST', '/unapprove');
  });

  it('gives one camera its own light, in its picture and its words alike', async () => {
    const set = await setUp();
    const { load, planId, send, change, me } = set;
    await change((project) => {
      const scene = project.nodes[SCENE];
      const [plan] = scene.shotList!;
      delete plan.locationId;
      scene.shotList = [plan, { ...structuredClone(plan), id: 'p2', label: 'Other' }];
    });
    const rig = (source: 'sun' | 'moon' | 'softbox') => ({ key: { source, hardness: 'hard' as const }, keyToFill: 6 });
    const approveOther = async () => expect((await me.send('POST', `/nodes/${PREVIS}/shots/p2/cameras/in-use/approve`, {})).statusCode).toBe(200);
    const sceneLight = async (source: 'sun' | 'softbox') =>
      expect((await me.send('PATCH', `/nodes/${PREVIS}`, { lightRig: rig(source) })).statusCode).toBe(200);
    const state = async (id: string) => { const project = await load(); return rehearsalChange(project, project.nodes[PREVIS], id); };
    await sceneLight('sun');
    await set.approve('in-use');
    await approveOther();

    await send('PUT', '/cameras/in-use/light', { lightRig: rig('moon') });
    expect(await state(planId)).toBe('shot');
    expect(await state('p2')).toBe('current');
    const { shotId } = await set.approve('in-use');
    await pictures(set, shotId, 'assets/previs/one.png');

    const words = async (id: string) => {
      const project = await load();
      const board = project.nodes[SCENE], panel = board.shotList!.find((plan) => plan.id === id)!;
      const shot = activeShot(project, SCENE, id)!;
      shot.sourceRehearsal!.frames ??= { startUrl: 'assets/previs/other.png', capturedAt: '' } as never;
      const { sections } = buildStoryboardFramePrompt({ project, node: board, panel, style: 'cinematic_frame', supportedAspectRatios: ['16:9'], keyframe: true,
        composition: resolveShotComposition(project, shot, 'start') });
      return { said: sections.find(({ key }) => key === 'light_rig')!.text, drawn: shot.sourceRehearsal!.context!.scene.environment!.lightRig!.key.source };
    };
    expect(await words(planId)).toMatchObject({ drawn: 'moon', said: expect.stringMatching(/moon/i) });
    expect(await words('p2')).toMatchObject({ drawn: 'sun', said: expect.not.stringMatching(/moon/i) });

    // The light of every shot here passes by a camera with its own.
    const before = await words(planId);
    const project = await load();
    const previs = project.nodes[PREVIS];
    expect(sceneChangeReach(project, previs, { ...previs, lightRig: rig('softbox') })).toEqual(['p2']);
    await sceneLight('softbox');
    expect(await state(planId)).toBe('current');
    expect(await state('p2')).toBe('scene');
    expect(await words(planId)).toEqual(before);

    await send('PUT', '/cameras/in-use/light', { lightRig: null });
    expect((await set.cameras()).cameras[0].lightRig).toBeUndefined();
    expect(await state(planId)).toBe('shot');

    // Going back to everybody's light and changing that light is one save.
    await send('PUT', '/cameras/in-use/light', { lightRig: rig('moon') });
    await send('PUT', '/cameras/in-use/light', { lightRig: null, place: rig('sun') });
    const after = (await load()).nodes[PREVIS];
    expect(after.lightRig).toEqual(rig('sun'));
    expect(after.previsShots![planId].cameras[0].lightRig).toBeUndefined();
  });
});
