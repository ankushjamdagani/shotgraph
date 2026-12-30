import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import '../src/services/projectValidation.js';
import { projectAssetSchema } from '../src/domain/assets.js';
import { registerBuiltPlaceRoutes } from '../src/routes/builtPlaceRoutes.js';
import { saveBuiltPlace, type BakedPlaceVersionResult } from '../src/services/builtPlaces.js';
import {
  assertZoneId,
  checkBoundsLimit,
  checkProposalBudget,
  expandNodeIds,
  validateAndPrepareProposal,
} from '../src/services/placeBuild/proposal.js';
import { keepOtherParts } from '../src/services/placeBuild/buildZone.js';
import { rebuildPlacePart } from '../src/services/placeBuild/rebuildPart.js';
import { CURRENT_PROJECT_SCHEMA_VERSION } from '../src/services/projectFormat.js';
import { ProjectService, type FilmProject } from '../src/services/projectService.js';

function sampleSource() {
  return {
    seed: 1,
    materials: {
      sharedPaint: { type: 'paint', color: '#cccccc' },
      'zoneA.oldMat': { type: 'paint', color: '#112233' },
      'zoneB.mat': { type: 'paint', color: '#445566' },
      'zoneA.sharedByB': { type: 'paint', color: '#778899' },
    },
    components: {
      sharedComp: { type: 'box', size: [1, 1, 1], material: 'sharedPaint' },
      'zoneA.oldComp': { type: 'box', size: [0.5, 0.5, 0.5], material: 'zoneA.oldMat' },
    },
    nodes: [
      {
        id: 'zoneA',
        type: 'group',
        children: [
          { id: 'zoneA.part1', type: 'use', component: 'zoneA.oldComp', at: [0, 0.25, 0] },
          { id: 'zoneA.part2', type: 'use', component: 'sharedComp', at: [0, 0.5, 2] },
        ],
      },
      {
        id: 'zoneB',
        type: 'group',
        children: [
          { id: 'zoneB.part1', type: 'box', size: [1, 1, 1], at: [4, 0.5, 0], material: 'zoneB.mat' },
          { id: 'zoneB.part2', type: 'box', size: [1, 1, 1], at: [6, 0.5, 0], material: 'zoneA.sharedByB' },
        ],
      },
    ],
  };
}

function sampleViews() {
  return {
    ids: ['zoneA', 'zoneA.part1', 'zoneA.part2', 'zoneB', 'zoneB.part1'],
    scouts: {
      wide: { position: [2, 4, 10], target: [2, 0.5, 0], mm: 35 },
    },
    track: [{ t: 0, position: [2, 4, 10], target: [2, 0.5, 0], mm: 35 }],
    trackTimes: [0],
  };
}

