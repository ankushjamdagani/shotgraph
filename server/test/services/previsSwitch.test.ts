import { expect, it } from 'vitest';
import { activePrevis, activeShot } from '../../src/domain/activeChoices.js';
import { conformTimelineOutput, timelineIssues, type TimelineDocument } from '../../src/domain/timeline.js';
import { createCutVersion, openFilmTimeline, pickTake, populateFilmTimeline } from '../../src/services/filmTimeline.js';
import { applyGraphDeletion, previewGraphDeletion } from '../../src/services/graphDeletion.js';
import { activateNodeVariant } from '../../src/services/nodeVariants.js';
import type { FilmProject, VersionNode } from '../../src/services/projectService.js';
import { removeDeletedCutReferences } from '../../src/services/workingCutSequence.js';
import { createShot } from '../../src/services/shotCreation.js';

const node = (id: string, stage: VersionNode['stage'], parentId: string | null, fields: object = {}) => ({
  id, stage, parentId, title: id, prompt: '', modelEngine: 'external', versionLabel: 'v1', artifacts: {},
  metadata: { createdAt: '', status: 'ready' }, ...fields,
}) as VersionNode;

/** Two scenes of two shots. The first scene has Previs A, with a Shot and a take for every plan, and B without any. */
export function film() {
  const project = {
    id: 'p', name: 'Film', projectRoot: '/tmp/film', aspectRatio: '16:9', fps: 24, targetDurationSec: 10, styleMarkdown: '', styleTokens: {},
    activeStoryId: 'story', activeScriptId: 'script', timelines: {}, edges: {}, assets: {},
    scenes: [{ id: 's1', name: 'One', order: 1, targetDurationSec: 5, scriptId: 'script' }, { id: 's2', name: 'Two', order: 2, targetDurationSec: 5, scriptId: 'script' }],
    nodes: {
      story: node('story', 'story', null),
      script: node('script', 'script', 'story', { artifacts: { scenes: [
        { id: 'sc1', slugline: 'ONE', objective: '', elements: [{ id: 'l1', kind: 'dialogue', speaker: 'Mara', line: 'You came back.', channel: 'on_screen' }] },
        { id: 'sc2', slugline: 'TWO', objective: '', elements: [] }] } }),
      one: node('one', 'scene', 'script', { sceneId: 's1', artifacts: { scriptSceneId: 'sc1' }, shotList: ['x', 'y'].map((id) => ({ id, action: id, notes: '', duration: 3, beatIds: id === 'x' ? ['l1'] : [] })) }),
      two: node('two', 'scene', 'script', { sceneId: 's2', artifacts: { scriptSceneId: 'sc2' }, shotList: [{ id: 'x', action: 'x', notes: '', duration: 3 }] }),
      A: node('A', 'previs', 'one', { sceneId: 's1', variantFamilyId: 'A', previsShots: {} }),
      B: node('B', 'previs', 'one', { sceneId: 's1', variantFamilyId: 'A', versionOfId: 'A', previsShots: {} }),
      C: node('C', 'previs', 'two', { sceneId: 's2', variantFamilyId: 'C', previsShots: {} }),
    },
  } as unknown as FilmProject;
  openFilmTimeline(project);
  populateFilmTimeline(project);
  const shoot = (previsId: string, planId: string, durationSec = 6) => {
    const previs = project.nodes[previsId], scene = project.nodes[previs.parentId!];
    const shot = createShot(project, scene, scene.shotList!.find((plan) => plan.id === planId)!, { owner: previs, id: `${previsId}-${planId}` });
    const take = node(`take-${shot.id}`, 'footage', shot.id, { shotId: shot.id, sceneId: scene.sceneId, artifacts: { mediaUrl: `assets/${shot.id}.mp4`, metadata: { durationSec } } });
    project.nodes[take.id] = take;
    pickTake(project, shot.id, take.id);
    return shot;
  };
  shoot('A', 'x'); shoot('A', 'y'); shoot('C', 'x');
  populateFilmTimeline(project);
  const cut = () => project.timelines[project.activeWorkingCutId!];
  const choose = (id: string) => { activateNodeVariant(project, id); populateFilmTimeline(project); };
  const plays = () => cut().sequence.map((clip) => [clip.shotId, project.nodes[clip.sourceId!]?.stage === 'footage' && !project.nodes[clip.sourceId!].filmTimelineSource ? clip.sourceId : 'stand-in']);
  return { project, cut, choose, plays, shoot };
}

/** A cut as stored; the lists of known and edited placements have no order. */
const shape = (doc: TimelineDocument) => structuredClone({ ...doc, filmSources: [...doc.filmSources ?? []].sort(), filmEdited: [...doc.filmEdited ?? []].sort() });

