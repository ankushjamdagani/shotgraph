import fs from 'node:fs/promises';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildProjectAsset } from '../../src/domain/assets.js';
import { placeFiles } from '../../src/domain/builtPlace.js';
import type { PlacePlan } from '../../src/domain/placePlan.js';
import { clearPrevisBatchJobs, waitForPrevisBatchJob } from '../../src/services/previsBatch.js';
import type { ShotCameraResult } from '../../src/services/shotCamera/plan.js';
import { film, useApp } from '../helpers/undoFilm.js';
import { makePlacePlan } from '../helpers/placeProject.js';

const planShotCamera = vi.hoisted(() => vi.fn());
vi.mock('../../src/services/shotCamera/plan.js', () => ({ planShotCamera }));
useApp();

const SCENE = 'node_scene_1', PREVIS = 'node_previs_1';
const made: ShotCameraResult = {
  layout: {
    objects: [{ name: 'Mara', kind: 'actor', shape: 'cylinder', color: '#75869b', size: [0.5, 1.7, 0.36], position: [0, 0.85, 0], facingDeg: 0 }],
    camera: { subjects: ['Mara'], angle: 'eye', side: 'front' },
  },
  missing: [], unplaced: [], problems: [],
};
beforeEach(() => { clearPrevisBatchJobs(); planShotCamera.mockReset().mockResolvedValue(made); });

/** The sample film with its first shot in a 3D set, and no camera yet. */
async function inSet(objects: PlacePlan['objects'] = []) {
  const sample = await film();
  const planId = (await sample.load()).nodes[SCENE].shotList![0].id;
  await sample.change((project) => {
    const at = '2026-01-01T00:00:00.000Z';
    project.assets!.yard = { ...buildProjectAsset({ id: 'yard', name: 'Yard', category: 'environment' }), builtPlaceId: 'place-1' };
    project.builtPlaces = { 'place-1': { id: 'place-1', name: 'Yard', versionId: 'v1', createdAt: at, updatedAt: at,
      versions: [{ id: 'v1', kind: 'plan', createdAt: at, cost: { draws: 1, triangles: 2, bytes: 3, lights: 1 } }] } };
    Object.assign(project.nodes[SCENE].shotList![0], { locationId: 'yard', noCamera: undefined });
    delete project.nodes[PREVIS].previsShots?.[planId];
  });
  const file = path.join(sample.projectRoot, placeFiles('place-1', 'v1').plan);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, gzipSync(JSON.stringify({ input: {}, plan: { ...makePlacePlan(), objects } })));
  const base = `/nodes/${PREVIS}/shots/${planId}/cameras`;
  const first = async () => (await sample.me.send('POST', base, { ifNone: true })).json();
  const shot = async () => (await sample.load()).nodes[PREVIS].previsShots?.[planId];
  return { ...sample, base, planId, first, shot };
}

describe('the first camera of a shot in a set', () => {
  it('is made once, also when two pages ask at the same time', async () => {
    const { first, shot, me } = await inSet();
    const answers = await Promise.all([first(), first()]);
    const jobs = answers.flatMap(({ job }) => job ? [job.id as string] : []);
    expect(jobs).toHaveLength(1);
    await waitForPrevisBatchJob(jobs[0]);
    expect(planShotCamera).toHaveBeenCalledTimes(1);
    const { cameras, inUse } = (await shot())!;
    expect(cameras).toHaveLength(1);
    expect(cameras[0]).toMatchObject({ id: inUse, stagedIn: { placeId: 'place-1', versionId: 'v1' } });
    expect(cameras[0].making).toBeUndefined();
    expect((await first()).job).toBeUndefined();
    expect((await me.history()).undo?.label ?? '').not.toMatch(/first camera/);
  });

  it('is not made for a shot that needs none, or where there is no set', async () => {
    const { first, change, shot } = await inSet();
    await change((project) => { project.nodes[SCENE].shotList![0].noCamera = true; });
    expect((await first()).job).toBeUndefined();
    await change((project) => { delete project.nodes[SCENE].shotList![0].noCamera; delete project.assets!.yard.builtPlaceId; });
    expect((await first()).job).toBeUndefined();
    expect(await shot()).toBeUndefined();
  });

  it('leaves no camera behind when it cannot be made', async () => {
    planShotCamera.mockRejectedValue(new Error('The model is away.'));
    const { first, shot } = await inSet();
    const { job } = await first();
    expect(await waitForPrevisBatchJob(job.id)).toMatchObject({ status: 'failed' });
    expect((await shot())?.cameras ?? []).toEqual([]);
  });
});

it('refuses to approve a camera that stands in something solid, and says in what', async () => {
  const { first, base, me } = await inSet([{ id: 'block', what: 'concrete block', center: [0, 5, 0], size: [40, 10, 40], turn: 0, solid: true, part: 'main' }]);
  await waitForPrevisBatchJob((await first()).job.id);
  const refused = await me.send('POST', `${base}/in-use/approve`, {});
  expect(refused.statusCode, refused.body).toBe(422);
  expect(refused.json()).toMatchObject({ issues: [expect.objectContaining({ code: 'camera.in_solid', severity: 'block' })], reasons: [expect.stringContaining('the block')] });
});