describe('proposal checks (ported from placeStore.test.mjs)', () => {
  it('rejects bad zone ids', () => {
    for (const id of ['', ' ', '.dot', '-dash', 'trail.', 'a..b', 'a/b', 'a\\b', '__proto__', 'constructor', 'prototype', 'a'.repeat(65)]) {
      expect(() => assertZoneId(id)).toThrow();
    }
    expect(assertZoneId('shop.1-a_b')).toBe('shop.1-a_b');
  });

  it('enforces repeat counts and 200,000 limit in expandNodeIds', () => {
    for (const bad of [-1, 1.5, NaN, Infinity]) {
      expect(() =>
        expandNodeIds({ nodes: [{ id: 'z', type: 'box', size: [1, 1, 1], repeat: { count: bad } }] }),
      ).toThrow(/finite whole number/);
    }
    expect(() =>
      expandNodeIds({ nodes: [{ id: 'z', type: 'box', size: [1, 1, 1], repeat: { count: 1e9 } }] }),
    ).toThrow(/exceeded maximum 200000/);
  });

  it('enforces every proposal refusal rule', () => {
    const src = sampleSource();

    expect(() =>
      validateAndPrepareProposal(src, ['zoneA'], { zone: 'zoneA', node: { id: 'zoneA', type: 'group', children: [] } }),
    ).toThrow(/locked/);

    expect(() =>
      validateAndPrepareProposal(src, [], { zone: 'missing', node: { id: 'missing', type: 'group', children: [] } }),
    ).toThrow(/Unknown zone/);

    expect(() =>
      validateAndPrepareProposal(src, [], { zone: 'zoneA', node: { id: 'zoneB', type: 'group', children: [] } }),
    ).toThrow(/differs from zone/);

    expect(() =>
      validateAndPrepareProposal(src, [], { zone: 'zoneA', node: { id: 'zoneA', type: 'group', children: [] }, extra: 1 }),
    ).toThrow(/Unexpected top-level key/);

    expect(() =>
      validateAndPrepareProposal(src, [], {
        zone: 'zoneA',
        node: { id: 'zoneA', type: 'group', children: [] },
        materials: { sharedPaint: { type: 'paint', color: '#000' } },
      }),
    ).toThrow(/must start with "zoneA\."/);

    expect(() =>
      validateAndPrepareProposal(src, [], {
        zone: 'zoneA',
        node: {
          id: 'zoneA',
          type: 'group',
          children: [
            { id: 'zoneA.part1', type: 'box', size: [1, 1, 1] },
            { id: 'zoneA.part2', type: 'box', size: [1, 1, 1] },
          ],
        },
        materials: { 'zoneA.sharedByB': { type: 'paint', color: '#000' } },
      }),
    ).toThrow(/used by another zone/);

    expect(() =>
      validateAndPrepareProposal(src, [], {
        zone: 'zoneA',
        node: { id: 'zoneA', type: 'group', children: [] },
        components: { badComp: { type: 'box', size: [1, 1, 1] } },
      }),
    ).toThrow(/must start with "zoneA\."/);

    expect(() =>
      validateAndPrepareProposal(src, [], {
        zone: 'zoneA',
        node: { id: 'zoneA', type: 'group', children: [{ id: 'zoneA.part1', type: 'box', size: [1, 1, 1] }] },
      }),
    ).toThrow(/removes existing id/);

    expect(() =>
      validateAndPrepareProposal(src, [], {
        zone: 'zoneA',
        node: {
          id: 'zoneA',
          type: 'group',
          children: [
            { id: 'zoneA.part1', type: 'box', size: [1, 1, 1] },
            { id: 'zoneA.part2', type: 'box', size: [1, 1, 1] },
            { id: 'ZONEB.PART1', type: 'box', size: [1, 1, 1] },
          ],
        },
      }),
    ).toThrow(/Duplicate id/);
  });

  it('checks 0.5m bounds limit and budget limit', () => {
    expect(() =>
      checkBoundsLimit('zoneA', { min: [0, 0, 0], max: [1, 1, 1] }, { min: [-0.6, 0, 0], max: [1, 1, 1] }),
    ).toThrow(/0\.5m beyond/);

    const over = checkProposalBudget(
      { draws: 1600, triangles: 100, bytes: 100, lights: 0 },
      { draws: 1000, triangles: 100, bytes: 100, lights: 0 },
      {
        zoneId: 'zoneA',
        oldZoneCost: { draws: 10, triangles: 50, bytes: 50, lights: 0 },
        newZoneCost: { draws: 610, triangles: 50, bytes: 50, lights: 0 },
      },
    );
    expect(over.ok).toBe(false);
    expect(over.violations[0]).toContain('draws 1600 of 1500');
  });
});

