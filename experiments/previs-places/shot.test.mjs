import { validateEnvironment } from './environment.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeShot } from './shot.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const petrolSite = JSON.parse(fs.readFileSync(path.join(__dirname, 'sites/petrol/site.json'), 'utf8'));

test('petrol trackCamera matches original smoothstep formula at 50 times to 1e-9', () => {
  const { trackCamera } = makeShot(petrolSite);
  for (let i = 0; i < 50; i += 1) {
    const t = -0.5 + (i / 49) * 9.0;
    const p = Math.min(1, Math.max(0, (t - 0.5) / 7.2));
    const expectedX = 1.7 + 12.8 * p * p * (3 - 2 * p);
    const cam = trackCamera(t);
    assert.ok(Math.abs(cam.position[0] - expectedX) < 1e-9, `pos.x mismatch at t=${t}`);
    assert.ok(Math.abs(cam.position[1] - 1.53) < 1e-9);
    assert.ok(Math.abs(cam.position[2] - 7) < 1e-9);
    assert.ok(Math.abs(cam.target[0] - expectedX) < 1e-9, `target.x mismatch at t=${t}`);
    assert.ok(Math.abs(cam.target[1] - 1.53) < 1e-9);
    assert.ok(Math.abs(cam.target[2] - (-30)) < 1e-9);
    assert.ok(Math.abs(cam.mm - 35) < 1e-9);
  }
});

test('makeShot interpolates three keys and holds before first and after last', () => {
  const site = {
    ids: ['a'],
    scouts: { main: { position: [0, 1, 2], target: [0, 0, 0], mm: 35 } },
    track: [
      { t: 1, position: [0, 0, 0], target: [0, 0, -10], mm: 24 },
      { t: 3, position: [10, 0, 0], target: [10, 0, -10], mm: 36 },
      { t: 7, position: [10, 4, 0], target: [10, 4, -20], mm: 50 },
    ],
    trackTimes: [0, 2, 5, 8],
  };
  const { trackCamera } = makeShot(site);

  // Before first
  assert.deepEqual(trackCamera(0), { position: [0, 0, 0], target: [0, 0, -10], mm: 24 });
  // Midpoint of [1, 3] -> p=0.5 -> s=0.5
  assert.deepEqual(trackCamera(2), { position: [5, 0, 0], target: [5, 0, -10], mm: 30 });
  // Midpoint of [3, 7] -> p=0.5 -> s=0.5
  assert.deepEqual(trackCamera(5), { position: [10, 2, 0], target: [10, 2, -15], mm: 43 });
  // After last
  assert.deepEqual(trackCamera(10), { position: [10, 4, 0], target: [10, 4, -20], mm: 50 });
});

test('makeShot rejects invalid sites with clear messages', () => {
  assert.throws(() => makeShot(null), /must be an object/);
  assert.throws(() => makeShot({ ...petrolSite, ids: [''] }), /non-empty string/);
  assert.throws(() => makeShot({ ...petrolSite, scouts: {} }), /at least one scout/);
  assert.throws(() => makeShot({ ...petrolSite, track: [] }), /non-empty array/);
  assert.throws(
    () => makeShot({
      ...petrolSite,
      track: [
        { t: 2, position: [0, 0, 0], target: [0, 0, -1], mm: 35 },
        { t: 2, position: [1, 0, 0], target: [0, 0, -1], mm: 35 },
      ],
    }),
    /strictly greater/
  );
  assert.throws(
    () => makeShot({
      ...petrolSite,
      scouts: { bad: { position: [0, 0, 0], target: [0, 0, 0], mm: 0 } },
    }),
    /positive finite number/
  );
  assert.throws(() => makeShot({ ...petrolSite, trackTimes: [] }), /non-empty array/);
});

test('makeShot rejects unsafe scout names and picture names that collide', () => {
  const cam = { position: [0, 1, 0], target: [0, 1, 5], mm: 35 };
  const site = { ids: [], scouts: { a: cam }, track: [{ t: 0, ...cam }], trackTimes: [0] };
  assert.ok(makeShot(site));
  assert.throws(() => makeShot({ ...site, scouts: { 'x/../../y': cam } }), /lower-case/);
  assert.throws(() => makeShot({ ...site, scouts: JSON.parse(`{"__proto__": ${JSON.stringify(cam)}}`) }), /lower-case/);
  assert.throws(() => makeShot({ ...site, trackTimes: [1.001, 1.004] }), /same picture name/);
});

test('environment numbers keep the precision of the manifest', () => {
  assert.equal(validateEnvironment({ exposure: 1.23456789 }).exposure, 1.234568);
  assert.throws(() => validateEnvironment({ sun: { from: [0, 1e-7, 0] } }), /cannot be zero/);
});
