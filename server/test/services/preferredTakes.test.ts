import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { openFilmTimeline, playTakeAt, populateFilmTimeline } from '../../src/services/filmTimeline.js';
import { ProjectService } from '../../src/services/projectService.js';

const tempDirs: string[] = [];
afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function sample() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'preferred-takes-'));
  tempDirs.push(root);
  const project = await ProjectService.initProject(root, 'Preferred takes', { initGit: false, basePresetId: 'naturalist_doc' });
  openFilmTimeline(project);
  populateFilmTimeline(project);
  const doc = project.timelines[project.activeWorkingCutId!];
  const clip = doc.sequence.find((entry) => entry.shotId === 'node_shot_01')!;
  const take = (id: string, durationSec: number) => {
    project.nodes[id] = { ...structuredClone(project.nodes.node_footage_01), id, title: id,
      artifacts: { mediaUrl: `assets/${id}.mp4`, metadata: { durationSec } } };
    return id;
  };
  return { project, doc, clip, stand: clip.sourceId!, take };
}

it('an unedited placement plays the Shot’s ★ take and returns to its stand-in when the ★ is cleared', async () => {
  const { project, doc, clip, stand, take } = await sample();
  project.nodes.node_shot_01.preferredVideoTakeId = take('take_a', 10);
  populateFilmTimeline(project);
  expect(clip.sourceId).toBe('take_a');
  project.nodes.node_shot_01.preferredVideoTakeId = take('take_b', 10);
  populateFilmTimeline(project);
  expect(clip.sourceId).toBe('take_b');
  expect(doc.filmAlternatives?.[clip.id]).toBeUndefined();
  project.nodes.node_shot_01.preferredVideoTakeId = undefined;
  populateFilmTimeline(project);
  expect(clip.sourceId).toBe(stand);
});

it('an edited placement, or one the take is too short for, is offered the ★ take instead', async () => {
  const { project, doc, clip, take } = await sample();
  project.nodes.node_shot_01.preferredVideoTakeId = take('short', 1);
  populateFilmTimeline(project);
  expect(clip.sourceId).not.toBe('short');
  expect(doc.filmAlternatives?.[clip.id]).toBe('short');
  project.nodes.node_shot_01.preferredVideoTakeId = take('chosen', 10);
  populateFilmTimeline(project);
  expect(clip.sourceId).toBe('chosen');
  doc.filmEdited = [...doc.filmEdited ?? [], clip.id];
  project.nodes.node_shot_01.preferredVideoTakeId = take('newer', 10);
  populateFilmTimeline(project);
  expect(clip.sourceId).toBe('chosen');
  expect(doc.filmAlternatives?.[clip.id]).toBe('newer');
});

it('a take chosen for one placement plays there even when it was edited, and shortens the clip to fit', async () => {
  const { project, doc, clip, take } = await sample();
  doc.filmEdited = [...doc.filmEdited ?? [], clip.id];
  clip.sourceStartSec = 2;
  const play = (id: string, durationSec: number) => {
    project.nodes.node_shot_01.preferredVideoTakeId = take(id, durationSec);
    playTakeAt(project, project.activeWorkingCutId!, clip.id, project.nodes[id]);
    populateFilmTimeline(project);
  };
  const frames = clip.frames;
  play('long', 60);
  expect(clip).toMatchObject({ sourceId: 'long', sourceStartSec: 2, frames });
  play('short', 1);
  expect(clip).toMatchObject({ sourceId: 'short', sourceStartSec: 0, frames: Math.floor(1.001 * doc.fps) });
  expect(doc.filmAlternatives?.[clip.id]).toBeUndefined();
});
