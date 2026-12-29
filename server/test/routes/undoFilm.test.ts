import { cameraOf } from '../helpers/cameras.js';
import { describe, expect, it } from 'vitest';
import type { FilmProject } from '../../src/services/projectService.js';
import { content, film, SCRIPT_ID, useApp } from '../helpers/undoFilm.js';

useApp();

type Film = Awaited<ReturnType<typeof film>>;
const SCENE = 'node_scene_1', PREVIS = 'node_previs_1', SHOT = 'node_shot_01', STORY = 'node_story_01', TAKE = 'node_footage_01';

const ok = async (sent: ReturnType<Film['me']['send']>) => {
  const res = await sent;
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
};
const revision = async ({ load }: Film) => (await load()).revision ?? 0;
const planOf = (project: FilmProject, scene = SCENE) => project.nodes[scene].shotList![0];

/** Runs one edit, takes it back and does it again, and compares the whole project each time. */
async function thereAndBack(made: Film, label: RegExp, edit: () => Promise<unknown>) {
  const before = content(await made.load());
  await edit();
  const after = content(await made.load());
  expect(after).not.toEqual(before);
  expect((await made.me.history()).undo?.label).toMatch(label);
  await ok(made.me.step('undo'));
  expect(content(await made.load())).toEqual(before);
  await ok(made.me.step('redo'));
  expect(content(await made.load())).toEqual(after);
  await ok(made.me.step('undo'));
  expect(content(await made.load())).toEqual(before);
}

/** The film with an open cut and a second rendered take of its first shot. */
async function cutFilm() {
  const made = await film();
  await ok(made.me.send('POST', '/film-timeline'));
  await made.change((project) => {
    const take = project.nodes[TAKE];
    take.artifacts = { ...take.artifacts, mediaUrl: 'raw_footage/one.mp4', metadata: { ...take.artifacts.metadata, durationSec: 5 } };
    take.shotId = SHOT;
    take.metadata = { ...take.metadata, status: 'ready' };
    project.nodes.take_two = { ...structuredClone(take), id: 'take_two', title: 'Take 2', artifacts: { ...structuredClone(take.artifacts), mediaUrl: 'raw_footage/two.mp4' } };
  });
  const cutId = (await made.load()).activeWorkingCutId!;
  const cut = async () => (await made.load()).timelines[cutId];
  const saveCut = async (edit: (doc: FilmProject['timelines'][string]) => void) => {
    const document = structuredClone(await cut());
    edit(document);
    const { filmScriptId: _script, filmSources: _sources, filmEdited: _edited, filmAlternatives: _other, takes: _takes, ...sent } = document as Record<string, any>;
    return ok(made.me.send('PATCH', `/timelines/${cutId}`, { document: sent, revision: await revision(made) }));
  };
  return { ...made, cutId, cut, saveCut };
}

