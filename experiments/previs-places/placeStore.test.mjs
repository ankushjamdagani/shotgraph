import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  assertZoneId,
  BUDGET,
  checkBudget,
  commitBakedFiles,
  computeZoneSourceHash,
  DEFAULT_ENVIRONMENT,
  expandNodeIds,
  importPlace,
  lockZone,
  readLocks,
  readSource,
  resolveZoneGlbPath,
  sumZoneCosts,
  unlockZone,
  validateAndPrepareProposal,
  validateEnvironment,
  validatePartialBakePreconditions,
} from './placeStore.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SITE_DIR = path.join(__dirname, 'sites/petrol');

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'place-store-test-'));
}

function sampleWorld() {
  return {
    materials: {
      sharedPaint: { type: 'paint', color: '#cccccc' },
      'zoneA.oldMat': { type: 'paint', color: '#112233' },
      'zoneB.mat': { type: 'paint', color: '#445566' },
    },
    components: {
      sharedComp: { type: 'box', size: [1, 1, 1], material: 'sharedPaint' },
      'zoneA.oldComp': { type: 'box', size: [0.5, 0.5, 0.5], material: 'zoneA.oldMat' },
      oilRack: { type: 'box', size: [1, 1, 1], material: 'sharedPaint' },
    },
    nodes: [
      {
        id: 'zoneA',
        type: 'group',
        children: [
          { id: 'zoneA.part1', type: 'use', component: 'zoneA.oldComp' },
          { id: 'zoneA.part2', type: 'use', component: 'sharedComp' },
        ],
      },
      {
        id: 'zoneB',
        type: 'group',
        children: [
          { id: 'zoneB.part1', type: 'box', size: [1, 1, 1], material: 'zoneB.mat' },
        ],
      },
      {
        type: 'use',
        component: 'oilRack',
      },
      {
        type: 'use',
        component: 'oilRack',
      },
      {
        type: 'group',
        children: [],
      },
    ],
  };
}

test('assertZoneId rejects every bad id form and resolveZoneGlbPath stays inside zones/', (t) => {
  const tmp = makeTempDir();
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const badIds = [
    '',
    ' ',
    '.leadingDot',
    '-leadingDash',
    'trailingDot.',
    'has..dots',
    'has/slash',
    'has\\backslash',
    '__proto__',
    'constructor',
    'Constructor',
    'prototype',
    'a'.repeat(65),
  ];
  for (const id of badIds) {
    assert.throws(() => assertZoneId(id), `Expected rejection for "${id}"`);
    assert.throws(() => resolveZoneGlbPath(tmp, id), `Expected path rejection for "${id}"`);
  }

  assert.equal(assertZoneId('shop.1-a_b'), 'shop.1-a_b');
  const resolved = resolveZoneGlbPath(tmp, 'shop.1');
  assert.equal(resolved, path.resolve(tmp, 'zones', 'shop.1.glb'));
});

test('readSource rejects case-insensitive duplicate zone ids', (t) => {
  const tmp = makeTempDir();
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const placeDir = path.join(tmp, 'place');
  fs.mkdirSync(placeDir, { recursive: true });
  fs.writeFileSync(
    path.join(placeDir, 'source.json'),
    JSON.stringify({
      nodes: [
        { id: 'Shop', type: 'group', children: [] },
        { id: 'shop', type: 'group', children: [] },
      ],
    })
  );
  assert.throws(() => readSource(placeDir), /case-insensitive/);
});

test('importPlace avoids nested ids when generating ids and fails if exists', (t) => {
  const tmp = makeTempDir();
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const world = sampleWorld();
  // Put a nested id that collides with oilRack.1 (and case-insensitive OilRack.2)
  world.nodes[0].children.push({ id: 'oilRack.1', type: 'box', size: [1, 1, 1] });
  world.nodes[0].children.push({ id: 'OilRack.2', type: 'box', size: [1, 1, 1] });

  const worldPath = path.join(tmp, 'world.json');
  fs.writeFileSync(worldPath, JSON.stringify(world));
  const placeDir = path.join(tmp, 'place');

  const res = importPlace(worldPath, placeDir, SITE_DIR);
  assert.deepEqual(res.zones, ['zoneA', 'zoneB', 'oilRack.3', 'oilRack.4', 'group.1']);
  assert.deepEqual(readLocks(placeDir), { locked: [] });
  assert.ok(fs.existsSync(path.join(placeDir, 'site.json')));
  assert.ok(fs.existsSync(path.join(placeDir, 'brief.md')));

  assert.throws(() => importPlace(worldPath, placeDir, SITE_DIR), /already exists/);
});

