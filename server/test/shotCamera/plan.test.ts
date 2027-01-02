import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PlacePlan, PlacePlanInput } from '../../src/domain/placePlan.js';
import type { FilmProject } from '../../src/services/projectService.js';
import { placeShotInput } from '../../src/services/placePlan/input.js';
import { planShotCamera } from '../../src/services/shotCamera/plan.js';
import { makePlacePlan, makeProject } from '../helpers/placeProject.js';

let projectRoot: string;
beforeAll(async () => { projectRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'shot-camera-')); });
afterAll(() => fs.rm(projectRoot, { recursive: true, force: true }));

const alice = { name: 'Alice', kind: 'actor', shape: 'cylinder', color: '#75869b', position: [0, 0.8, 0], size: [0.5, 1.6, 0.36], facingDeg: 0 };
const camera = { subjects: ['Alice'], angle: 'eye', side: 'front' };
const good = { objects: [alice], camera, needsFromSet: [] };

function run(answers: unknown[], { change, set = {}, input, signal, framing }: { framing?: { path: string; engine: 'codex-cli' }; change?: (project: FilmProject) => void; set?: Partial<PlacePlan>; input?: PlacePlanInput; signal?: AbortSignal } = {}) {
  const project = makeProject();
  project.nodes['previs-1'].modelEngine = 'claude-cli';
  project.nodes['scene-1'].assetBindings = [{ assetId: 'char-1' }];
  change?.(project);
  const callModel = vi.fn(async (_prompt: string, _engine?: string, _options?: { images?: string[] }) => structuredClone(answers[Math.min(callModel.mock.calls.length, answers.length) - 1]));
  const result = planShotCamera({
    project, projectRoot, previsId: 'previs-1', planId: 'shot-1', placeId: 'place-1',
    set: { ...makePlacePlan(), ...set }, input, signal, framing, callModel: callModel as never,
  });
  return { result, callModel };
}

describe('the camera a set was tested with', () => {
  const told = { id: 'shot-1', action: 'Alice walks', duration: 4 };
  const input = (shot = {}): PlacePlanInput => ({ aspectRatio: '2.39:1', places: [], scenes: [{ shots: [{ ...told, ...shot }] }] });
  const shots = (position: [number, number, number], target: [number, number, number] = [0, 1.4, 0]): PlacePlan['shots'] =>
    [{ id: 'shot-1', why: '', camera: [{ t: 0, position, target, mm: 36 }], marks: [] }];

  it('sends the viewpoint to the set planner and drops its path when only the viewpoint changes', async () => {
    const original = placeShotInput({ ...told, seenFrom: 'eyes' }, undefined, '2.39:1');
    expect(original.seenFrom).toBe('eyes');
    const made = await run([good], { set: { shots: shots([-4, 1.5, 0]) }, input: input(original) }).result;
    expect(made.path).toBeUndefined();
  });

  it('is used when it sees the person, with the side it films from', async () => {
    const made = await run([good], { set: { shots: shots([-4, 1.5, 0]) }, input: input() }).result;
    expect(made.path?.keys[0].position).toEqual([-4, 1.5, 0]);
    // It focuses on Alice, not on where it happened to aim.
    expect(made.path!.keys[0].target[0]).toBeCloseTo(0, 1);
    expect(made.layout.camera).toMatchObject({ side: 'left', angle: 'eye' });
    expect(made.problems).toEqual([]);
  });

  it('turns to a person who is not where it was tested', async () => {
    const made = await run([good], { set: { shots: shots([-4, 1.5, 0], [-4, 1.5, 9]) }, input: input() }).result;
    expect(made.path?.keys[0].position).toEqual([-4, 1.5, 0]);
    expect(made.path!.keys[0].target[0]).toBeCloseTo(0, 1);
  });

  it('is not used for a shot that changed, or when something hides the person from it', async () => {
    expect((await run([good], { set: { shots: shots([-4, 1.5, 0]) }, input: input({ action: 'Alice runs' }) }).result).path).toBeUndefined();
    expect((await run([good], { set: { shots: shots([-4, 1.5, 0]) }, input: input({ movement: 'push in' }) }).result).path).toBeUndefined();
    const wall = { id: 'wall', what: 'wall', center: [-2, 2, 0] as [number, number, number], size: [0.2, 4, 6] as [number, number, number], turn: 0, solid: true, part: 'main' };
    expect((await run([good], { set: { shots: shots([-4, 1.5, 0]), objects: [wall] }, input: input() }).result).path?.keys[0].position).not.toEqual([-4, 1.5, 0]);
  });
});