describe('rebuildPlacePart and locks', () => {
  const dirs: string[] = [];

  afterEach(async () => {
    vi.restoreAllMocks();
    for (const d of dirs.splice(0)) {
      await fs.rm(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    }
  });

  async function setupDetailPlace() {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'place-rebuild-'));
    dirs.push(root);
    const now = new Date().toISOString();
    const project: FilmProject = {
      id: 'proj_rb',
      name: 'Rebuild Test',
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
      assets: {
        loc1: projectAssetSchema.parse({
          id: 'loc1',
          name: 'Yard',
          category: 'environment',
          coreDescription: 'Yard',
          defaultVariantId: 'v1',
          variants: [{ id: 'v1', label: 'Default', angle: 'wide_plate', createdAt: now }],
          createdAt: now,
          updatedAt: now,
        }),
      },
    };
    await fs.mkdir(path.join(root, '.studio'), { recursive: true });
    await fs.writeFile(path.join(root, '.studio', 'project.json'), JSON.stringify(project, null, 2));

    const saved = await saveBuiltPlace(project, {
      name: 'Yard',
      assetIds: ['loc1'],
      source: sampleSource(),
      views: sampleViews(),
      kind: 'detail',
    });
    return { root, project: saved.project, placeId: saved.placeId, manifest: saved.manifest };
  }

  it('retries a refused proposal with its reason and changes only the target zone sha256', async () => {
    const { project, placeId, manifest: oldManifest } = await setupDetailPlace();
    const oldZoneBSha = oldManifest.zones.find((z) => z.id === 'zoneB')!.sha256;
    const oldZoneASha = oldManifest.zones.find((z) => z.id === 'zoneA')!.sha256;

    const prompts: string[] = [];
    let attempt = 0;

    const result = await rebuildPlacePart(project, {
      placeId,
      zoneId: 'zoneA',
      ask: 'Make part1 taller',
      jobId: 'job_rb_ok',
      runFolder: async (prompt, opts) => {
        attempt += 1;
        prompts.push(prompt);
        if (attempt === 1) {
          // Refused: removes zoneA.part2
          await fs.writeFile(
            path.join(opts.cwd, 'proposal.json'),
            JSON.stringify({
              zone: 'zoneA',
              node: {
                id: 'zoneA',
                type: 'group',
                children: [{ id: 'zoneA.part1', type: 'box', size: [0.5, 0.8, 0.5], at: [0, 0.4, 0] }],
              },
            }),
          );
          return { text: 'bad', sessionId: 'sess_rb' };
        }
        // Valid: keeps both ids and stays within 0.5m bounds
        await fs.writeFile(
          path.join(opts.cwd, 'proposal.json'),
          JSON.stringify({
            zone: 'zoneA',
            materials: { 'zoneA.newMat': { type: 'paint', color: '#ff5500' } },
            node: {
              id: 'zoneA',
              type: 'group',
              children: [
                { id: 'zoneA.part1', type: 'box', size: [0.5, 0.8, 0.5], at: [0, 0.4, 0], material: 'zoneA.newMat' },
                { id: 'zoneA.part2', type: 'use', component: 'sharedComp', at: [0, 0.5, 2] },
              ],
            },
          }),
        );
        return { text: 'good', sessionId: 'sess_rb' };
      },
    });

    expect(attempt).toBe(2);
    expect(prompts[1]).toContain('removes existing id');
    expect(result.place.versions).toHaveLength(2);
    expect(result.place.versions[1].note).toBe('Make part1 taller');
    expect(result.manifest.zones.find((z) => z.id === 'zoneA')!.sha256).not.toBe(oldZoneASha);
    expect(result.manifest.zones.find((z) => z.id === 'zoneB')!.sha256).toBe(oldZoneBSha);
  }, 60_000);

  it('keeps the saved files of every other part, whatever a new bake makes of them', () => {
    const cost = (bytes: number) => ({ draws: 1, triangles: 12, bytes, lights: 1 });
    const version = (tag: string, bytes: number) => ({
      zones: ['a', 'b'].map((id) => ({ id, sha256: `${tag}-${id}`, cost: cost(bytes) })),
      manifest: {
        zones: ['a', 'b'].map((id) => ({ id, sha256: `${tag}-${id}`, cost: cost(bytes) })),
        lights: ['a', 'b'].map((zone) => ({ zone, tag })),
        materials: { a: { m: { tag } }, b: { m: { tag } } },
        cost: { draws: 2, triangles: 24, bytes: bytes * 2, lights: 2 },
      },
    }) as unknown as BakedPlaceVersionResult;
    const old = version('old', 100).manifest;
    const next = keepOtherParts(version('new', 40), old, ['a']);
    expect(next.zones.map((z) => z.sha256)).toEqual(['new-a', 'old-b']);
    expect(next.manifest.zones.map((z) => z.sha256)).toEqual(['new-a', 'old-b']);
    expect(next.manifest.lights).toEqual([{ zone: 'a', tag: 'new' }, { zone: 'b', tag: 'old' }]);
    expect(next.manifest.materials).toEqual({ a: { m: { tag: 'new' } }, b: { m: { tag: 'old' } } });
    expect(next.manifest.cost).toEqual({ draws: 2, triangles: 24, bytes: 140, lights: 2 });
    const missing = version('new', 40);
    missing.zones.pop();
    expect(() => keepOtherParts(missing, old, ['a'])).toThrow(/list of parts/);
  });

  it('enforces locks on rebuild, build-all, and preserves locks across versions via routes', async () => {
    const { root, placeId } = await setupDetailPlace();
    const app = Fastify();
    const resolveProjectRoot = async (projectId?: string) => {
      if (projectId !== 'proj_rb') return { projectRoot: root, project: null };
      return { projectRoot: root, project: await ProjectService.loadProject(root) };
    };
    registerBuiltPlaceRoutes(app, {
      resolveProjectRoot,
      buildDetail: vi.fn(),
      rebuildPart: vi.fn(),
    });

    // Lock zoneA
    const lockRes = await app.inject({
      method: 'PATCH',
      url: `/api/projects/proj_rb/built-places/${placeId}`,
      payload: { locked: ['zoneA'] },
    });
    expect(lockRes.statusCode).toBe(200);
    expect(lockRes.json().place.locked).toEqual(['zoneA']);

    // Rebuild locked zoneA -> 409
    const rbLocked = await app.inject({
      method: 'POST',
      url: `/api/projects/proj_rb/built-places/${placeId}/parts/zoneA/rebuild`,
      payload: { ask: 'change it' },
    });
    expect(rbLocked.statusCode).toBe(409);
    expect(rbLocked.json().error).toContain('locked');

    // Non-codex engine refused
    const badEngine = await app.inject({
      method: 'POST',
      url: `/api/projects/proj_rb/built-places/${placeId}/build`,
      payload: { engine: 'claude-cli' },
    });
    expect(badEngine.statusCode).toBe(400);
    expect(badEngine.json().error).toBe('Building detail needs Codex.');

    // Build-all while locked -> 409 "Unlock 1 part first."
    const buildLocked = await app.inject({
      method: 'POST',
      url: `/api/projects/proj_rb/built-places/${placeId}/build`,
      payload: {},
    });
    expect(buildLocked.statusCode).toBe(409);
    expect(buildLocked.json().error).toBe('Unlock 1 part first.');

    // Locks survive a new version
    const proj = await ProjectService.loadProject(root);
    const saved2 = await saveBuiltPlace(proj, {
      placeId,
      name: 'Yard',
      source: sampleSource(),
      views: sampleViews(),
      kind: 'detail',
    });
    expect(saved2.place.locked).toEqual(['zoneA']);

    // Unknown part -> 404
    const unknownPart = await app.inject({
      method: 'POST',
      url: `/api/projects/proj_rb/built-places/${placeId}/parts/nope/rebuild`,
      payload: { ask: 'change it' },
    });
    expect(unknownPart.statusCode).toBe(404);

    // Empty ask -> 400
    const emptyAsk = await app.inject({
      method: 'POST',
      url: `/api/projects/proj_rb/built-places/${placeId}/parts/zoneB/rebuild`,
      payload: { ask: '   ' },
    });
    expect(emptyAsk.statusCode).toBe(400);

    await app.close();
  }, 60_000);
});
