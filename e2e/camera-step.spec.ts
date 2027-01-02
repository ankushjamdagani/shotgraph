import fs from 'node:fs/promises';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import type { APIRequestContext, Page } from '@playwright/test';
import { cameraOf } from './cameras';
import { test, expect, createAsset, writeScriptScenes } from './fixtures';
import { aliceWalks, fakeLanguageModel } from './languageModel';
import { openShot, switchTheme, openWarnings } from './steps';

// Cameras in a set are planned by the language model.
let model: Awaited<ReturnType<typeof fakeLanguageModel>>;
test.beforeAll(async ({ ports }) => { model = await fakeLanguageModel(ports.language, (prompt) => prompt.includes('Alice drives the car') ? aliceDrives : prompt.includes('The attached sketch')
  ? { ...aliceWalks, sketchedCamera: [{ at: 0, position: [-2, 1.5, 5], target: [0, 1, 1] }] } : aliceWalks); });
test.afterAll(() => model.close());

/** Alice drives through the yard, filmed from the dashboard. */
const along = (x: number, y: number, z: number) => ({ position: [x, y, z - 3], motion: [{ at: 0, position: [x, y, z - 3] }, { at: 1, position: [x, y, z] }] });
const aliceDrives = {
  objects: [
    { name: 'Car', kind: 'vehicle', shape: 'box', color: '#101010', size: [1.8, 1.5, 4.4], facingDeg: 0, ...along(0, 0.75, 0) },
    { name: 'Alice', kind: 'actor', shape: 'cylinder', color: '#75869b', size: [0.5, 1.7, 0.36], stance: 'sit', facingDeg: 0, attachedTo: 'Car', ...along(-0.35, 0.95, 0) },
  ],
  camera: { subjects: ['Car', 'Alice'], angle: 'eye', side: 'front', mount: 'interior' },
  needsFromSet: [],
};

const view = (position: number[], target = [0, 1, 0]) => ({ position, target, mm: 35 });
const YARD = {
  seed: 1,
  materials: { ground: { type: 'concrete', color: '#4c525e' }, brick: { type: 'paint', color: '#b4532a' } },
  nodes: [
    { id: 'ground', type: 'box', size: [14, 0.2, 14], at: [0, -0.1, 0], material: 'ground' },
    { id: 'tower', type: 'box', size: [1.6, 2, 1.6], at: [3, 1, -2], material: 'brick' },
  ],
};
const VIEWS = {
  ids: ['ground', 'tower'],
  scouts: { 'shot-1': view([0, 2.5, 9]), high: view([6, 9, 8]) },
  track: [{ t: 0, ...view([0, 2.5, 9]) }, { t: 4, ...view([2, 2.5, 9]) }],
  trackTimes: [0],
};