test('lockZone and unlockZone manage sorted locks and reject unknown zones', (t) => {
  const tmp = makeTempDir();
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const worldPath = path.join(tmp, 'world.json');
  fs.writeFileSync(worldPath, JSON.stringify(sampleWorld()));
  const placeDir = path.join(tmp, 'place');
  importPlace(worldPath, placeDir, SITE_DIR);

  lockZone(placeDir, 'zoneB');
  lockZone(placeDir, 'zoneA');
  assert.deepEqual(readLocks(placeDir), { locked: ['zoneA', 'zoneB'] });

  unlockZone(placeDir, 'zoneA');
  assert.deepEqual(readLocks(placeDir), { locked: ['zoneB'] });

  assert.throws(() => lockZone(placeDir, 'nope'), /Unknown zone/);
  assert.throws(() => unlockZone(placeDir, 'nope'), /Unknown zone/);
});

test('computeZoneSourceHash depends only on reachable materials and components', () => {
  const doc1 = sampleWorld();
  const doc2 = structuredClone(doc1);
  doc2.materials['zoneB.mat'].color = '#999999';
  assert.equal(computeZoneSourceHash(doc1, 'zoneA'), computeZoneSourceHash(doc2, 'zoneA'));

  const doc3 = structuredClone(doc1);
  doc3.materials['zoneA.oldMat'].color = '#000000';
  assert.notEqual(computeZoneSourceHash(doc1, 'zoneA'), computeZoneSourceHash(doc3, 'zoneA'));
});

test('expandNodeIds enforces finite whole repeat counts and 200,000 limit', () => {
  const doc = {
    components: {
      unit: {
        type: 'group',
        children: [{ id: 'inner', type: 'box', size: [1, 1, 1] }],
      },
    },
    nodes: [
      {
        id: 'z',
        type: 'group',
        children: [
          { type: 'use', component: 'unit', repeat: { count: 2, step: [1, 0, 0] } },
        ],
      },
    ],
  };
  assert.deepEqual(expandNodeIds(doc), ['z', 'inner', 'inner']);

  // Non-integer / negative / non-finite counts
  for (const bad of [-1, 1.5, NaN, Infinity]) {
    assert.throws(
      () => expandNodeIds({ nodes: [{ id: 'z', type: 'box', size: [1, 1, 1], repeat: { count: bad } }] }),
      /finite whole number/
    );
  }

  // Huge single repeat
  assert.throws(
    () => expandNodeIds({ nodes: [{ id: 'z', type: 'box', size: [1, 1, 1], repeat: { count: 1e9 } }] }),
    /exceeded maximum 200000/
  );

  // Nested repeats exceeding 200,000
  assert.throws(
    () => expandNodeIds({
      nodes: [{
        id: 'z',
        type: 'group',
        repeat: [{ count: 500 }, { count: 500 }],
      }],
    }),
    /exceeded maximum 200000/
  );
});

