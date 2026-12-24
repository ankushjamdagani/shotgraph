import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { placeFiles } from '../src/domain/builtPlace.js';
import type { PlacePlanStoredData } from '../src/domain/placePlan.js';
import { saveBuiltPlace } from '../src/services/builtPlaces.js';
import { buildPlaceDetail } from '../src/services/placeBuild/buildDetail.js';
import { CURRENT_PROJECT_SCHEMA_VERSION } from '../src/services/projectFormat.js';
import type { FilmProject } from '../src/services/projectService.js';

function makeSmallSource(opts: { extraLights?: number; kioskHeight?: number } = {}) {
  const h = opts.kioskHeight ?? 2.2;
  const lights = [];
  for (let i = 0; i < (opts.extraLights ?? 0); i += 1) {
    lights.push({
      id: `extra_light_${i}`,
      type: 'light',
      kind: 'point',
      color: '#ffd8a8',
      intensity: 5,
      distance: 10,
      at: [i * 0.2, 3.0, 0],
    });
  }
  return {
    seed: 1,
    materials: {
      floor: { type: 'concrete', color: '#4c525e' },
      crate: { type: 'paint', color: '#8c5a3c', roughness: 0.65 },
    },
    nodes: [
      {
        id: 'ground',
        type: 'group',
        children: [
          { id: 'slab', type: 'box', size: [12, 0.2, 12], at: [0, -0.1, 0], material: 'floor' },
          ...lights,
        ],
      },
      {
        id: 'kiosk',
        type: 'group',
        children: [
          { id: 'kiosk_body', type: 'box', size: [2.2, h, 1.6], at: [1.5, h / 2, -1], material: 'crate' },
        ],
      },
    ],
  };
}

function makePlanData(): PlacePlanStoredData {
  return {
    input: {
      places: [{ name: 'Small Yard', description: 'A small concrete yard with a kiosk.' }],
      scenes: [
        {
          slugline: 'EXT. YARD - DUSK',
          time: 'dusk',
          shots: [{ id: 'sh1', label: 'Wide' }],
        },
      ],
    },
    plan: {
      name: 'Small Yard',
      period: '1970s',
      summary: 'A small concrete yard with a kiosk.',
      area: { min: [-6, -6], max: [6, 6] },
      performers: [{ name: 'Alex', height: 1.75 }],
      objects: [
        { id: 'ground', part: 'ground', center: [0, 0, 0], size: [12, 0.2, 12], turn: 0, solid: true, what: 'Concrete ground' },
        { id: 'kiosk', part: 'kiosk', center: [1.5, 1.1, -1], size: [2.2, 2.2, 1.6], turn: 0, solid: true, what: 'Kiosk' },
      ],
      small: ['bollards'],
      light: 'Cool dusk light.',
      shots: [
        {
          id: 'sh1',
          why: 'Establish the yard',
          camera: [{ t: 0, position: [0, 3.2, 8.5], target: [0.5, 1.0, -0.5], mm: 35 }],
          marks: [{ name: 'Alex', keys: [{ t: 0, position: [0, 0, 2] }] }],
        },
      ],
    },
  };
}

async function createPlannedProject(dirs: string[]) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'place-build-detail-'));
  dirs.push(root);
  const project: FilmProject = {
    id: 'proj_bd',
    name: 'Build Detail Test',
    projectRoot: root,
    schemaVersion: CURRENT_PROJECT_SCHEMA_VERSION,
    revision: 0,
    fps: 24,
    aspectRatio: '16:9',
    basePresetId: 'noir',
    scenes: [],
    nodes: {},
    edges: {},
    timelines: {},
    styleMarkdown: '',
    styleTokens: {},
    assets: {},
  };
  await fs.mkdir(path.join(root, '.studio'), { recursive: true });
  await fs.writeFile(path.join(root, '.studio', 'project.json'), JSON.stringify(project, null, 2));

  const planData = makePlanData();
  const saved = await saveBuiltPlace(project, {
    name: 'Small Yard',
    source: makeSmallSource(),
    views: {
      ids: ['ground', 'kiosk'],
      scouts: {
        'shot-1': { position: [0, 3.2, 8.5], target: [0.5, 1.0, -0.5], mm: 35 },
        high: { position: [-6, 12, -6], target: [0, 0, 0], mm: 24 },
        reverse: { position: [0, 3.2, -8.5], target: [0.5, 1.0, -0.5], mm: 35 },
      },
      track: [{ t: 0.5, position: [0, 3.2, 8.5], target: [0.5, 1.0, -0.5], mm: 35 }],
      trackTimes: [0, 2, 3.5, 5, 6.5, 191 / 24],
    },
    kind: 'plan',
    planData,
  });
  return { root, project: saved.project, placeId: saved.placeId };
}