/** A scene with three shots in one place, which has a 3D set if asked for. */
async function film(page: Page, request: APIRequestContext, project: any, withSet = true) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/monitoring', (route) => route.fulfill({ json: { services: [] } }));
  const base = `/api/projects/${project.id}`;
  const load = async () => (await request.get(base)).json();
  const yard = await createAsset(request, base, { name: 'Yard', category: 'environment' });
  await createAsset(request, base, { name: 'Alice', category: 'character' });
  const script = Object.values((await load()).nodes).find((node: any) => node.stage === 'script') as any;
  const { sc_yard: scene } = await writeScriptScenes(request, base, script.id, [{ id: 'sc_yard', name: 'Alice crosses the yard.', locationId: yard.id }]);
  const plan = (id: string, label: string) => ({ id, label, shotType: 'WS', action: `Alice walks. ${label}.`, notes: '', duration: 4, locationId: yard.id });
  const planned = await request.patch(`${base}/nodes/${scene.id}`, { data: { shotList: [plan('one', 'Across'), plan('two', 'Closer'), plan('three', 'Away')] } });
  expect(planned.ok(), await planned.text()).toBeTruthy();
  const { node: previs } = await (await request.post(`${base}/nodes`, { data: { stage: 'previs', parentId: scene.id, planId: 'one' } })).json();
  await request.patch(`${base}/nodes/${previs.id}`, { data: { modelEngine: 'ollama' } });
  if (withSet) {
    const started = await request.post(`${base}/built-places`, { data: { name: 'Yard', views: VIEWS, assetIds: [yard.id], source: YARD } });
    expect(started.status(), await started.text()).toBe(202);
    const { job } = await started.json();
    await expect.poll(async () => {
      const body = await (await request.get(`${base}/jobs`)).json();
      const found = (body.jobs ?? body).find((entry: any) => entry.jobId === job.id);
      return found?.error ?? found?.status;
    }, { timeout: 60_000 }).toBe('complete');
    const now = await load();
    const placeId = now.assets[yard.id].builtPlaceId;
    const shot = (id: string) => ({ id, why: 'Wide', camera: [{ t: 0, position: [0, 2.2, 8], target: [0.5, 1, 0], mm: 35 }], marks: [{ name: 'Alice', keys: [{ t: 0, position: [-1, 0, 1] }] }] });
    await fs.writeFile(path.join(project.projectRoot, 'assets', 'places', placeId, 'versions', now.builtPlaces[placeId].versionId, 'plan.json.gz'), gzipSync(JSON.stringify({
      input: { places: [{ name: 'Yard' }], scenes: [{ slugline: 'EXT. YARD - DAY', shots: ['one', 'two', 'three'].map((id) => ({ id })) }] },
      plan: { name: 'Yard', period: 'modern', summary: 'A yard.', area: { min: [-7, -7], max: [7, 7] }, objects: [{ id: 'tower', what: 'brick tower', center: [3, 1, -2], size: [1.6, 2, 1.6], turn: 0, solid: true, part: 'tower' }], small: [], light: 'daylight', performers: [{ name: 'Alice', height: 1.7 }], shots: ['one', 'two', 'three'].map(shot) },
    })));
    const file = path.join(project.projectRoot, '.studio', 'project.json');
    const json = JSON.parse(await fs.readFile(file, 'utf8'));
    json.builtPlaces[placeId].versions[0].kind = 'plan';
    await fs.writeFile(file, JSON.stringify(json, null, 2));
  }
  const room = page.getByRole('region', { name: 'Shot room' });
  const shotOf = async (id: string) => (await load()).nodes[previs.id].previsShots?.[id];
  const tab = (name: string) => room.getByRole('tab', { name, exact: true });
  const dial = (name: string) => room.getByRole('group', { name: 'Camera controls' }).getByRole('button', { name, exact: true }).click();
  const loaded = () => expect(room.getByRole('status', { name: 'Loading 3D set…' })).toHaveCount(0, { timeout: 20_000 });
  await page.goto(`/?projectId=${project.id}&workspace=linear`);
  return { base, load, previs, scene, room, shotOf, tab, dial, loaded };
}

const shoot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(`${name}.png`) });

test('opening Camera sets it up once, and passing by sets nothing up', async ({ page, request, project }) => {
  test.slow();
  const { room, shotOf, tab, loaded } = await film(page, request, project);
  await openShot(page, 5, 1);
  await tab('Camera').click();
  await expect(room.getByRole('group', { name: 'Camera controls' })).toBeVisible({ timeout: 30_000 });
  await loaded();
  expect((await shotOf('one')).cameras).toHaveLength(1);
  expect(cameraOf(await shotOf('one'))).toMatchObject({ number: 1, stagedIn: {} });

  // The next shot is only looked at on the way past.
  await room.getByRole('button', { name: /shot menu$/ }).click();
  await page.getByRole('menuitem', { name: 'Next shot' }).click();
  await expect(room.getByRole('heading', { name: 'No camera yet' })).toBeVisible();
  await page.waitForTimeout(1500);
  expect((await shotOf('two'))?.cameras ?? []).toHaveLength(0);
  await shoot(page, 'passing-by');
  await tab('Camera').click();
  await expect(room.getByRole('group', { name: 'Camera controls' })).toBeVisible({ timeout: 30_000 });
  expect((await shotOf('two')).cameras).toHaveLength(1);
});

