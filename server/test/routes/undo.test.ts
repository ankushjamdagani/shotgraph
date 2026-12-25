import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ScreenplayScene } from '../../src/domain/screenplay.js';
import { listProjectHistory } from '../../src/services/projectHistory.js';
import { restoreProjectHistory } from '../../src/services/projectHistoryActions.js';
import { ProjectService, type FilmProject } from '../../src/services/projectService.js';
import { TYPING_GAP_MS } from '../../src/services/projectUndo.js';

let app: typeof import('../../src/index.js').default;
let root: string;
let headers: Record<string, string>;
let counter = 0;
const SCRIPT_ID = 'node_scene_01_v1';

beforeAll(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'project-undo-'));
  vi.stubEnv('VERCEL', '1');
  app = (await import('../../src/index.js')).default;
  headers = { host: 'localhost:3030' };
  headers['x-studio-token'] = (await app.inject({ url: '/api/session', headers })).json().token;
}, 30_000);
afterAll(async () => {
  await app?.close();
  if (root) await fs.rm(root, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

/** The sample film, and tabs that have it open. */
async function film() {
  counter += 1;
  const body = (await app.inject({
    method: 'POST', url: '/api/projects/create', headers,
    payload: { name: `Undo ${counter}`, path: path.join(root, `undo-${counter}`), basePresetId: 'naturalist_doc', emptyDAG: false },
  })).json();
  const { id, projectRoot } = (body.project ?? body) as FilmProject;
  const load = () => ProjectService.loadProject(projectRoot);
  const change = (updater: (project: FilmProject) => void) => ProjectService.mutateProject(projectRoot, updater);
  const tab = (name: string) => {
    const mine = { ...headers, 'x-studio-session': `session-${name}-${counter}` };
    const send = (method: 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object, extra = {}) =>
      app.inject({ method, url: `/api/projects/${id}${url}`, headers: { ...mine, ...extra }, payload });
    const history = async () => (await app.inject({ url: `/api/projects/${id}/undo`, headers: mine })).json().history as Record<'undo' | 'redo', { id: string; label: string } | undefined>;
    const step = async (direction: 'undo' | 'redo') => send('POST', '/undo', { direction, stepId: (await history())[direction]?.id ?? 'none' });
    const script = async (edit: (scenes: ScreenplayScene[]) => ScreenplayScene[] | void, more = {}, extra = {}) => {
      const { metadata: _metadata, ...artifacts } = structuredClone((await load()).nodes[SCRIPT_ID].artifacts);
      const scenes = edit(artifacts.scenes!) ?? artifacts.scenes;
      const res = await send('PATCH', `/nodes/${SCRIPT_ID}`, { artifacts: { ...artifacts, scenes }, ...more }, extra);
      expect(res.statusCode, res.body).toBe(200);
    };
    return { send, history, step, script };
  };
  // The first save fills in what the sample leaves out.
  await tab('setup').script(() => undefined);
  return { projectRoot, load, change, me: tab('a'), other: tab('b') };
}

/** Everything a step may change. */
const content = (project: FilmProject) => JSON.parse(JSON.stringify({ ...project, revision: 0, activePathNodeIds: 0 },
  (key, value) => (key === 'traceHistory' || key === 'updatedAt' ? undefined : value)));
const actionOf = (scenes: ScreenplayScene[], scene: number) => scenes[scene].elements.find((beat) => beat.kind === 'action') as { description: string };
const read = (project: FilmProject, scene = 0) => actionOf(project.nodes[SCRIPT_ID].artifacts.scenes!, scene).description;
const write = (text: string, scene = 0) => (scenes: ScreenplayScene[]) => { actionOf(scenes, scene).description = text; };
const addScene = (scenes: ScreenplayScene[]) => [...scenes, { ...structuredClone(scenes[0]), id: 'sc_new', elements: [{ id: 'act_new', kind: 'action' as const, description: 'Someone waits.' }] }];
const sceneNode = (project: FilmProject, scriptSceneId: string) => Object.values(project.nodes).find((node) => node.stage === 'scene' && node.artifacts.scriptSceneId === scriptSceneId)!;
const greets = (speakerId: string) => (scenes: ScreenplayScene[]) => {
  scenes[0].elements.push({ id: 'line_z', kind: 'dialogue', speakerId, speaker: 'ZELDA', line: 'Hello.', channel: 'on_screen' });
};

describe('project undo', () => {
  it('takes the saves of one text back in one step, and does them again', async () => {
    const { load, me } = await film();
    const before = await load();
    for (const text of ['She', 'She waits', 'She waits here.']) await me.script(write(text));
    const after = await load();
    expect((await me.history()).undo?.label).toMatch(/^Edited an action line in /);
    expect((await me.step('undo')).statusCode).toBe(200);
    expect(content(await load())).toEqual(content(before));
    expect((await me.history()).undo).toBeUndefined();
    expect((await me.step('redo')).statusCode).toBe(200);
    expect(content(await load())).toEqual(content(after));
  });

  it('starts a new step after a pause and in another line', async () => {
    const { load, me } = await film();
    await me.script(write('One.'));
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + TYPING_GAP_MS + 1);
    await me.script(write('One. Two.'));
    clock.mockRestore();
    await me.script(write('Elsewhere.', 1));
    await me.step('undo');
    expect(read(await load(), 1)).not.toBe('Elsewhere.');
    await me.step('undo');
    expect(read(await load())).toBe('One.');
  });

  it('brings a deleted scene back with its previs, shots and clips', async () => {
    const { load, me } = await film();
    const before = await load();
    const gone = before.nodes[SCRIPT_ID].artifacts.scenes![0].id;
    await me.script((scenes) => scenes.filter((scene) => scene.id !== gone), { removedScenes: { [gone]: 'delete' } });
    expect(sceneNode(await load(), gone)).toBeUndefined();
    expect((await me.step('undo')).statusCode).toBe(200);
    expect(content(await load())).toEqual(content(before));
    expect(Object.keys((await load()).nodes)).toEqual(Object.keys(before.nodes));
  });

  it('keeps what a job and another tab saved meanwhile', async () => {
    const { load, change, me, other } = await film();
    const original = read(await load());
    await me.script(write('Mine.'));
    await other.script(write('Theirs.', 1));
    await change((project) => { project.name = 'Renamed by a job'; });
    expect((await me.step('undo')).statusCode).toBe(200);
    const project = await load();
    expect([read(project), read(project, 1), project.name]).toEqual([original, 'Theirs.', 'Renamed by a job']);
  });

  it('refuses to overwrite a later change, says what is in the way and writes nothing', async () => {
    const { projectRoot, me, other } = await film();
    await me.script(write('Mine.'));
    await other.script(write('Theirs.'));
    const file = path.join(projectRoot, '.studio/project.json');
    const saved = await fs.readFile(file, 'utf8');
    const res = await me.step('undo');
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toMatch(/^Can’t undo “Edited an action line in .*was changed since\. Nothing was changed\.$/);
    expect(await fs.readFile(file, 'utf8')).toBe(saved);
    expect((await me.history()).undo).toBeDefined();
  });

  it('refuses to remove a scene with work in it since, or a clip trimmed since', async () => {
    const { load, change, me } = await film();
    await me.send('POST', '/film-timeline', { revision: (await load()).revision });
    await me.script(addScene);
    const { id, sceneId } = sceneNode(await load(), 'sc_new');
    await change((project) => { project.nodes[id].artifacts.sceneNotes = 'Rain.'; });
    expect((await me.step('undo')).statusCode).toBe(409);
    await change((project) => {
      delete project.nodes[id].artifacts.sceneNotes;
      const cut = project.timelines[project.activeWorkingCutId!];
      const clip = cut.sequence.find((entry) => entry.sceneId === sceneId)!;
      clip.frames += 5;
      cut.filmEdited = [...cut.filmEdited ?? [], clip.id];
    });
    const res = await me.step('undo');
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toContain('the edit was changed since');
    expect(sceneNode(await load(), 'sc_new')).toBeDefined();
  });

  it('warns about a previs made since from words that go away', async () => {
    const { load, change, me } = await film();
    await me.script(write('New words.'));
    const project = await load();
    const scene = sceneNode(project, project.nodes[SCRIPT_ID].artifacts.scenes![0].id);
    expect(scene.isStale).toBe(true);
    await change((fresh) => { delete fresh.nodes[scene.id].isStale; delete fresh.nodes[scene.id].staleReason; });
    expect((await me.step('undo')).statusCode).toBe(200);
    expect((await load()).nodes[scene.id].isStale).toBe(true);
  });

  it('unlinks a name and keeps the ones another tab linked', async () => {
    const { load, me, other } = await film();
    const asset = Object.values((await load()).assets!)[0];
    const names = async () => (await load()).assets![asset.id].aliases ?? [];
    const link = async (who: typeof me, name: string) =>
      who.send('PATCH', `/assets/${asset.id}`, { revision: (await load()).revision, aliases: [...await names(), name] });
    await link(other, 'the first');
    await link(me, 'the kitten');
    await link(other, 'the cat');
    expect((await me.history()).undo).toMatchObject({ label: 'Linked “the kitten”', detail: asset.name });
    expect((await me.step('undo')).statusCode).toBe(200);
    expect(await names()).toEqual(['the first', 'the cat']);
  });

  it('undoes a new person together with the line that named them, unless they speak elsewhere by now', async () => {
    const { load, me, other } = await film();
    const before = await load();
    const together = { 'x-studio-step': 'save-1' };
    const zelda = async () => (await me.send('POST', '/assets', { name: 'Zelda', category: 'character' }, together)).json().asset;
    await me.script(greets((await zelda()).id), {}, together);
    expect((await me.step('undo')).statusCode).toBe(200);
    expect(content(await load())).toEqual(content(before));
    const { id } = await zelda();
    await other.script(greets(id));
    expect((await me.step('undo')).json().error).toContain('Zelda is used elsewhere now');
    expect((await load()).assets![id]).toBeDefined();
  });

  it('brings a deleted person back with the picture', async () => {
    const { projectRoot, load, change, me } = await film();
    const { id } = (await me.send('POST', '/assets', { name: 'Zelda', category: 'character' })).json().asset;
    const mediaUrl = 'assets/library/zelda.png';
    await fs.mkdir(path.join(projectRoot, 'assets/library'), { recursive: true });
    await fs.writeFile(path.join(projectRoot, mediaUrl), 'png');
    await change((project) => { project.assets![id].variants[0].media = { mediaUrl, source: 'imported', contentHash: 'x', createdAt: new Date().toISOString() }; });
    const saved = (await load()).assets![id];
    expect((await me.send('DELETE', `/assets/${id}`)).statusCode).toBe(200);
    expect((await me.step('undo')).statusCode).toBe(200);
    expect((await load()).assets![id]).toEqual(saved);
    expect(await fs.readFile(path.join(projectRoot, mediaUrl), 'utf8')).toBe('png');
  });

  it('takes answers about names back one by one', async () => {
    const { load, me } = await film();
    const add = async (name: string) => (await me.send('POST', '/assets', { name, category: 'character' })).json().asset.id as string;
    const [first, second] = [await add('ALEX'), await add('Alex')];
    await me.script((scenes) => { actionOf(scenes, 0).description = 'Alex waits by the kettle.'; });
    const before = await load();
    const sceneId = before.nodes[SCRIPT_ID].artifacts.scenes![0].id;
    const choose = async (choice: object) => {
      const res = await me.send('POST', '/asset-names', { revision: (await load()).revision ?? 0, choice });
      expect(res.statusCode, res.body).toBe(200);
    };
    const means = (assetId: string) => choose({ kind: 'means', scriptId: SCRIPT_ID, sceneId, words: 'Alex', assetId });
    await means(first);
    const once = await load();
    await means(second);
    await choose({ kind: 'ignore', words: 'kettle' });
    expect((await load()).ignoredNames).toEqual(['kettle']);

    for (const expected of [undefined, once, before]) {
      const res = await me.step('undo');
      expect(res.statusCode, res.body).toBe(200);
      const now = await load();
      expect(now.ignoredNames).toBeUndefined();
      if (expected) expect(content(now)).toEqual(content(expected));
    }
    expect((await me.step('redo')).statusCode).toBe(200);
    expect(content(await load())).toEqual(content(once));
  });

  it('brings a deleted line back with its voice', async () => {
    const { load, change, me } = await film();
    const zelda = (await me.send('POST', '/assets', { name: 'Zelda', category: 'character' })).json().asset.id as string;
    await me.script(greets(zelda));
    const line = (project: FilmProject) => project.nodes[SCRIPT_ID].artifacts.scenes![0].elements.find((beat) => beat.id === 'line_z');
    await me.script((scenes) => { (scenes[0].elements.find((beat) => beat.id === 'line_z') as { line: string }).line = 'Hello there.'; });
    const voice = { takes: [], deliveryNote: 'Softly' };
    await change((project) => { Object.assign(line(project)!, { voice }); });
    await me.script((scenes) => { scenes[0].elements = scenes[0].elements.filter((beat) => beat.id !== 'line_z'); });
    expect(line(await load())).toBeUndefined();
    const res = await me.step('undo');
    expect(res.statusCode, res.body).toBe(200);
    expect(line(await load())).toMatchObject({ line: 'Hello there.', voice });
  });

  it('gives a line its takes back when it was turned into an action', async () => {
    const { load, change, me } = await film();
    const zelda = (await me.send('POST', '/assets', { name: 'Zelda', category: 'character' })).json().asset.id as string;
    await me.script(greets(zelda));
    const line = (project: FilmProject) => project.nodes[SCRIPT_ID].artifacts.scenes![0].elements.find((beat) => beat.id === 'line_z');
    const voice = { takes: [], deliveryNote: 'Softly' };
    await change((project) => { Object.assign(line(project)!, { voice }); });
    await me.script((scenes) => {
      scenes[0].elements = scenes[0].elements.map((beat) => (beat.id === 'line_z' ? { id: 'line_z', kind: 'action', description: 'Hello.' } : beat));
    });
    expect((await me.step('undo')).statusCode).toBe(200);
    expect(line(await load())).toMatchObject({ kind: 'dialogue', line: 'Hello.', voice });
  });

  it('refuses to take a look or a name that somebody uses by now', async () => {
    const { load, me, other } = await film();
    const add = async (name: string) => (await other.send('POST', '/assets', { name, category: 'character' })).json().asset;
    const [ann, ben] = [await add('Ann'), await add('Ben')];
    const patch = async (who: typeof me, id: string, body: object) => {
      const res = await who.send('PATCH', `/assets/${id}`, { revision: (await load()).revision, ...body });
      expect(res.statusCode, res.body).toBe(200);
    };
    await patch(other, ann.id, { aliases: ['Doc'] });
    await patch(me, ann.id, { aliases: [] });
    await patch(other, ben.id, { aliases: ['Doc'] });
    const blocked = await me.step('undo');
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json().error).toContain('“Doc” means Ben now');
    expect((await load()).assets![ann.id].aliases ?? []).toEqual([]);

    const look = (await me.send('POST', `/assets/${ann.id}/variants`, { label: 'Winter' })).json().variant;
    await patch(other, ann.id, { defaultVariantId: look.id });
    const kept = await me.step('undo');
    expect(kept.statusCode).toBe(409);
    expect(kept.json().error).toContain('Winter');
    expect((await load()).assets![ann.id].variants.map((variant) => variant.id)).toContain(look.id);
  });

  it('keeps typing in one step with the new person its line brought', async () => {
    const { load, me } = await film();
    const before = await load();
    const together = { 'x-studio-step': 'save-1' };
    const zelda = (await me.send('POST', '/assets', { name: 'Zelda', category: 'character' }, together)).json().asset;
    await me.script(greets(zelda.id), {}, together);
    await me.script((scenes) => { (scenes[0].elements.find((beat) => beat.id === 'line_z') as { line: string }).line = 'Hello there.'; });
    expect((await me.step('undo')).statusCode).toBe(200);
    expect(content(await load())).toEqual(content(before));
  });

  it('does not run an undo that waited behind a jump in History', async () => {
    const { projectRoot, load, me } = await film();
    await me.script(write('One.'));
    await me.script(write('Two.', 1));
    const { undo } = await me.history();
    const now = await load();
    const entry = (await listProjectHistory(now))[0];
    const jump = restoreProjectHistory(projectRoot, entry.id, now.revision ?? 0);
    const late = me.send('POST', '/undo', { direction: 'undo', stepId: undo!.id });
    await jump;
    const answer = await late;
    const after = await load();
    // Whichever came first, nothing ran on top of the restored project.
    if (answer.statusCode === 200) expect(after.revision).toBeGreaterThan(answer.json().project.revision);
    else expect(answer.statusCode).toBe(409);
    expect((await me.history()).undo).toBeUndefined();
  });

  it('belongs to one tab, runs once per press, and ends with a jump in History', async () => {
    const { projectRoot, load, me, other } = await film();
    await me.script(write('Mine.'));
    expect(await other.history()).toEqual({});
    const { undo } = await me.history();
    const press = () => me.send('POST', '/undo', { direction: 'undo', stepId: undo!.id });
    expect((await Promise.all([press(), press()])).map((res) => res.statusCode).sort()).toEqual([200, 409]);
    await me.script(write('Again.'));
    expect((await me.history()).redo).toBeUndefined();
    const project = await load();
    const entry = (await listProjectHistory(project)).find((item) => item.revision === project.revision! - 1)!;
    await restoreProjectHistory(projectRoot, entry.id, project.revision!);
    expect(await me.history()).toEqual({});
  });
});