it('plays the Shots of the chosen Previs, and leaves other scenes alone', () => {
  const { project, cut, choose, plays, shoot } = film();
  const a = [['A-x', 'take-A-x'], ['A-y', 'take-A-y'], ['C-x', 'take-C-x']];
  expect(plays()).toEqual(a);
  const before = structuredClone(cut().sequence);

  choose('B');
  expect(plays()).toEqual([[undefined, 'stand-in'], [undefined, 'stand-in'], ['C-x', 'take-C-x']]);
  expect(cut().sequence.map(({ id, frames }) => [id, frames])).toEqual(before.map(({ id, frames }) => [id, frames]));
  expect(cut().sequence[2]).toEqual(before[2]);

  // The first Shot approved in B belongs to B, and A keeps its own.
  shoot('B', 'x');
  populateFilmTimeline(project);
  expect(plays()[0]).toEqual(['B-x', 'take-B-x']);
  expect(activeShot(project, 'one', 'x')?.id).toBe('B-x');
  choose('A');
  expect(plays()).toEqual(a);
});

it('lets two cuts play different Previs of one scene', () => {
  const { project, choose, plays, shoot } = film();
  const first = project.activeWorkingCutId!;
  createCutVersion(project, 'Cut 2', 'copy');
  choose('B');
  // A Shot made for B while cut 2 is open does not reach cut 1, which plays A.
  shoot('B', 'x');
  populateFilmTimeline(project);
  expect(plays()[0][0]).toBe('B-x');
  expect(project.timelines[first].sequence[0].shotId).toBe('A-x');
  activateNodeVariant(project, first);
  expect(activeShot(project, 'one', 'x')?.id).toBe('A-x');
});

it('keeps the picked takes of each cut apart', () => {
  const { project, cut, plays } = film();
  const first = project.activeWorkingCutId!;
  project.nodes.second = { ...structuredClone(project.nodes['take-A-x']), id: 'second', artifacts: { mediaUrl: 'assets/second.mp4', metadata: { durationSec: 6 } } };
  // A new cut starts with the open cut's takes, as a copy or as a fresh assembly.
  for (const start of ['copy', 'assembly'] as const) {
    createCutVersion(project, start, start);
    populateFilmTimeline(project);
    expect(plays()).toEqual([['A-x', 'take-A-x'], ['A-y', 'take-A-y'], ['C-x', 'take-C-x']]);
  }
  pickTake(project, 'A-x', 'second');
  populateFilmTimeline(project);
  expect(plays()[0]).toEqual(['A-x', 'second']);
  const second = project.activeWorkingCutId!;
  activateNodeVariant(project, first);
  populateFilmTimeline(project);
  expect(plays()[0]).toEqual(['A-x', 'take-A-x']);
  expect(cut().takes).not.toBe(project.timelines[second].takes);
  removeDeletedCutReferences(project, 'second');
  expect(project.timelines[second].takes).toEqual({ 'A-y': 'take-A-y', 'C-x': 'take-C-x' });
  expect(project.timelines[first].takes).toMatchObject({ 'A-x': 'take-A-x' });
});

it('starts the first cut with the Previs chosen before there was one', () => {
  const { project } = film();
  project.timelines = {};
  delete project.activeWorkingCutId;
  delete project.variantChoices;
  activateNodeVariant(project, 'B');
  openFilmTimeline(project);
  expect(activePrevis(project, 'one')?.id).toBe('B');
});

it('gives back a scene’s edit exactly as it was left, and leaves other scenes and cuts alone', () => {
  const { project, cut, choose, shoot } = film();
  const first = project.activeWorkingCutId!;
  createCutVersion(project, 'Cut 2', 'copy');
  const other = JSON.stringify(project.timelines[first]);
  const doc = cut();
  const [x, y, c] = doc.sequence;
  // Trim, split and reorder scene one, let its second half play after scene two, and hang a title on it.
  x.sourceStartSec = 0.5; x.frames = 40; x.transition = { kind: 'dissolve', frames: 6 };
  doc.lanes.push({ id: 'text', name: 'Text', kind: 'text', muted: false, volume: 1 });
  project.nodes.title = node('title', 'assembly', null, { type: 'assembly.text' });
  const layer = { nodeId: 'title', kind: 'text' as const, laneId: 'text', startFrame: 0, frames: 10, sourceStartSec: 0, x: 50, y: 50, scale: 1, opacity: 1, volume: 1, fadeInFrames: 0, fadeOutFrames: 0 };
  doc.layers.unshift({ ...layer, id: 'on-y', attachmentId: y.id });
  doc.layers.push({ ...layer, id: 'free' });
  doc.sequence = [y, x, c, { ...x, id: 'half', sourceStartSec: 3, frames: 20, transition: undefined }];
  c.transition = { kind: 'dissolve', frames: 5 };
  doc.filmEdited = [x.id, y.id, c.id];
  populateFilmTimeline(project);
  const before = shape(cut());
  const jobs = JSON.stringify(project.nodes);

  choose('B');
  expect(cut().sequence.map(({ id, frames, sourceStartSec }) => [id, frames, sourceStartSec])).toEqual([[y.id, 72, 0], [x.id, 40, 0], [c.id, 72, 0], ['half', 20, 0]]);
  expect(JSON.stringify(Object.fromEntries(Object.entries(project.nodes).filter(([, item]) => !item.filmTimelineSource))))
    .toBe(JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(jobs) as FilmProject['nodes']).filter(([, item]) => !item.filmTimelineSource))));
  // The first take shot for B plays, although the clip was cut under A.
  shoot('B', 'y');
  populateFilmTimeline(project);
  expect(cut().sequence[0].sourceId).toBe('take-B-y');
  // B is cut differently.
  cut().sequence = cut().sequence.filter((clip) => clip.id !== 'half' && clip.id !== x.id);
  delete cut().sequence.at(-1)!.transition;
  cut().layers = cut().layers.filter((item) => item.id !== 'on-y');
  populateFilmTimeline(project);
  const inB = shape(cut());

  choose('A');
  // The take picked for B's Shot stays with that Shot.
  expect(shape(cut())).toEqual({ ...before, takes: { ...before.takes, 'B-y': 'take-B-y' } });
  choose('B');
  expect(shape(cut())).toEqual(inB);
  expect(JSON.stringify(project.timelines[first])).toBe(other);
});