test('validateAndPrepareProposal enforces all proposal rules including prefixed material used by another zone', (t) => {
  const tmp = makeTempDir();
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const world = sampleWorld();
  // zoneB uses a material whose name happens to start with "zoneA."
  world.materials['zoneA.sharedByB'] = { type: 'paint', color: '#778899' };
  world.nodes[1].children.push({ id: 'zoneB.part2', type: 'box', size: [1, 1, 1], material: 'zoneA.sharedByB' });

  const worldPath = path.join(tmp, 'world.json');
  fs.writeFileSync(worldPath, JSON.stringify(world));
  const placeDir = path.join(tmp, 'place');
  importPlace(worldPath, placeDir, SITE_DIR);

  const writeProp = (obj) => {
    const p = path.join(tmp, 'proposal.json');
    fs.writeFileSync(p, JSON.stringify(obj));
    return p;
  };

  // Locked zone
  lockZone(placeDir, 'zoneA');
  assert.throws(
    () => validateAndPrepareProposal(placeDir, writeProp({
      zone: 'zoneA',
      node: { id: 'zoneA', type: 'group', children: [] },
    })),
    /locked/
  );
  unlockZone(placeDir, 'zoneA');

  // Unknown zone
  assert.throws(
    () => validateAndPrepareProposal(placeDir, writeProp({
      zone: 'missing',
      node: { id: 'missing', type: 'group', children: [] },
    })),
    /Unknown zone/
  );

  // node.id mismatch
  assert.throws(
    () => validateAndPrepareProposal(placeDir, writeProp({
      zone: 'zoneA',
      node: { id: 'zoneB', type: 'group', children: [] },
    })),
    /differs from zone/
  );

  // Unexpected top-level key
  assert.throws(
    () => validateAndPrepareProposal(placeDir, writeProp({
      zone: 'zoneA',
      node: { id: 'zoneA', type: 'group', children: [] },
      extra: 1,
    })),
    /Unexpected top-level key/
  );

  // Bad material prefix
  assert.throws(
    () => validateAndPrepareProposal(placeDir, writeProp({
      zone: 'zoneA',
      node: { id: 'zoneA', type: 'group', children: [] },
      materials: { sharedPaint: { type: 'paint', color: '#000000' } },
    })),
    /must start with "zoneA\."/
  );

  // Prefixed material used by another zone
  assert.throws(
    () => validateAndPrepareProposal(placeDir, writeProp({
      zone: 'zoneA',
      node: {
        id: 'zoneA',
        type: 'group',
        children: [
          { id: 'zoneA.part1', type: 'box', size: [1, 1, 1] },
          { id: 'zoneA.part2', type: 'box', size: [1, 1, 1] },
        ],
      },
      materials: { 'zoneA.sharedByB': { type: 'paint', color: '#000000' } },
    })),
    /used by another zone/
  );

  // Bad component prefix
  assert.throws(
    () => validateAndPrepareProposal(placeDir, writeProp({
      zone: 'zoneA',
      node: { id: 'zoneA', type: 'group', children: [] },
      components: { badComp: { type: 'box', size: [1, 1, 1] } },
    })),
    /must start with "zoneA\."/
  );

  // Missing existing id
  assert.throws(
    () => validateAndPrepareProposal(placeDir, writeProp({
      zone: 'zoneA',
      node: { id: 'zoneA', type: 'group', children: [{ id: 'zoneA.part1', type: 'box', size: [1, 1, 1] }] },
    })),
    /removes existing id/
  );

  // Duplicate id across place (case-insensitive)
  assert.throws(
    () => validateAndPrepareProposal(placeDir, writeProp({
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
    })),
    /Duplicate id/
  );

  // File > 1 MB
  const bigPath = path.join(tmp, 'big.json');
  fs.writeFileSync(bigPath, ' '.repeat(1024 * 1024 + 10));
  assert.throws(() => validateAndPrepareProposal(placeDir, bigPath), /1 MB/);

  // Valid proposal removes unused zoneA.oldMat and zoneA.oldComp
  const validProp = writeProp({
    zone: 'zoneA',
    materials: { 'zoneA.newMat': { type: 'paint', color: '#abcdef' } },
    components: { 'zoneA.newComp': { type: 'box', size: [2, 2, 2], material: 'zoneA.newMat' } },
    node: {
      id: 'zoneA',
      type: 'group',
      children: [
        { id: 'zoneA.part1', type: 'use', component: 'zoneA.newComp' },
        { id: 'zoneA.part2', type: 'use', component: 'sharedComp' },
      ],
    },
  });
  const prepared = validateAndPrepareProposal(placeDir, validProp);
  assert.equal(prepared.zone, 'zoneA');
  assert.equal(prepared.nextSource.materials['zoneA.oldMat'], undefined);
  assert.equal(prepared.nextSource.components['zoneA.oldComp'], undefined);
  assert.ok(prepared.nextSource.materials['zoneA.newMat']);
  assert.ok(prepared.nextSource.components['zoneA.newComp']);
});

