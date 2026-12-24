import { expect, it } from 'vitest';
import { activePrevis, activeShot } from '../../src/domain/activeChoices.js';
import { createCutVersion, openFilmTimeline, pickTake, populateFilmTimeline } from '../../src/services/filmTimeline.js';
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