describe('a camera on a vehicle', () => {
  const van = (from: number, to: number) => ({ name: 'Van', kind: 'vehicle', shape: 'box', color: '#227744', position: [0, 1.1, from], size: [2, 2.2, 5],
    motion: [{ at: 0, position: [0, 1.1, from] }, { at: 1, position: [0, 1.1, to] }] });
  const ride = (from: number, to: number) => ({ objects: [van(from, to), { ...alice, position: [2, 0.8, 0] }], camera: { subjects: ['Van', 'Alice'], angle: 'eye', side: 'front', mount: 'hood' }, needsFromSet: [] });
  const options = {
    input: { aspectRatio: '2.39:1', places: [], scenes: [{ shots: [{ id: 'shot-1', action: 'Alice walks', duration: 4 }] }] } as PlacePlanInput,
    set: { shots: [{ id: 'shot-1', why: '', camera: [{ t: 0, position: [0, 1.5, -8] as [number, number, number], target: [0, 1.4, 0] as [number, number, number], mm: 36 }], marks: [] }] },
  };

  it('asks again when it drives the other way than the set was tested for', async () => {
    const { result, callModel } = run([ride(12, 6), ride(-12, -6)], options);
    const made = await result;
    expect(callModel.mock.calls[1][0]).toContain('The camera on Van looks the wrong way');
    expect(made.problems.some(({ code }) => code === 'camera.turned')).toBe(false);
    expect(made.layout.objects[0].motion?.at(-1)?.position[2]).toBe(-6);
  });

  it('does not complain when it drives the right way', async () => {
    const made = await run([ride(-12, -6)], options).result;
    expect(made.problems.some(({ code }) => code === 'camera.turned')).toBe(false);
  });
});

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

  it('turns somebody who looks at a part of the set, instead of refusing the answer', async () => {
    const sign = { id: 'shop.sign', what: 'sign', center: [5, 2, 0] as [number, number, number], size: [0.2, 1, 1] as [number, number, number], turn: 0, solid: true, part: 'main' };
    const { facingDeg: _facing, ...person } = alice;
    const { result, callModel } = run([{ ...good, objects: [{ ...person, lookAt: 'shop.sign' }] }], { set: { objects: [sign] } });
    const [made] = (await result).layout.objects;
    expect(made.facingDeg).toBeCloseTo(90);
    expect(made.lookAt).toBeUndefined();
    expect(callModel).toHaveBeenCalledTimes(1);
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

describe('a camera after a sketch', () => {
  const framing = { path: 'assets/sketch.png', engine: 'codex-cli' as const };
  const from = (position: number[]) => ({ ...good, sketchedCamera: [{ at: 0, position, target: [0, 1.4, 0] }] });

  it('sends the sketch and takes the camera of the answer, not the tested one', async () => {
    const input: PlacePlanInput = { aspectRatio: '2.39:1', places: [], scenes: [{ shots: [{ id: 'shot-1', action: 'Alice walks', duration: 4 }] }] };
    const { result, callModel } = run([from([3, 1.5, 2])], { framing, input, set: { shots: [{ id: 'shot-1', why: '', camera: [{ t: 0, position: [-4, 1.5, 0], target: [0, 1.4, 0], mm: 36 }], marks: [] }] } });
    const made = await result;
    expect(callModel.mock.calls[0][2]?.images).toEqual(['assets/sketch.png']);
    expect(callModel.mock.calls[0][0]).toContain('"lensSees"');
    expect(callModel.mock.calls[0][0]).toContain('"suggestion":{"camera":[]');
    expect(made).toMatchObject({ sketched: true, problems: [] });
    expect(made.path?.keys[0].position).toEqual([3, 1.5, 2]);
  });

  it('asks again when that camera sees nobody, and when the answer has none', async () => {
    const wall = { id: 'wall', what: 'wall', center: [-2, 2, 0] as [number, number, number], size: [0.2, 4, 6] as [number, number, number], turn: 0, solid: true, part: 'main' };
    const hidden = run([from([-4, 1.5, 0]), from([3, 1.5, 2])], { framing, set: { objects: [wall] } });
    expect((await hidden.result).path?.keys[0].position).toEqual([3, 1.5, 2]);
    expect(hidden.callModel).toHaveBeenCalledTimes(2);
    const none = run([good, from([3, 1.5, 2])], { framing });
    expect((await none.result).sketched).toBe(true);
  });

  it('keeps a camera that follows the sketch when the second answer has fewer problems but does not follow it', async () => {
    // A camera on somebody's head goes where they go, so it cannot follow a sketch.
    const mounted = { ...from([3, 1.5, 2]), objects: [{ ...alice, endPosition: [1, 0.8, 0] }], camera: { ...camera, mount: 'pov' } };
    const never = await run([mounted, mounted], { framing }).result;
    expect(never.sketched).toBeUndefined();
    const only = run([mounted, from([3, 1.5, 2])], { framing });
    expect((await only.result).sketched).toBe(true);
    expect(only.callModel).toHaveBeenCalledTimes(2);
    const far = { ...good, sketchedCamera: [{ at: 0, position: [3, 1.5, 2], target: [0, 1.4, 0] }, { at: 1, position: [3, 1.5, 2], target: [3, 1.4, 9] }] };
    const kept = run([far, mounted], { framing });
    const made = await kept.result;
    expect(made.sketched).toBe(true);
    expect(made.problems.length).toBeGreaterThan(never.problems.length);
    expect(kept.callModel).toHaveBeenCalledTimes(2);
  });
});