describe('undo of the story, scenes and shot plans', () => {
  it('takes back the story, its name and the idea', async () => {
    const made = await film();
    const artifacts = async (id: string) => (await made.load()).nodes[id].artifacts;
    await thereAndBack(made, /^Edited the story$/, async () => ok(made.me.send('PATCH', `/nodes/${STORY}`, { artifacts: { ...await artifacts(STORY), synopsis: 'She leaves at dawn.' } })));
    await thereAndBack(made, /^Renamed .* to Dawn$/, () => ok(made.me.send('PATCH', `/nodes/${STORY}`, { title: 'Dawn' })));
    await thereAndBack(made, /^Edited the idea$/, () => ok(made.me.send('PATCH', '/nodes/node_idea_01', { artifacts: { pitch: 'A house that hums.' }, prompt: 'A house that hums.' })));
  });

  it('keeps typing in the story in one step', async () => {
    const made = await film();
    const before = content(await made.load());
    for (const synopsis of ['She', 'She leaves', 'She leaves at dawn.']) {
      await ok(made.me.send('PATCH', `/nodes/${STORY}`, { artifacts: { ...(await made.load()).nodes[STORY].artifacts, synopsis } }));
    }
    await ok(made.me.step('undo'));
    expect(content(await made.load())).toEqual(before);
    expect((await made.me.history()).undo).toBeUndefined();
  });

  it('warns about a script written since from the story that goes away', async () => {
    const made = await film();
    await ok(made.me.send('PATCH', `/nodes/${STORY}`, { artifacts: { ...(await made.load()).nodes[STORY].artifacts, synopsis: 'New.' } }));
    const { node } = await ok(made.other.send('POST', '/tree/branch', { projectId: made.id, parentNodeId: SCRIPT_ID, versionLabel: '', prompt: '' }));
    await made.change((project) => { delete project.nodes[node.id].isStale; delete project.nodes[node.id].staleReason; });
    await ok(made.me.step('undo'));
    const { nodes } = await made.load();
    expect(nodes[node.id].staleReason).toBe('Story changed. Review the screenplay before production.');
    expect(nodes[SCRIPT_ID].isStale ?? false).toBe(false);
  });

  it('takes back scene fields, shot plans and a deleted shot with its camera', async () => {
    const made = await film();
    const artifacts = (await made.load()).nodes[SCENE].artifacts;
    await thereAndBack(made, /^Edited the notes of INT/, () => ok(made.me.send('PATCH', `/nodes/${SCENE}`, { artifacts: { ...artifacts, sceneNotes: 'Quiet.' } })));
    await thereAndBack(made, /^Changed the frame shape of INT/, () => ok(made.me.send('PATCH', `/nodes/${SCENE}`, { artifacts: { ...artifacts, metadata: { aspectRatio: '1:1' } } })));
    const plan = planOf(await made.load());
    await thereAndBack(made, /^Added the shot Close in INT/, () => ok(made.me.send('PATCH', `/nodes/${SCENE}`, { shotList: [plan, { id: 'p2', label: 'Close', action: '', shotType: 'CU', notes: '', duration: 2 }] })));
    await ok(made.me.send('PATCH', `/nodes/${SCENE}`, { shotList: [plan, { id: 'p2', label: 'Close', action: '', shotType: 'CU', notes: '', duration: 2 }] }));
    await ok(made.me.send('PATCH', `/nodes/${PREVIS}/shots/p2/cameras/in-use`, { revision: await revision(made), camera: { cameraMovement: 'dolly_in', shotType: 'CU' } }));
    await thereAndBack(made, /^Deleted the shot Close/, () => ok(made.me.send('PATCH', `/nodes/${SCENE}`, { shotList: [plan] })));
    expect(cameraOf((await made.load()).nodes[PREVIS].previsShots?.p2)?.camera?.cameraMovement).toBe('dolly_in');
  });

  it('takes back a camera, the direction of a shot and what stands in the set', async () => {
    const made = await film();
    const { id: planId } = planOf(await made.load());
    await thereAndBack(made, /^Changed camera 1 of/, async () => ok(made.me.send('PATCH', `/nodes/${PREVIS}/shots/${planId}/cameras/in-use`, { revision: await revision(made), camera: { cameraMovement: 'orbit' }, plannedDurationSec: 7 })));
    await thereAndBack(made, /^Edited the direction of Shot 1$/, () => ok(made.me.send('PATCH', `/nodes/${SHOT}/shot-brief`, { extraDirection: 'Slower.', performanceBeatIds: [] })));
    await thereAndBack(made, /^Hid the set/, () => ok(made.me.send('POST', `/nodes/${PREVIS}/shots/${planId}/cameras/in-use/set-visibility`, { hideSet: true })));
    await thereAndBack(made, /^Changed the set$/, async () => ok(made.me.send('PUT', `/nodes/${PREVIS}/previs-blocking`, {
      revision: await revision(made), blocking: { objects: [{ id: 'box', name: 'Box', shape: 'box', position: [0, 0, 0], size: [1, 1, 1], color: '#888888' }] },
    })));
  });

  it('does not make another AI model a step', async () => {
    const made = await film();
    await ok(made.me.send('PATCH', `/nodes/${SHOT}`, { modelEngine: 'codex-cli' }));
    expect((await made.me.history()).undo).toBeUndefined();
  });
});

