import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PlacePlan, PlacePlanInput, PlacePlanObject } from '../src/domain/placePlan.js';
import { buildProjectAsset } from '../src/domain/assets.js';
import { saveBuiltPlace, type SaveBuiltPlaceOptions, type SaveBuiltPlaceResult } from '../src/services/builtPlaces.js';
import { extendDetailedPlace, newParts } from '../src/services/placeBuild/addParts.js';
import { rebuildPlacePart } from '../src/services/placeBuild/rebuildPart.js';
import { planBoxes } from '../src/services/placePlan/boxes.js';
import { brokenByExtension } from '../src/services/placePlan/extend.js';
import { designPlan, PLACE_PLAN_MAX_ATTEMPTS, planBuiltPlace } from '../src/services/placePlan/plan.js';
import { buildSiteArtifacts } from '../src/services/placePlan/site.js';
import { readPlacePlan } from '../src/services/placePlan/store.js';
import { CURRENT_PROJECT_SCHEMA_VERSION } from '../src/services/projectFormat.js';
import type { FilmProject } from '../src/services/projectService.js';
import { makeBaseInput, makeBasePlan } from './helpers/plannedYard.js';
import { behind, filmed } from './helpers/setCameras.js';
import { useApp } from './helpers/undoFilm.js';

const dirs: string[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const dir of dirs.splice(0)) await fs.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});

const thing = (id: string, what: string, center: [number, number, number], size: [number, number, number], part = 'yard'): PlacePlanObject =>
  ({ id, what, center, size, turn: 0, solid: true, part });
const ladder = thing('ladder', 'ladder, worn wood', [8, 1, -8], [0.5, 2, 0.1], 'back wall');
const pier = thing('pier', 'pier of old planks', [8, 0.2, 8], [2, 0.4, 5], 'Water side');

const bare = { id: 'p', projectRoot: '/nowhere', nodes: {}, assets: {}, builtPlaces: {} } as unknown as FilmProject;
/** Extends the yard with these answers in turn, the last one repeated. Gives what was saved and what the model was asked. */
async function extend(answers: object[], { needs = ['ladder'], input = makeBaseInput(), before = makeBasePlan() }: {
  needs?: string[]; input?: PlacePlanInput; before?: PlacePlan;
} = {}) {
  const prompts: string[] = [];
  const saved: SaveBuiltPlaceOptions[] = [];
  const done = planBuiltPlace(bare, {
    assetIds: ['yard'], needs, input, previousPlan: before,
    callModel: async (prompt) => { prompts.push(prompt); return structuredClone(answers[Math.min(prompts.length, answers.length) - 1]); },
    savePlace: async (_project, options) => { saved.push(options); return {} as SaveBuiltPlaceResult; },
  });
  const error = await done.then(() => undefined, (cause: Error) => cause);
  return { prompts, saved, error, plan: saved[0]?.planData?.plan };
}