describe('buildPlaceDetail', () => {
  const dirs: string[] = [];

  afterEach(async () => {
    for (const d of dirs.splice(0)) {
      await fs.rm(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    }
  });

  it('runs 4 good rounds with measured costs and images, saves one detail version, and removes work folder', async () => {
    const { root, project, placeId } = await createPlannedProject(dirs);
    const seenPrompts: string[] = [];
    let callCount = 0;

    const result = await buildPlaceDetail(project, {
      placeId,
      rounds: 4,
      jobId: 'job_4good',
      runFolder: async (prompt, opts) => {
        callCount += 1;
        seenPrompts.push(prompt);
        if (callCount > 1) {
          expect(opts.sessionId).toBe('sess_1');
          expect(opts.images?.length).toBeGreaterThan(1);
          for (const img of opts.images ?? []) {
            const st = await fs.stat(img);
            expect(st.size).toBeGreaterThan(0);
          }
          expect(prompt).toContain('Measured cost vs limits:');
          expect(prompt).toContain('draws:');
          expect(prompt).toContain('triangles:');
          expect(prompt).toContain('compressed MB:');
          expect(prompt).toContain('lights:');
        }
        await fs.writeFile(
          path.join(opts.cwd, 'world.json'),
          JSON.stringify(makeSmallSource({ kioskHeight: 2.0 + callCount * 0.1 })),
        );
        return { text: `round ${callCount}`, sessionId: 'sess_1' };
      },
    });

    expect(callCount).toBe(4);
    expect(seenPrompts).toHaveLength(4);
    expect(result.place.versions).toHaveLength(2);
    expect(result.place.versions[1].kind).toBe('detail');
    const workExists = await fs
      .access(path.join(root, '.studio', 'place-work', 'job_4good'))
      .then(() => true, () => false);
    expect(workExists).toBe(false);
  }, 60_000);

  it('fixes over-limit round in the next round', async () => {
    const { project, placeId } = await createPlannedProject(dirs);
    const seenPrompts: string[] = [];
    let callCount = 0;

    const result = await buildPlaceDetail(project, {
      placeId,
      rounds: 2,
      jobId: 'job_over_then_fixed',
      runFolder: async (prompt, opts) => {
        callCount += 1;
        seenPrompts.push(prompt);
        // Round 1: 35 lights (> 32 limit); Round 2: 0 extra lights
        const src = makeSmallSource({ extraLights: callCount === 1 ? 35 : 0 });
        await fs.writeFile(path.join(opts.cwd, 'world.json'), JSON.stringify(src));
        return { text: `round ${callCount}`, sessionId: 'sess_2' };
      },
    });

    expect(callCount).toBe(2);
    expect(seenPrompts[1]).toContain('Getting under every limit comes first');
    expect(seenPrompts[1]).toContain('Ten most expensive zones:');
    expect(result.place.versions[1].kind).toBe('detail');
  }, 60_000);

  it('saves an earlier good round when later rounds never fix an overage', async () => {
    const { project, placeId } = await createPlannedProject(dirs);
    let callCount = 0;

    const result = await buildPlaceDetail(project, {
      placeId,
      rounds: 2,
      jobId: 'job_earlier_good',
      runFolder: async (_prompt, opts) => {
        callCount += 1;
        // Round 1 is good; Round 2 + 2 fix rounds are over budget
        const src = makeSmallSource({ extraLights: callCount === 1 ? 0 : 35 });
        await fs.writeFile(path.join(opts.cwd, 'world.json'), JSON.stringify(src));
        return { text: `round ${callCount}`, sessionId: 'sess_3' };
      },
    });

    // 2 main rounds + 2 fix rounds = 4 calls
    expect(callCount).toBe(4);
    expect(result.place.versions[1].kind).toBe('detail');
  }, 60_000);

  it('fails with numbers when no round was ever good', async () => {
    const { project, placeId } = await createPlannedProject(dirs);

    await expect(
      buildPlaceDetail(project, {
        placeId,
        rounds: 1,
        jobId: 'job_never_good',
        runFolder: async (_prompt, opts) => {
          await fs.writeFile(path.join(opts.cwd, 'world.json'), JSON.stringify(makeSmallSource({ extraLights: 35 })));
          return { text: 'bad', sessionId: 'sess_4' };
        },
      }),
    ).rejects.toThrow(/over budget|lights 35 of 32/i);
  }, 60_000);

  it('saves last good round with Stopped note on model failure after round 1', async () => {
    const { project, placeId } = await createPlannedProject(dirs);
    let callCount = 0;

    const result = await buildPlaceDetail(project, {
      placeId,
      rounds: 3,
      jobId: 'job_fail_after_1',
      runFolder: async (_prompt, opts) => {
        callCount += 1;
        if (callCount === 1) {
          await fs.writeFile(path.join(opts.cwd, 'world.json'), JSON.stringify(makeSmallSource()));
          return { text: 'ok', sessionId: 'sess_5' };
        }
        throw new Error('Codex CLI failed. usage limit reached');
      },
    });

    expect(result.place.versions[1].kind).toBe('detail');
    expect(result.place.versions[1].note).toBe('Stopped after round 1: Codex CLI failed. usage limit reached');
  }, 60_000);

  it('fails with reason when model fails in round 1', async () => {
    const { project, placeId } = await createPlannedProject(dirs);

    await expect(
      buildPlaceDetail(project, {
        placeId,
        rounds: 2,
        jobId: 'job_fail_r1',
        runFolder: async () => {
          throw new Error('Codex CLI failed. usage limit reached');
        },
      }),
    ).rejects.toThrow(/usage limit reached/);
  });

  it('counts missing world.json or symlink world.json as round error and cleans up', async () => {
    const { root, project, placeId } = await createPlannedProject(dirs);

    await expect(
      buildPlaceDetail(project, {
        placeId,
        rounds: 1,
        jobId: 'job_missing_file',
        runFolder: async () => ({ text: 'did not write', sessionId: 'sess_6' }),
      }),
    ).rejects.toThrow(/Missing world\.json/);

    // Symlink instead of regular file
    await expect(
      buildPlaceDetail(project, {
        placeId,
        rounds: 1,
        jobId: 'job_symlink',
        runFolder: async (_prompt, opts) => {
          const target = path.join(opts.cwd, 'site.json');
          const linkPath = path.join(opts.cwd, 'world.json');
          await fs.rm(linkPath, { force: true });
          await fs.symlink(target, linkPath);
          return { text: 'symlinked', sessionId: 'sess_7' };
        },
      }),
    ).rejects.toThrow(/regular file/);

    const workExists = await fs
      .access(path.join(root, '.studio', 'place-work', 'job_symlink'))
      .then(() => true, () => false);
    expect(workExists).toBe(false);
  }, 60_000);

  it('saves nothing and cleans up when cancelled mid-round', async () => {
    const { root, project, placeId } = await createPlannedProject(dirs);
    const controller = new AbortController();
    let callCount = 0;

    await expect(
      buildPlaceDetail(project, {
        placeId,
        rounds: 2,
        jobId: 'job_cancel',
        signal: controller.signal,
        runFolder: async (_prompt, opts) => {
          callCount += 1;
          if (callCount === 1) {
            await fs.writeFile(path.join(opts.cwd, 'world.json'), JSON.stringify(makeSmallSource()));
            return { text: 'ok', sessionId: 'sess_8' };
          }
          controller.abort();
          const err = new Error('Cancelled');
          err.name = 'AbortError';
          throw err;
        },
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });

    const workExists = await fs
      .access(path.join(root, '.studio', 'place-work', 'job_cancel'))
      .then(() => true, () => false);
    expect(workExists).toBe(false);
    // Still only the original plan version
    const reloaded = JSON.parse(await fs.readFile(path.join(root, '.studio', 'project.json'), 'utf8'));
    expect(reloaded.builtPlaces[placeId].versions).toHaveLength(1);
    expect(placeFiles(placeId, reloaded.builtPlaces[placeId].versionId).plan).toBeTruthy();
  }, 60_000);
});