test('validatePartialBakePreconditions rejects changed seed, zone order, environment, or siteHash', () => {
  const sourceDoc = {
    seed: 1,
    nodes: [
      { id: 'a', type: 'group', children: [] },
      { id: 'b', type: 'group', children: [] },
    ],
  };
  const hashA = computeZoneSourceHash(sourceDoc, 'a');
  const hashB = computeZoneSourceHash(sourceDoc, 'b');
  const manifest = {
    seed: 1,
    siteHash: 'site-1',
    environment: DEFAULT_ENVIRONMENT,
    zones: [
      { id: 'a', sourceHash: hashA },
      { id: 'b', sourceHash: hashB },
    ],
  };

  // Valid
  validatePartialBakePreconditions(sourceDoc, manifest, ['a'], 'site-1');

  // Changed seed
  assert.throws(
    () => validatePartialBakePreconditions({ ...sourceDoc, seed: 2 }, manifest, ['a'], 'site-1'),
    /matching seed/
  );

  // Changed zone order
  assert.throws(
    () => validatePartialBakePreconditions(
      { ...sourceDoc, nodes: [sourceDoc.nodes[1], sourceDoc.nodes[0]] },
      manifest,
      ['a'],
      'site-1'
    ),
    /same order/
  );

  // Changed environment
  assert.throws(
    () => validatePartialBakePreconditions(
      { ...sourceDoc, environment: { exposure: 2.0 } },
      manifest,
      ['a'],
      'site-1'
    ),
    /environment changed/
  );

  // Changed site.json hash
  assert.throws(
    () => validatePartialBakePreconditions(sourceDoc, manifest, ['a'], 'site-2'),
    /site\.json changed/
  );
});

test('validateEnvironment applies defaults, checks limits, and rejects unknown keys with path', () => {
  assert.deepEqual(validateEnvironment(undefined), DEFAULT_ENVIRONMENT);
  assert.deepEqual(validateEnvironment({}), DEFAULT_ENVIRONMENT);

  assert.throws(() => validateEnvironment({ bogus: 1 }), /environment\.bogus: unknown key/);
  assert.throws(() => validateEnvironment({ sun: { bogus: 1 } }), /environment\.sun\.bogus: unknown key/);
  assert.throws(() => validateEnvironment({ sky: [[0, '#000000']] }), /2 and 8 stops/);
  assert.throws(() => validateEnvironment({ sky: [[0.1, '#000000'], [1, '#ffffff']] }), /start at 0 and end at 1/);
  assert.throws(() => validateEnvironment({ sky: [[0, '#000000'], [0.5, '#111111'], [0.5, '#222222'], [1, '#ffffff']] }), /strictly rising/);
  assert.throws(() => validateEnvironment({ skyLight: 3.1 }), /between 0 and 3/);
  assert.throws(() => validateEnvironment({ ambient: { intensity: 5.1 } }), /between 0 and 5/);
  assert.throws(() => validateEnvironment({ sun: { intensity: 12.1 } }), /between 0 and 12/);
  assert.throws(() => validateEnvironment({ sun: { size: 4 } }), /between 5 and 200/);
  assert.throws(() => validateEnvironment({ exposure: 0.1 }), /between 0\.2 and 4/);
  assert.throws(() => validateEnvironment({ fog: { near: 100, far: 50 } }), /less than far/);
});