describe('adding to a set that is filmed in', () => {
  it('names everything that is not only added', () => {
    const before = makeBasePlan(), crate = before.objects[1];
    const how = (change: Partial<PlacePlanObject>) => brokenByExtension(before, { ...before, objects: before.objects.map((object) => object === crate ? { ...object, ...change } : object) }).map(({ id, how }) => ({ id, how }));
    expect(how({ center: [3.002, 0.4, 2] })).toEqual([{ id: 'crate.low', how: 'moved' }]);
    expect(how({ size: [1.2, 0.8, 1.3] })).toEqual([{ id: 'crate.low', how: 'resized' }]);
    expect(how({ turn: 1 })).toEqual([{ id: 'crate.low', how: 'turned' }]);
    expect(how({ what: 'New crate' })).toEqual([{ id: 'crate.low', how: 'redescribed' }]);
    expect(how({ center: [3.0005, 0.4, 2] })).toEqual([]);
    expect(brokenByExtension(before, { ...before, objects: before.objects.slice(1) })).toMatchObject([{ id: 'ground.pad', how: 'removed' }]);
    expect(brokenByExtension(before, { ...before, objects: [...before.objects, ladder] })).toEqual([]);
  });

  it('keeps every word and thing of the set, and adds the new', async () => {
    const before = makeBasePlan();
    const { prompts, saved, plan } = await extend([{
      name: 'Another yard', light: 'Night.', small: ['nails'], area: { min: [-12, -12], max: [14, 12] }, performers: [{ name: 'Scout', height: 1.9 }], objects: [ladder],
    }]);
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain('Add what this set lacks: ladder.');
    expect(plan).toEqual({ ...before, area: { min: [-12, -12], max: [14, 12] }, small: [...before.small, 'nails'], objects: [...before.objects, ladder] });
    expect(saved[0]).toMatchObject({ kind: 'plan', note: 'Added: ladder' });
  });

  it('refuses an answer that changed something, says what, and goes on from the set as it was', async () => {
    const before = makeBasePlan();
    const { prompts, plan } = await extend([
      { objects: [ladder, { ...before.objects[1], center: [4, 0.4, 2] }], removeObjects: ['pillar.tall'], area: { min: [-12, -12], max: [9, 12] } },
      { objects: [] },
    ]);
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toMatch(/"crate\.low" was moved/);
    expect(prompts[1]).toMatch(/"pillar\.tall" was removed/);
    expect(prompts[1]).toContain('The area became smaller');
    expect(plan!.objects).toEqual([...before.objects, ladder]);
    expect(plan!.area).toEqual(before.area);
  });

  it('asks again when a new thing has no description', async () => {
    const before = makeBasePlan(), { what: _what, ...nameless } = ladder;
    const { prompts, plan } = await extend([{ ...before, objects: [...before.objects, nameless] }, { ...before, objects: [...before.objects, ladder] }]);
    expect(prompts).toHaveLength(2);
    expect(plan?.objects.at(-1)?.id).toBe('ladder');
  });

  it('gives up after six such answers and saves nothing', async () => {
    const { prompts, saved, error } = await extend([{ objects: [{ ...makeBasePlan().objects[1], turn: 45 }] }]);
    expect(prompts).toHaveLength(PLACE_PLAN_MAX_ATTEMPTS);
    expect(saved).toEqual([]);
    expect(error?.message).toMatch(/did not finish the 3D set/);
  });

  it('takes a pier for a shot that came after the set, with a view of it for the detailed build', async () => {
    const input = makeBaseInput(), before = makeBasePlan();
    input.scenes![0].shots!.push({ ...input.scenes![0].shots![1], id: 'sh-3', label: 'On the pier' });
    const shot = { ...before.shots[1], id: 'sh-3', why: 'Scout by the water.' };
    const { prompts, saved, plan } = await extend([{ objects: [pier] }, { shots: [shot, { ...before.shots[0], why: 'Changed.' }] }], { needs: ['pier'], input, before });
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toContain('sh-3');
    // Its camera is added. Those that were there stay as they are.
    expect(plan!.shots).toEqual([...before.shots, shot]);
    expect(JSON.stringify(saved[0].views)).toContain('On the pier');
  });

  it('may hold more things than a new set', async () => {
    const before = makeBasePlan();
    for (let i = before.objects.length; i < 40; i += 1) before.objects.push(thing(`far.box-${i}`, `box ${i}`, [-11 + (i % 6), 0.2, -11], [0.3, 0.4, 0.3]));
    expect((await extend([{ objects: [ladder] }], { before })).plan?.objects).toHaveLength(41);
  });

  describe('with an approved camera', () => {
    useApp();
    it('refuses a new thing in its way', async () => {
      const film = await filmed();
      const project = await film.load();
      const before = (await readPlacePlan(project.projectRoot, 'place-1', 'v1'))!.plan;
      expect(before.objects.map(({ id }) => id)).toEqual([behind.id]);
      // Between the camera, 5 m in front of her, and Mara.
      const across: PlacePlanObject = { ...ladder, center: [0, 1.5, 2.5], size: [6, 3, 0.2] };
      const prompts: string[] = [];
      const { plan } = await designPlan(project, {
        assetIds: ['yard'], placeId: 'place-1', previousPlan: before, input: { ...makeBaseInput(), scenes: [] }, needs: ['ladder'],
        callModel: async (prompt) => { prompts.push(prompt); return { objects: [prompts.length === 1 ? across : ladder] }; },
      });
      expect(prompts[1]).toMatch(/approved camera of ".*" has a new problem: .*ladder/);
      expect(plan.objects).toEqual([behind, ladder]);
    });
  });
});