it('brings a restored edit up to date with the shot list, the frame rate and deleted takes', () => {
  const { project, cut, choose, plays } = film();
  choose('B');
  const scene = project.nodes.one;
  delete project.nodes['A-y']; delete project.nodes['take-A-y'];
  removeDeletedCutReferences(project, 'A-y'); removeDeletedCutReferences(project, 'take-A-y');
  scene.shotList = [scene.shotList![0], { id: 'z', action: 'z', notes: '', duration: 2 }];
  populateFilmTimeline(project);
  conformTimelineOutput(cut(), 48, project.aspectRatio);
  choose('A');
  expect(plays()).toEqual([['A-x', 'take-A-x'], [undefined, 'stand-in'], ['C-x', 'take-C-x']]);
  expect(cut().sequence.map((clip) => clip.frames)).toEqual([144, 96, 144]);
  expect(timelineIssues(cut())).toEqual([]);
});

it('goes back to the Previs that stays when the chosen one is deleted, in every cut', () => {
  const { project, cut, choose, plays, shoot } = film();
  const a = plays();
  cut().sequence[0].frames = 30;
  cut().filmEdited = [cut().sequence[0].id];
  choose('B');
  const shot = shoot('B', 'x');
  populateFilmTimeline(project);
  const first = project.activeWorkingCutId!;
  createCutVersion(project, 'Cut 2', 'copy');
  delete project.nodes[`take-${shot.id}`];
  removeDeletedCutReferences(project, `take-${shot.id}`);
  applyGraphDeletion(project, previewGraphDeletion(project, ['B']));
  for (const id of [project.activeWorkingCutId!, first]) {
    activateNodeVariant(project, id);
    populateFilmTimeline(project);
    expect(plays()).toEqual(a);
    expect(cut().sequence[0].frames).toBe(30);
  }
});

it('switches a scene version with its own Previs, and back', () => {
  const { project, cut, choose } = film();
  project.nodes.alt = { ...structuredClone(project.nodes.one), id: 'alt', sceneId: 's1b', versionOfId: 'one', variantFamilyId: 'one', shotList: [project.nodes.one.shotList![0], { id: 'w', action: 'w', notes: '', duration: 1 }] };
  project.nodes.D = node('D', 'previs', 'alt', { sceneId: 's1b', variantFamilyId: 'D', previsShots: {} });
  project.scenes.push({ ...project.scenes[0], id: 's1b' });
  cut().sequence[0].frames = 50;
  cut().filmEdited = [cut().sequence[0].id];
  populateFilmTimeline(project);
  const before = shape(cut());
  choose('alt');
  expect(cut().sequence.map((clip) => [clip.sceneId, clip.panelOrigin?.itemId, clip.frames])).toEqual([['s1b', 'x', 50], ['s1b', 'w', 24], ['s2', 'x', 72]]);
  // A Previs of the scene that is not in the film brings its scene with it.
  choose('A');
  expect(shape(cut())).toEqual(before);
});

it('opens an empty film for a Story without a Script, and the right one on the way back', () => {
  const { project, choose, plays } = film();
  const a = plays(), first = project.activeWorkingCutId!;
  project.nodes.bare = node('bare', 'story', null);
  choose('bare');
  expect(project.activeWorkingCutId).toBeUndefined();
  openFilmTimeline(project);
  populateFilmTimeline(project);
  expect(project.activeWorkingCutId).not.toBe(first);
  expect(plays()).toEqual([]);
  choose('A');
  expect(project).toMatchObject({ activeStoryId: 'story', activeScriptId: 'script', activeWorkingCutId: first });
  expect(plays()).toEqual(a);
});