test('the dials change the camera, and approving it goes to the frame', async ({ page, request, project }) => {
  test.slow();
  const { room, shotOf, tab, dial, loaded } = await film(page, request, project);
  const saved = async () => cameraOf(await shotOf('one'));
  await openShot(page, 5, 1);
  await tab('Camera').click();
  await expect(room.getByRole('group', { name: 'Camera controls' })).toBeVisible({ timeout: 30_000 });
  await loaded();

  await room.getByRole('group', { name: 'How close' }).getByRole('button', { name: 'Medium', exact: true }).click();
  await expect.poll(async () => (await saved()).camera.shotType).toBe('medium_shot');
  for (const [width, height] of [[1100, 760], [1440, 900], [1920, 1080]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(400);
    await shoot(page, `close-${width}`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });

  await dial('How high');
  const high = room.getByRole('slider', { name: 'How high' });
  await high.focus();
  const before = await high.getAttribute('aria-valuetext');
  await page.keyboard.press('ArrowRight');
  await expect(high).not.toHaveAttribute('aria-valuetext', before!);
  await shoot(page, 'high');
  await dial('Which side');
  await shoot(page, 'side');
  await dial('Movement');
  await room.getByRole('button', { name: 'Push in', exact: true }).click();
  await room.getByRole('button', { name: 'A lot', exact: true }).click();
  await expect.poll(async () => (await saved()).camera.cameraMovement).toBe('push_in');
  await shoot(page, 'move');
  await dial('People');
  await shoot(page, 'people');

  // A camera in the ground cannot be approved, and there is one press to get it out.
  await room.getByRole('button', { name: 'More for this camera' }).click();
  await page.getByRole('menuitem', { name: 'Fine control' }).click();
  await room.getByRole('group', { name: 'Exact numbers' }).getByRole('spinbutton', { name: 'Height (m)' }).fill('-5');
  await expect(room.getByRole('spinbutton', { name: 'Height (m)' })).toHaveValue('-5');
  await expect(room.getByRole('alert').filter({ hasText: 'The camera is under the ground' })).toBeVisible();
  await expect(room.getByRole('button', { name: 'Approve, go to the frame' })).toBeDisabled();
  await shoot(page, 'blocked');
  await room.getByRole('button', { name: 'Show how to fix it' }).click();
  await page.waitForTimeout(300);
  await shoot(page, 'warnings');
  await (await openWarnings(room)).getByRole('button', { name: 'Move it out' }).click();
  await expect(room.getByRole('alert')).toHaveCount(0);
  await expect.poll(async () => Boolean((await saved()).camera.path)).toBe(true);
  await room.getByRole('button', { name: 'Done', exact: true }).click();
  await dial('Light');
  await room.getByRole('button', { name: 'Only this shot', exact: true }).click();
  await room.getByRole('group', { name: 'Light' }).getByRole('button', { name: 'Night', exact: true }).click();
  await expect.poll(async () => (await saved()).lightRig?.key?.source).toBe('moon');
  await shoot(page, 'light');

  await room.getByRole('button', { name: 'Approve, go to the frame' }).click();
  await expect(tab('Frame')).toHaveAttribute('aria-selected', 'true', { timeout: 40_000 });
  expect((await saved()).approvedRehearsal.frames.startUrl).toBeTruthy();
  await tab('Camera').click();
  await expect(room.getByRole('button', { name: 'Go to the frame' })).toBeVisible();
  await room.getByRole('button', { name: 'More for this camera' }).click();
  await page.getByRole('menuitem', { name: 'Take back approval' }).click();
  await expect(room.getByRole('button', { name: 'Approve, go to the frame' })).toBeVisible();
  await expect.poll(async () => (await shotOf('one')).approved).toBeUndefined();
});

test('a move is recorded in the picture, and two cameras are compared', async ({ page, request, project }) => {
  test.slow();
  const { room, shotOf, tab, dial, loaded } = await film(page, request, project);
  await openShot(page, 5, 1);
  await tab('Camera').click();
  await expect(room.getByRole('group', { name: 'Camera controls' })).toBeVisible({ timeout: 30_000 });
  await loaded();
  await dial('Movement');
  await room.getByRole('button', { name: 'Record a move' }).click();
  await expect(room.getByRole('status').filter({ hasText: 'Recording' })).toBeVisible();
  await page.keyboard.down('ArrowUp');
  await page.waitForTimeout(900);
  await shoot(page, 'recording');
  await page.keyboard.up('ArrowUp');
  await room.getByRole('button', { name: 'Stop and keep it' }).click();
  await expect(room.getByRole('button', { name: 'Record again' })).toBeVisible();
  await expect.poll(async () => cameraOf(await shotOf('one')).camera.path?.keys.length ?? 0).toBeGreaterThan(1);
  await shoot(page, 'recorded');

  await room.getByRole('button', { name: 'More for this camera' }).click();
  await page.getByRole('menuitem', { name: 'Try another camera' }).click();
  await expect(room.getByRole('group', { name: 'Cameras of this shot' })).toContainText('Camera 2 of 2');
  await dial('Compare');
  await expect(room.getByRole('group', { name: 'Camera 2 next to' }).getByRole('button', { name: 'Camera 1' })).toHaveAttribute('aria-pressed', 'true');
  await loaded();
  await shoot(page, 'compare');
  await room.getByRole('button', { name: 'More for this camera' }).click();
  await page.getByRole('menuitem', { name: 'Fine control' }).click();
  await expect(room.getByRole('heading', { name: 'Fine control' })).toBeVisible();
  await shoot(page, 'fine');
  await room.getByRole('button', { name: 'Done', exact: true }).click();
  await room.getByRole('button', { name: 'Stop comparing' }).click();
  await room.getByRole('button', { name: 'Previous camera' }).click();
  await expect(room.getByRole('group', { name: 'Cameras of this shot' })).toContainText('Camera 1 of 2');
});

test('without a 3D set the step says so, and a shot can go on without a camera', async ({ page, request, project }) => {
  const { room, load, scene, tab } = await film(page, request, project, false);
  await switchTheme(page);
  await openShot(page, 5, 1);
  await tab('Camera').click();
  await expect(room.getByRole('heading', { name: 'Yard has no 3D set yet' })).toBeVisible();
  await expect(room.getByRole('button', { name: /^Make the 3D set of Yard/ })).toBeVisible();
  await shoot(page, 'no-set-light');
  await room.getByRole('button', { name: 'Set it up myself' }).click();
  await expect(room.getByRole('group', { name: 'Camera controls' })).toBeVisible();
  await shoot(page, 'by-hand-light');
  await openShot(page, 5, 2);
  await tab('Camera').click();
  await room.getByRole('button', { name: 'No camera needed' }).click();
  await expect.poll(async () => (await load()).nodes[scene.id].shotList[1].noCamera).toBe(true);
  // The shot goes on to its frame by itself.
  await expect(tab('Frame')).toHaveAttribute('aria-selected', 'true');
  await tab('Camera').click();
  await expect(room.getByRole('heading', { name: 'No camera for this shot' })).toBeVisible();
  await room.getByRole('button', { name: 'Set one up after all' }).click();
  await expect(room.getByRole('heading', { name: 'Yard has no 3D set yet' })).toBeVisible();
});

test('the whole step works with the keyboard alone', async ({ page, request, project }) => {
  test.slow();
  const { room, shotOf, tab } = await film(page, request, project);
  await openShot(page, 5, 1);
  await tab('Plan').focus();
  await page.keyboard.press('Tab');
  await expect(tab('Camera')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(room.getByRole('group', { name: 'Camera controls' })).toBeVisible({ timeout: 30_000 });
  /** Goes on with Tab until the control has the focus, as somebody without a mouse does. */
  const tabTo = async (name: string, role: 'button' | 'slider' = 'button') => {
    const target = room.getByRole(role, { name, exact: true });
    for (let step = 0; step < 60; step += 1) {
      if (await target.evaluate((node) => node === document.activeElement).catch(() => false)) return;
      await page.keyboard.press('Tab');
    }
    throw new Error(`Tab never reached ${name}.`);
  };
  await tabTo('How high');
  await page.keyboard.press('Enter');
  await tabTo('How high', 'slider');
  await page.keyboard.press('ArrowRight');
  // It saves while the dial has the focus, and keeps it there.
  await page.waitForTimeout(2500);
  await expect(room.getByRole('slider', { name: 'How high' })).toBeFocused();
  await tabTo('More for this camera');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'Fine control' })).toBeFocused();
  await page.keyboard.press('Escape');
  await tabTo('Approve, go to the frame');
  await page.keyboard.press('Enter');
  await expect(tab('Frame')).toHaveAttribute('aria-selected', 'true', { timeout: 40_000 });
  expect(cameraOf(await shotOf('one')).approvedRehearsal).toBeTruthy();
});