describe('adding to a detailed set', () => {
  /** The yard, built in detail: every thing is a part of its own. */
  async function detailed() {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'place-extend-'));
    dirs.push(root);
    const project = {
      id: 'p_ext', name: 'Film', projectRoot: root, schemaVersion: CURRENT_PROJECT_SCHEMA_VERSION, revision: 0, fps: 24, aspectRatio: '16:9', basePresetId: 'noir',
      scenes: [], nodes: {}, edges: {}, timelines: {}, styleMarkdown: '', styleTokens: {},
      assets: { yard: buildProjectAsset({ id: 'yard', name: 'Yard', category: 'environment' }) },
    } as unknown as FilmProject;
    await fs.mkdir(path.join(root, '.studio'), { recursive: true });
    await fs.writeFile(path.join(root, '.studio', 'project.json'), JSON.stringify(project));
    const input = makeBaseInput(), plan = makeBasePlan();
    const saved = await saveBuiltPlace(project, {
      name: 'Yard', assetIds: ['yard'], source: planBoxes(plan), views: buildSiteArtifacts(input, plan).site, kind: 'detail', planData: { input, plan },
    });
    return { root, input, plan, saved };
  }
  const zoneOf = (prompt: string) => /Zone to rebuild: `([^`]+)`/.exec(prompt)?.[1];
  /** Builds a part as a coloured box for each thing in it. */
  const build = (cwd: string, zone: string, objects: PlacePlanObject[], color = '#336699') => fs.writeFile(path.join(cwd, 'proposal.json'), JSON.stringify({
    zone, materials: { [`${zone}.wood`]: { type: 'paint', color } },
    node: { id: zone, type: 'group', children: objects.map(({ id, center, size }) => ({ id, type: 'box', at: center, size, material: `${zone}.wood` })) },
  }));

  it('builds only the new parts, keeps the bytes of the others, and lets a new part be rebuilt later', async () => {
    const { input, plan, saved } = await detailed();
    const asked: string[] = [];
    const result = await extendDetailedPlace(saved.project, {
      assetIds: ['yard'], placeId: saved.placeId, needs: ['ladder', 'pier'], input, previousPlan: plan,
      callModel: async () => ({ objects: [ladder, pier] }),
      runFolder: async (prompt, { cwd }) => {
        const zone = zoneOf(prompt)!;
        asked.push(zone);
        await build(cwd, zone, [zone.endsWith('water-side') ? pier : ladder]);
        return { text: 'done', sessionId: 's' };
      },
    });
    expect(asked).toEqual(['added.back-wall', 'added.water-side']);
    expect(result.place.versions).toHaveLength(2);
    expect(result.place.versions[1]).toMatchObject({ kind: 'detail', note: 'Added: ladder, pier' });
    const was = new Map(saved.manifest.zones.map(({ id, sha256 }) => [id, sha256]));
    const now = new Map(result.manifest.zones.map(({ id, sha256 }) => [id, sha256]));
    for (const [id, sha256] of was) expect(now.get(id), id).toBe(sha256);
    expect([...now.keys()].filter((id) => !was.has(id))).toEqual(['added.back-wall', 'added.water-side']);
    expect((await readPlacePlan(saved.project.projectRoot, saved.placeId, result.versionId))!.plan.objects).toEqual([...plan.objects, ladder, pier]);

    const rebuilt = await rebuildPlacePart(result.project, {
      placeId: saved.placeId, zoneId: 'added.water-side', ask: 'Make it red.',
      runFolder: async (prompt, { cwd }) => { await build(cwd, zoneOf(prompt)!, [pier], '#aa2222'); return { text: 'done', sessionId: 's' }; },
    });
    const later = new Map(rebuilt.manifest.zones.map(({ id, sha256 }) => [id, sha256]));
    expect([...later].filter(([id, sha256]) => now.get(id) !== sha256).map(([id]) => id)).toEqual(['added.water-side']);
  }, 60_000);

  it('saves nothing when the second new part fails', async () => {
    const { root, input, plan, saved } = await detailed();
    const before = await fs.readdir(path.join(root), { recursive: true });
    await expect(extendDetailedPlace(saved.project, {
      assetIds: ['yard'], placeId: saved.placeId, needs: ['ladder', 'pier'], input, previousPlan: plan,
      callModel: async () => ({ objects: [ladder, pier] }),
      runFolder: async (prompt, { cwd }) => {
        if (zoneOf(prompt) === 'added.back-wall') await build(cwd, 'added.back-wall', [ladder]);
        return { text: 'done', sessionId: 's' };
      },
    })).rejects.toThrow(/Could not build "added\.water-side"/);
    const after = await fs.readdir(path.join(root), { recursive: true });
    expect(after.filter((file) => !before.includes(file) && file.includes(saved.placeId))).toEqual([]);
  }, 60_000);

  it('gives a new part a name that is not taken', () => {
    const plan = makeBasePlan();
    const source = { nodes: [{ id: 'added.yard', type: 'group', children: [] }] };
    expect(newParts(source, plan, { ...plan, objects: [...plan.objects, { ...ladder, part: 'Yard' }, { ...pier, part: 'yard' }] }).map(({ id, objects }) => [id, objects.length])).toEqual([['added.yard-2', 2]]);
  });
});