describe('undo of picks', () => {
  it('goes back to the take, the frame and the look that were chosen', async () => {
    const made = await cutFilm();
    await ok(made.me.send('POST', `/nodes/${SHOT}/prefer-video-take`, { takeId: TAKE }));
    await thereAndBack(made, /^Picked another take of Shot 1$/, () => ok(made.me.send('POST', `/nodes/${SHOT}/prefer-video-take`, { takeId: 'take_two' })));
    expect((await made.load()).nodes.take_two).toBeDefined();
    await thereAndBack(made, /^Archived a take/, () => ok(made.me.send('POST', '/nodes/take_two/archive-video-take', { archived: true })));

    await made.change((project) => {
      const take = (id: string) => ({ id, kind: 'keyframe', which: 'start', mediaUrl: `assets/${id}.png`, source: 'imported', createdAt: '2026-12-25T00:00:00.000Z' });
      project.nodes[SHOT].keyframes = { takes: [take('f1'), take('f2')], selection: { startFrameId: 'f1' } } as never;
      project.nodes.look_two = { ...structuredClone(project.nodes.node_treatment_01), id: 'look_two', title: 'Cold' };
    });
    await thereAndBack(made, /^Picked another start frame of Shot 1$/, () => ok(made.me.send('POST', `/nodes/${SHOT}/keyframes/select`, { which: 'start', frameId: 'f2' })));
    await thereAndBack(made, /^Chose the look Cold$/, async () => ok(made.me.send('POST', '/treatment-links', { revision: await revision(made), treatmentId: 'look_two', storyId: STORY })));
  });

  it('leaves an approval alone', async () => {
    const made = await cutFilm();
    await made.change((project) => {
      const frame = { id: 'f1', kind: 'keyframe', which: 'start', mediaUrl: 'assets/f1.png', source: 'imported', createdAt: '2026-12-25T00:00:00.000Z' };
      project.nodes[SHOT].keyframes = { takes: [frame], selection: { startFrameId: 'f1' } } as never;
    });
    await ok(made.me.send('PATCH', `/nodes/${SHOT}/shot-brief`, { extraDirection: 'Slower.', performanceBeatIds: [] }));
    await ok(made.me.send('POST', `/nodes/${SHOT}/keyframe-approval`, { startFrameId: 'f1', approved: true }));
    expect((await made.me.history()).undo?.label).toBe('Edited the direction of Shot 1');
    await ok(made.me.step('undo'));
    expect((await made.load()).nodes[SHOT].keyframes?.approval?.startFrameId).toBe('f1');
  });

  it('refuses to take a pick back over a newer one', async () => {
    const made = await cutFilm();
    await ok(made.me.send('POST', `/nodes/${SHOT}/prefer-video-take`, { takeId: TAKE }));
    await ok(made.me.send('POST', `/nodes/${SHOT}/prefer-video-take`, { takeId: 'take_two' }));
    await ok(made.other.send('POST', `/nodes/${SHOT}/prefer-video-take`, { takeId: TAKE }));
    const now = content(await made.load());
    expect((await made.me.step('undo')).statusCode).toBe(409);
    expect(content(await made.load())).toEqual(now);
  });
});

describe('undo of versions', () => {
  it('goes back to the version that was in use, with its cut', async () => {
    const made = await cutFilm();
    await thereAndBack(made, /^Added a version of Previs 1$/, () => ok(made.me.send('POST', '/tree/branch', {
      projectId: made.id, parentNodeId: PREVIS, versionLabel: '', prompt: '', activate: true,
    })));
    const { node } = await ok(made.me.send('POST', '/tree/branch', { projectId: made.id, parentNodeId: PREVIS, versionLabel: '', prompt: '', activate: true }));
    await made.saveCut((doc) => { doc.sequence[0].frames = 11; });
    await thereAndBack(made, /^Switched to Previs 1/, async () => ok(made.me.send('POST', `/nodes/${PREVIS}/activate-variant`, { revision: await revision(made) })));
    expect((await made.cut()).sequence[0].frames).toBe(11);
    await thereAndBack(made, /^Deleted /, async () => ok(made.me.send('POST', '/graph-deletion', { nodeIds: [node.id], revision: await revision(made), action: 'remove' })));
  });

  it('switches the script back, and then undoes what was written in it', async () => {
    const made = await cutFilm();
    const start = content(await made.load());
    await made.me.script((scenes) => { (scenes[0].elements.find((beat) => beat.kind === 'action') as { description: string }).description = 'She waits.'; });
    const { node } = await ok(made.me.send('POST', '/tree/branch', { projectId: made.id, parentNodeId: SCRIPT_ID, versionLabel: '', prompt: '', activate: true }));
    expect((await made.load()).activeScriptId).toBe(node.id);
    await ok(made.me.step('undo'));
    expect((await made.load()).activeScriptId).toBe(SCRIPT_ID);
    await ok(made.me.step('undo'));
    expect(content(await made.load())).toEqual(start);
    await ok(made.me.step('redo'));
    await ok(made.me.step('redo'));
    expect((await made.load()).activeScriptId).toBe(node.id);
  });

  it('refuses to remove a version that was worked on since', async () => {
    const made = await cutFilm();
    const { node } = await ok(made.me.send('POST', '/tree/branch', { projectId: made.id, parentNodeId: PREVIS, versionLabel: '', prompt: '', activate: true }));
    await ok(made.other.send('PATCH', `/nodes/${node.id}`, { previsDetailLevel: 'look' }));
    const res = await made.me.step('undo');
    expect(res.statusCode).toBe(409);
    expect((await made.load()).nodes[node.id]).toBeDefined();
  });
});