test('on a phone every dial can be reached', async ({ page, request, project }) => {
  test.slow();
  const { room, tab, dial, loaded } = await film(page, request, project);
  await openShot(page, 5, 1);
  await tab('Camera').click();
  await expect(room.getByRole('group', { name: 'Camera controls' })).toBeVisible({ timeout: 30_000 });
  await loaded();
  await page.setViewportSize({ width: 390, height: 844 });
  for (const name of ['How close', 'Which side', 'How high', 'Movement', 'People', 'Light']) {
    await dial(name);
    await page.waitForTimeout(300);
    await shoot(page, `phone-${name.replaceAll(' ', '-').toLowerCase()}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), name).toBeLessThanOrEqual(390);
  }
  await expect(room.getByRole('button', { name: 'Approve, go to the frame' })).toBeInViewport({ ratio: 1 });
});

test('a change from another tab stays, a light stays with its camera, and Skip sets nothing up', async ({ page, request, project }) => {
  test.slow();
  const { base, load, previs, room, shotOf, tab, dial, loaded } = await film(page, request, project);
  await openShot(page, 5, 1);
  await tab('Camera').click();
  await expect(room.getByRole('group', { name: 'Camera controls' })).toBeVisible({ timeout: 30_000 });
  await loaded();

  // Another tab turns the camera to a close-up while this one only looks at it.
  const camera = cameraOf(await shotOf('one'));
  const now = await load();
  const changed = await request.patch(`${base}/nodes/${previs.id}/shots/one/cameras/${camera.id}`, {
    headers: { 'X-Project-Revision': String(now.revision) },
    data: { revision: now.revision, plannedDurationSec: 4, actionMarks: [], camera: { ...camera.camera, shotType: 'close_up' } },
  });
  expect(changed.ok(), await changed.text()).toBeTruthy();
  await expect(room.getByRole('group', { name: 'How close' }).getByRole('button', { name: 'Close-up', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(3000);
  expect(cameraOf(await shotOf('one')).camera.shotType).toBe('close_up');

  // On the map a thing or the camera can be moved without a mouse.
  await room.getByRole('button', { name: /^Camera, .* metres across/ }).first().focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await shotOf('one')).cameras[0].camera).not.toEqual({ ...camera.camera, shotType: 'close_up' });

  // A light for this shot alone is not carried to the next one, nor to the place.
  await dial('Light');
  await room.getByRole('group', { name: 'Change for' }).getByRole('button', { name: 'Only this shot' }).click();
  await room.getByRole('button', { name: 'Night', exact: true }).click();
  await expect.poll(async () => Boolean(cameraOf(await shotOf('one')).lightRig)).toBe(true);
  await shoot(page, 'light-own');
  await room.getByRole('button', { name: /shot menu$/ }).click();
  await page.getByRole('menuitem', { name: 'Next shot' }).click();
  await expect(room.getByRole('heading', { name: 'No camera yet' })).toBeVisible();
  await page.waitForTimeout(1500);
  expect((await shotOf('two'))?.cameras ?? []).toHaveLength(0);
  await tab('Camera').click();
  await expect(room.getByRole('group', { name: 'Camera controls' })).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(3000);
  expect(cameraOf(await shotOf('two')).lightRig).toBeUndefined();
  const stage = (await load()).nodes[previs.id];
  expect([stage.lightRig, ...Object.values(stage.places ?? {}).map((place: any) => place.lightRig)].filter(Boolean)).toEqual([]);
});

test('a sketch gives its framing to a new camera, only when somebody asks', async ({ page, request, project }, info) => {
  test.slow();
  const { room, shotOf, tab, loaded } = await film(page, request, project);
  await openShot(page, 5, 1);
  await tab('Camera').click();
  await expect(room.getByRole('group', { name: 'Camera controls' })).toBeVisible({ timeout: 30_000 });
  await loaded();
  await tab('Plan').click();
  const sketch = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  await room.getByLabel('Import a sketch').setInputFiles({ name: 'sketch.png', mimeType: 'image/png', buffer: sketch });
  await expect(room.getByRole('button', { name: 'Compare' })).toBeVisible();
  // A sketch alone changes nothing.
  expect((await shotOf('one')).cameras).toHaveLength(1);
  expect(model.images.flat()).toEqual([]);

  await tab('Camera').click();
  await expect(room.getByRole('group', { name: 'Camera controls' })).toBeVisible({ timeout: 30_000 });
  await room.getByRole('button', { name: 'More for this camera' }).click();
  await page.getByRole('menuitem', { name: 'Choose model for Use this framing' }).hover();
  await expect(page.getByRole('menuitem', { name: /Claude CLI/ })).toBeDisabled();
  await page.getByRole('menuitem', { name: /Codex CLI/ }).click();
  await expect(page.getByRole('menuitem')).toHaveCount(0);
  await room.getByRole('button', { name: 'More for this camera' }).click();
  await expect(page.getByRole('menuitem', { name: /^Use this framing/ })).toBeEnabled();
  await page.screenshot({ path: info.outputPath('use-this-framing.png') });
  await page.getByRole('menuitem', { name: /^Use this framing/ }).click();
  await expect(tab('Camera')).toHaveAttribute('aria-selected', 'true');
  await expect.poll(async () => (await shotOf('one')).cameras.map((camera: any) => Boolean(camera.making)), { timeout: 30_000 }).toEqual([false, false]);
  const [first, second] = (await shotOf('one')).cameras;
  expect((await shotOf('one')).inUse).toBe(second.id);
  expect(first.camera.path).toBeUndefined();
  expect(second.camera.path.keys[0]).toMatchObject({ position: [-2, 1.5, 5] });
  expect(model.images.flat()).toEqual([sketch.toString('base64')]);
  await loaded();
  await page.screenshot({ path: info.outputPath('framed-camera.png') });

  await page.setViewportSize({ width: 390, height: 844 });
  await room.getByRole('button', { name: 'More for this camera' }).click();
  await expect(page.getByRole('menuitem', { name: /^Use this framing/ })).toBeVisible();
  await page.screenshot({ path: info.outputPath('phone.png') });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('the view from inside a car in a set shows the driver, not the car around the camera', async ({ page, request, project }) => {
  test.slow();
  const { base, load, scene, room, shotOf, tab, loaded } = await film(page, request, project);
  const shotList = (await load()).nodes[scene.id].shotList.map((plan: any) => plan.id === 'one' ? { ...plan, action: 'Alice drives the car.' } : plan);
  const planned = await request.patch(`${base}/nodes/${scene.id}`, { data: { shotList } });
  expect(planned.ok(), await planned.text()).toBeTruthy();
  await page.reload();
  await openShot(page, 5, 1);
  await tab('Camera').click();
  await expect(room.getByRole('group', { name: 'Camera controls' })).toBeVisible({ timeout: 30_000 });
  await loaded();
  expect(cameraOf(await shotOf('one'))).toMatchObject({ stagedIn: {}, changes: { camera: { mount: 'interior' } } });
  await room.getByRole('button', { name: /Approve/ }).click();
  await expect.poll(async () => cameraOf(await shotOf('one')).approvedRehearsal?.frames?.startUrl, { timeout: 30_000 }).toBeTruthy();
  const file = path.join(project.projectRoot, cameraOf(await shotOf('one')).approvedRehearsal.frames.startUrl);
  await fs.copyFile(file, test.info().outputPath('still.png'));
  const seen = await page.evaluate(async (url) => {
    const picture = new Image();
    picture.src = url;
    await picture.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: 64, height: 64 }), context = canvas.getContext('2d')!;
    context.drawImage(picture, 0, 0, 64, 64);
    const { data } = context.getImageData(0, 0, 64, 64);
    const at = (x: number, y: number) => Array.from(data.slice((y * 64 + x) * 4, (y * 64 + x) * 4 + 3));
    return { corner: at(3, 3), middle: at(32, 32) };
  }, `data:image/png;base64,${(await fs.readFile(file)).toString('base64')}`);
  // The sky, which the roof of the car would hide.
  expect(Math.min(...seen.corner)).toBeGreaterThan(80);
  // Alice, who is bluer than anything behind her.
  expect(seen.middle[2]).toBeGreaterThan(seen.middle[0] * 1.3);
});

test('people get steps, the sun is moved on the map, and the panel names where a move starts and ends', async ({ page, request, project }) => {
  test.slow();
  const { load, previs, room, shotOf, tab, dial, loaded } = await film(page, request, project);
  await openShot(page, 5, 1);
  await tab('Camera').click();
  await expect(room.getByRole('group', { name: 'Camera controls' })).toBeVisible({ timeout: 30_000 });
  await loaded();

  await dial('People');
  const does = room.getByRole('group', { name: 'What Alice does' });
  await does.getByRole('button', { name: '+ Add a step' }).click();
  await expect(room.getByText('Alice, step 3 of 3')).toBeVisible();
  await room.getByRole('button', { name: 'Sits', exact: true }).click();
  await expect(does.getByRole('button', { name: /sits/i })).toHaveAttribute('aria-pressed', 'true');
  await shoot(page, 'steps');
  const alice = async () => {
    const stage = (await load()).nodes[previs.id], camera = cameraOf(await shotOf('one'));
    return JSON.stringify([camera?.changes, stage.previsBlocking, stage.places, (await shotOf('one')).changes]);
  };
  await expect.poll(alice).toContain('"sit"');

  await dial('Movement');
  await room.getByRole('button', { name: 'Push in', exact: true }).click();
  const map = room.getByRole('button', { name: /^Camera at the start/ });
  await expect(map).toBeVisible();
  await shoot(page, 'start-end');

  await dial('Light');
  await room.getByRole('button', { name: 'Only this shot', exact: true }).click();
  await room.getByRole('group', { name: 'Light' }).getByRole('button', { name: 'Night', exact: true }).click();
  await expect.poll(async () => cameraOf(await shotOf('one')).lightRig?.key?.source).toBe('moon');
  const before = cameraOf(await shotOf('one')).lightRig.sun.azimuthDeg;
  await room.getByRole('slider', { name: 'Where the moon stands' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => cameraOf(await shotOf('one')).lightRig.sun.azimuthDeg).toBe((before + 5) % 360);
  await shoot(page, 'moon');
});
