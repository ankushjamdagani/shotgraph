import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { openFilmTimeline, populateFilmTimeline } from '../../src/services/filmTimeline.js';
import { ProjectService } from '../../src/services/projectService.js';
import { timelineFrames } from '../../src/domain/timeline.js';

let app: typeof import('../../src/index.js').default;
let root: string;
let headers: Record<string, string>;

beforeAll(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'timeline-music-'));
  vi.stubEnv('VERCEL', '1');
  app = (await import('../../src/index.js')).default;
  const host = { host: 'localhost:3030' };
  const session = await app.inject({ url: '/api/session', headers: host });
  headers = { ...host, 'x-studio-token': session.json().token };
}, 30_000);

afterAll(async () => {
  await app?.close();
  if (root) await fs.rm(root, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

it('music from the library sits on the Music lane with its credits, and can loop to the end of the cut', async () => {
  const wav = path.join(root, 'bed.wav');
  await promisify(execFile)('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=2', wav]);
  const saved = await app.inject({ method: 'POST', url: '/api/music-library', headers, payload: {
    title: 'Night bed', mimeType: 'audio/wav', license: 'CC BY 4.0', attribution: 'A. Composer',
    base64: (await fs.readFile(wav)).toString('base64'),
  } });
  expect(saved.statusCode, saved.body).toBe(200);
  const track = saved.json().track;
  const project = await ProjectService.initProject(path.join(root, 'film'), 'film', { initGit: false, basePresetId: 'naturalist_doc' });
  openFilmTimeline(project);
  populateFilmTimeline(project);
  await ProjectService.saveProject(project);
  const cutId = project.activeWorkingCutId!;
  const add = async (loop: boolean) => {
    const current = await ProjectService.loadProject(project.projectRoot, { trackOpened: false });
    const response = await app.inject({ method: 'POST', url: `/api/projects/${project.id}/timelines/${cutId}/music`, headers,
      payload: { revision: current.revision, musicTrackId: track.id, loop } });
    expect(response.statusCode, response.body).toBe(200);
    return response.json().project;
  };
  let result = await add(false);
  let doc = result.timelines[cutId];
  const node = result.nodes[`music_${track.id}`];
  expect(node.artifacts.metadata.musicCredit).toEqual({ license: 'CC BY 4.0', attribution: 'A. Composer' });
  expect(await fs.stat(path.join(project.projectRoot, node.artifacts.audioUrl))).toBeTruthy();
  expect(doc.lanes.find((lane: { id: string }) => lane.id === 'music')).toMatchObject({ name: 'Music', kind: 'sound' });
  expect(doc.layers.at(-1)).toMatchObject({ nodeId: node.id, laneId: 'music', startFrame: 0, frames: 2 * doc.fps });
  result = await add(true);
  doc = result.timelines[cutId];
  expect(doc.layers.at(-1)).toMatchObject({ loop: true, frames: timelineFrames(doc) });
});

it("an Asset's picture lays over the whole cut on the Overlays lane", async () => {
  const project = await ProjectService.initProject(path.join(root, 'logo'), 'logo', { initGit: false, basePresetId: 'naturalist_doc' });
  openFilmTimeline(project);
  populateFilmTimeline(project);
  await fs.mkdir(path.join(project.projectRoot, 'assets/library'), { recursive: true });
  await promisify(execFile)('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=red:s=64x64', '-frames:v', '1',
    path.join(project.projectRoot, 'assets/library/logo.png')]);
  const now = new Date().toISOString();
  project.assets = { ...project.assets, logo: { id: 'logo', schemaVersion: 1, name: 'Logo', category: 'prop', coreDescription: '', modelEngine: 'external',
    defaultVariantId: 'v1', createdAt: now, updatedAt: now, variants: [{ id: 'v1', label: 'Flat', angle: 'portrait',
      generation: { providerId: 'comfyui' }, createdAt: now,
      media: { mediaUrl: 'assets/library/logo.png', source: 'imported', contentHash: 'x', width: 64, height: 64, createdAt: now } }] } };
  const noPicture = { ...project.assets!.logo, id: 'blank', variants: [{ ...project.assets!.logo.variants[0], media: undefined }] };
  project.assets!.blank = noPicture;
  await ProjectService.saveProject(project);
  const cutId = project.activeWorkingCutId!;
  const current = await ProjectService.loadProject(project.projectRoot, { trackOpened: false });
  const post = (assetId: string) => app.inject({ method: 'POST', url: `/api/projects/${project.id}/timelines/${cutId}/asset-overlay`, headers,
    payload: { revision: current.revision, assetId } });
  expect((await post('blank')).statusCode).toBe(422);
  const response = await post('logo');
  expect(response.statusCode, response.body).toBe(200);
  const doc = response.json().project.timelines[cutId];
  const node = response.json().project.nodes.overlay_logo_v1;
  expect(node).toMatchObject({ type: 'assembly.overlay', artifacts: { mediaUrl: 'assets/library/logo.png', metadata: { image: true } } });
  expect(doc.lanes.find((lane: { kind: string }) => lane.kind === 'overlay')).toMatchObject({ name: 'Overlays' });
  expect(doc.layers.at(-1)).toMatchObject({ nodeId: node.id, kind: 'overlay', startFrame: 0, frames: timelineFrames(doc) });
});