describe('undo of the cut and the canvas', () => {
  it('takes back a trim, a split, a move and a title', async () => {
    const made = await cutFilm();
    await thereAndBack(made, /^Edited a shot in the cut$/, () => made.saveCut((doc) => { doc.sequence[0].frames = 11; }));
    await thereAndBack(made, /^Split a shot in the cut$/, () => made.saveCut((doc) => {
      const [first] = doc.sequence;
      doc.sequence.splice(1, 0, { ...structuredClone(first), id: 'second_half', frames: 5 });
      first.frames = 6;
    }));
    await thereAndBack(made, /^Moved a shot in the cut$/, () => made.saveCut((doc) => { doc.sequence.reverse(); }));
    await thereAndBack(made, /^Deleted a shot in the cut$/, () => made.saveCut((doc) => { doc.sequence.splice(1, 1); }));
  });

  it('keeps an edit another tab made to another part of the same clip', async () => {
    const made = await cutFilm();
    await made.saveCut((doc) => { doc.sequence[0].frames = 11; });
    await made.change((project) => { project.timelines[made.cutId].sequence[0].volume = 0.5; });
    await ok(made.me.step('undo'));
    expect((await made.cut()).sequence[0]).toMatchObject({ volume: 0.5 });
    expect((await made.cut()).sequence[0].frames).not.toBe(11);
  });

  it('keeps what another tab did to a clip this tab was the first to edit', async () => {
    const made = await cutFilm();
    const id = (await made.cut()).sequence[1].id;
    await made.saveCut((doc) => { doc.sequence[1].volume = 0.5; });
    expect((await made.cut()).filmEdited).toContain(id);
    const document = structuredClone(await made.cut()) as Record<string, any>;
    document.sequence[1].frames = 11;
    for (const key of ['filmScriptId', 'filmSources', 'filmEdited', 'filmAlternatives', 'takes']) delete document[key];
    await ok(made.other.send('PATCH', `/timelines/${made.cutId}`, { document, revision: await revision(made) }));
    await ok(made.me.step('undo'));
    const clip = (await made.cut()).sequence[1];
    expect(clip.frames).toBe(11);
    expect(clip.volume).not.toBe(0.5);
  });

  it('takes back a copy of a cut that was edited before it was copied', async () => {
    const made = await cutFilm();
    await made.saveCut((doc) => { doc.sequence[0].frames = 11; });
    const before = content(await made.load());
    await ok(made.me.send('POST', '/timelines', { revision: await revision(made), title: 'Short', start: 'copy' }));
    await ok(made.me.step('undo'));
    expect(content(await made.load())).toEqual(before);
  });

  it('refuses in another cut than the one it edited', async () => {
    const made = await cutFilm();
    await made.saveCut((doc) => { doc.sequence[0].frames = 11; });
    await ok(made.other.send('POST', '/timelines', { revision: await revision(made), title: 'Short', start: 'copy' }));
    const res = await made.me.step('undo');
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toContain('Switch to that cut first');
  });

  it('takes back a new cut version, its name and a move on the canvas', async () => {
    const made = await cutFilm();
    await thereAndBack(made, /^Added cut version Short$/, async () => ok(made.me.send('POST', '/timelines', { revision: await revision(made), title: 'Short', start: 'copy' })));
    await thereAndBack(made, /^Renamed the cut to Long$/, async () => ok(made.me.send('PATCH', `/timelines/${made.cutId}`, { revision: await revision(made), title: 'Long' })));
    await thereAndBack(made, /^Moved Shot 1 on the canvas$/, async () => ok(made.me.send('PATCH', '/node-positions', { revision: await revision(made), positions: { [SHOT]: { x: 1, y: 2 } } })));
    await ok(made.me.send('PATCH', '/node-positions', { revision: await revision(made), positions: { [SHOT]: { x: 3, y: 4 } }, automatic: true }));
    expect((await made.me.history()).undo).toBeUndefined();
  });
});
