import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PlacePlan } from '../../src/domain/placePlan.js';
import type { FilmProject } from '../../src/services/projectService.js';
import { planShotCamera } from '../../src/services/shotCamera/plan.js';
import { makePlacePlan, makeProject } from '../helpers/placeProject.js';

let projectRoot: string;
beforeAll(async () => { projectRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'shot-camera-')); });
afterAll(() => fs.rm(projectRoot, { recursive: true, force: true }));

const alice = { name: 'Alice', kind: 'actor', shape: 'cylinder', color: '#75869b', position: [0, 0.8, 0], size: [0.5, 1.6, 0.36], facingDeg: 0 };
const camera = { subjects: ['Alice'], angle: 'eye', side: 'front' };
const good = { objects: [alice], camera, needsFromSet: [] };

function run(answers: unknown[], { change, set = {}, signal }: { change?: (project: FilmProject) => void; set?: Partial<PlacePlan>; signal?: AbortSignal } = {}) {
  const project = makeProject();
  project.nodes['previs-1'].modelEngine = 'claude-cli';
  project.nodes['scene-1'].assetBindings = [{ assetId: 'char-1' }];
  change?.(project);
  const callModel = vi.fn(async (_prompt: string) => structuredClone(answers[Math.min(callModel.mock.calls.length, answers.length) - 1]));
  const result = planShotCamera({
    project, projectRoot, previsId: 'previs-1', planId: 'shot-1', placeId: 'place-1',
    set: { ...makePlacePlan(), ...set }, signal, callModel: callModel as never,
  });
  return { result, callModel };
}

describe('planning a camera in a set', () => {
  it('keeps scenery out, whatever the model draws, and asks once when nothing is wrong', async () => {
    const wall = { name: 'Wall', kind: 'wall', shape: 'box', color: '#333333', position: [0, 1.5, -3], size: [6, 3, 0.2] };
    const { result, callModel } = run([{ ...good, objects: [alice, wall], needsFromSet: ['pier'] }]);
    const made = await result;
    expect(made.layout.objects.map(({ name }) => name)).toEqual(['Alice']);
    expect(made.layout.objects[0]).toMatchObject({ subjectId: 'char-1' });
    expect(made.missing.map(({ name }) => name)).toEqual(expect.arrayContaining(['pier']));
    expect(made).toMatchObject({ unplaced: [], problems: [] });
    expect(callModel).toHaveBeenCalledTimes(1);
  });

  it('asks once more with the problems, and says so when they stay', async () => {
    // The whole street is one solid block, so no camera has room in it.
    const block = { id: 'block', what: 'concrete block', center: [0, 5, 0] as [number, number, number], size: [40, 10, 40] as [number, number, number], turn: 0, solid: true, part: 'main' as const };
    const { result, callModel } = run([good], { set: { objects: [block] } });
    const made = await result;
    expect(callModel).toHaveBeenCalledTimes(2);
    expect(callModel.mock.calls[0][0]).not.toContain('Your last answer had these problems');
    expect(callModel.mock.calls[1][0]).toContain('Your last answer had these problems');
    expect(callModel.mock.calls[1][0]).toContain('goes through the block');
    expect(made.problems).toContainEqual(expect.objectContaining({ severity: 'block', code: 'camera.in_solid' }));
  });

  it('takes the second answer when the first cannot be read', async () => {
    const { result, callModel } = run([{ objects: 'none' }, good]);
    expect((await result).layout.objects).toHaveLength(1);
    expect(callModel).toHaveBeenCalledTimes(2);
    await expect(run([{ objects: 'none' }]).result).rejects.toThrow('did not return a usable camera');
  });

  it('names who is missing, with a free spot for their feet', async () => {
    const { result } = run([{ ...good, objects: [{ ...alice, name: 'Passer-by' }], camera: { ...camera, subjects: ['Passer-by'] } }]);
    const made = await result;
    expect(made.unplaced).toEqual([{ name: 'Alice', suggest: expect.any(Array) }]);
    const [x, y, z] = made.unplaced[0].suggest;
    expect(y).toBe(0);
    expect(Math.hypot(x, z)).toBeGreaterThanOrEqual(0.8);
  });

  it('films an empty street', async () => {
    const street = { id: 'street', what: 'empty street', center: [0, 0, 0] as [number, number, number], size: [6, 0.1, 20] as [number, number, number], turn: 0, solid: false, part: 'main' as const };
    const { result } = run([{ objects: [], camera: { subjects: ['street'], angle: 'eye', side: 'front' }, needsFromSet: [] }], {
      set: { objects: [street] },
      change: (project) => { Object.assign(project.nodes['scene-1'].shotList![0], { action: 'The street lies empty.', subjectAssetIds: [] }); },
    });
    const made = await result;
    expect(made.layout.objects).toEqual([]);
    expect(made.layout.camera?.targets).toHaveLength(1);
  });

  it('stands people on the ground and gives them the height of the set', async () => {
    const { result } = run([{ ...good, objects: [{ ...alice, size: [0.5, 1.9, 0.36], position: [0, 1.0, 0] }] }]);
    const [person] = (await result).layout.objects;
    expect(person.size[1]).toBeCloseTo(1.6);
    expect(person.position[1]).toBeCloseTo(0.8);
  });

  it('never sends a sketch, and stops when the job is cancelled', async () => {
    const { result, callModel } = run([good], { change: (project) => {
      const [plan] = project.nodes['scene-1'].shotList!;
      Object.assign(plan, { sketchUrl: 'assets/sketch-one.png', imageUrl: 'assets/sketch-two.png' });
      Object.assign(project.nodes['scene-1'].artifacts, { shotSketches: { 'shot-1': { url: 'assets/sketch-three.png' } } });
    } });
    await result;
    expect(callModel.mock.calls[0][0]).not.toContain('sketch-');
    const stop = new AbortController();
    stop.abort();
    const cancelled = run([good], { signal: stop.signal });
    await expect(cancelled.result).rejects.toThrow();
    expect(cancelled.callModel).not.toHaveBeenCalled();
  });
});