test('commitBakedFiles restores previous files after a failed write', (t) => {
  const tmp = makeTempDir();
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const placeDir = path.join(tmp, 'place');
  fs.mkdirSync(path.join(placeDir, 'zones'), { recursive: true });
  const glbPath = path.join(placeDir, 'zones', 'a.glb');
  const manifestPath = path.join(placeDir, 'manifest.json');
  const sourcePath = path.join(placeDir, 'source.json');

  fs.writeFileSync(glbPath, Buffer.from('old-glb'));
  fs.writeFileSync(manifestPath, 'old-manifest');
  fs.writeFileSync(sourcePath, 'old-source');

  assert.throws(
    () => commitBakedFiles({
      placeDir,
      glbWrites: [{ zoneId: 'a', buffer: Buffer.from('new-glb') }],
      manifestContent: 'new-manifest',
      sourceContent: 'new-source',
      injectFailure: (phase, label) => {
        if (phase === 'rename' && label === 'manifest.json') {
          throw new Error('simulated rename failure');
        }
      },
    }),
    /simulated rename failure/
  );

  assert.equal(fs.readFileSync(glbPath, 'utf8'), 'old-glb');
  assert.equal(fs.readFileSync(manifestPath, 'utf8'), 'old-manifest');
  assert.equal(fs.readFileSync(sourcePath, 'utf8'), 'old-source');
});

test('checkBudget handles under, at, over, already-over-falling, and already-over-rising', () => {
  // Under limit
  assert.deepEqual(
    checkBudget({ draws: 1000, triangles: 500000, bytes: 10000000, lights: 20 }),
    { ok: true, violations: [] }
  );

  // Exactly at limit
  assert.deepEqual(
    checkBudget({ ...BUDGET }),
    { ok: true, violations: [] }
  );

  // Over limit
  const over = checkBudget(
    { draws: 2100, triangles: 2500001, bytes: 40000000, lights: 32 },
    { draws: 790, triangles: 2500000, bytes: 40000000, lights: 32 },
    {
      zoneId: 'surroundings',
      oldZoneCost: { draws: 90, triangles: 100, bytes: 100, lights: 0 },
      newZoneCost: { draws: 1400, triangles: 101, bytes: 100, lights: 0 },
    }
  );
  assert.equal(over.ok, false);
  assert.equal(over.violations.length, 2);
  assert.match(over.violations[0], /draws 2100 of 1500 \(surroundings 1400, was 90\)/);
  assert.match(over.violations[1], /triangles 2500001 of 2500000/);

  // Already over and falling (or equal): allowed
  const falling = checkBudget(
    { draws: 1800, triangles: 1000, bytes: 1000, lights: 10 },
    { draws: 1900, triangles: 1000, bytes: 1000, lights: 10 },
    {
      zoneId: 'surroundings',
      oldZoneCost: { draws: 500, triangles: 100, bytes: 100, lights: 0 },
      newZoneCost: { draws: 400, triangles: 100, bytes: 100, lights: 0 },
    }
  );
  assert.deepEqual(falling, { ok: true, violations: [] });

  // Already over and rising: refused
  const rising = checkBudget(
    { draws: 1950, triangles: 1000, bytes: 1000, lights: 10 },
    { draws: 1900, triangles: 1000, bytes: 1000, lights: 10 },
    {
      zoneId: 'surroundings',
      oldZoneCost: { draws: 400, triangles: 100, bytes: 100, lights: 0 },
      newZoneCost: { draws: 450, triangles: 100, bytes: 100, lights: 0 },
    }
  );
  assert.equal(rising.ok, false);
  assert.match(rising.violations[0], /draws 1950 of 1500 \(surroundings 450, was 400\)/);
});

test('sumZoneCosts rejects manifest without complete finite costs and sums from zones', () => {
  assert.throws(
    () => sumZoneCosts({ zones: [{ id: 'a' }] }),
    /full bake/
  );
  assert.throws(
    () => sumZoneCosts({ zones: [{ id: 'a', cost: { draws: 1, triangles: NaN, bytes: 10, lights: 0 } }] }),
    /full bake/
  );

  // Ignores stale manifest.cost and sums directly from zones
  const total = sumZoneCosts({
    cost: { draws: 9999, triangles: 9999, bytes: 9999, lights: 9999 },
    zones: [
      { id: 'a', cost: { draws: 10, triangles: 100, bytes: 1000, lights: 1 } },
      { id: 'b', cost: { draws: 5, triangles: 50, bytes: 500, lights: 2 } },
    ],
  });
  assert.deepEqual(total, { draws: 15, triangles: 150, bytes: 1500, lights: 3 });
});
