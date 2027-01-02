import fs from 'node:fs/promises';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { cameraOf } from './cameras';
import { test, expect, createAsset, writeScriptScenes } from './fixtures';
import { aliceWalks, fakeLanguageModel } from './languageModel';
import { camerasHere, cameraInUseOf } from '../server/src/domain/shotCameras';
import { previsAt, shotLayout } from '../server/src/domain/shotSet';
import { cameraControls, cameraField, cameraMore, expectNews, expectSaved, openShot, selectInScene, switchTheme } from './steps';

const walks = {
  ...aliceWalks,
  objects: aliceWalks.objects.map(person => ({ ...person, name: 'MARA' })),
  camera: { ...aliceWalks.camera, subjects: ['MARA'] },
};
let model: Awaited<ReturnType<typeof fakeLanguageModel>>;
test.beforeAll(async ({ ports }) => { model = await fakeLanguageModel(ports.language, (prompt) => prompt.includes('MARA drives the car') ? maraDrives : prompt.includes('The attached sketch')
  ? { ...walks, sketchedCamera: [{ at: 0, position: [-2, 1.5, 5], target: [0, 1, 1] }] } : walks); });
test.afterAll(() => model.close());

/** MARA drives through the yard, filmed from the dashboard. */
const along = (x: number, y: number, z: number) => ({ position: [x, y, z - 3], motion: [{ at: 0, position: [x, y, z - 3] }, { at: 1, position: [x, y, z] }] });
const maraDrives = {
  objects: [
    { name: 'Car', kind: 'vehicle', shape: 'box', color: '#101010', size: [1.8, 1.5, 4.4], facingDeg: 0, ...along(0, 0.75, 0) },
    { name: 'MARA', kind: 'actor', shape: 'cylinder', color: '#75869b', size: [0.5, 1.7, 0.36], stance: 'sit', facingDeg: 0, attachedTo: 'Car', ...along(-0.35, 0.95, 0) },
  ],
  camera: { subjects: ['Car', 'MARA'], angle: 'eye', side: 'front', mount: 'interior' },
  needsFromSet: [],
};

const view = (position: number[], target = [0, 1, 0]) => ({ position, target, mm: 35 });
const YARD = {
  seed: 1,
  materials: { ground: { type: 'concrete', color: '#4c525e' }, brick: { type: 'paint', color: '#b4532a' } },
  nodes: [
    { id: 'ground', type: 'box', size: [14, 0.2, 14], at: [0, -0.1, 0], material: 'ground' },
    { id: 'wall', type: 'box', size: [1.6, 2, 1.6], at: [3, 1, -2], material: 'brick' },
  ],
};
const VIEWS = {
  ids: ['ground', 'wall'],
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
  const mara = await createAsset(request, base, { name: 'MARA', category: 'character' });
  const script = Object.values((await load()).nodes).find((node: any) => node.stage === 'script') as any;
  const { sc_yard: scene } = await writeScriptScenes(request, base, script.id, [{ id: 'sc_yard', name: 'MARA crosses the yard.' }]);
  const plan = (id: string, label: string) => ({ id, label, subjectAssetIds: [mara.id], shotType: 'WS', action: `MARA walks. ${label}.`, notes: '', duration: 4, locationId: yard.id });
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
    const shot = (id: string) => ({ id, why: 'Wide', camera: [{ t: 0, position: [0, 2.2, 8], target: [0.5, 1, 0], mm: 35 }], marks: [{ name: 'MARA', keys: [{ t: 0, position: [-1, 0, 1] }] }] });
    await fs.writeFile(path.join(project.projectRoot, 'assets', 'places', placeId, 'versions', now.builtPlaces[placeId].versionId, 'plan.json.gz'), gzipSync(JSON.stringify({
      input: { places: [{ name: 'Yard' }], scenes: [{ slugline: 'EXT. YARD - DAY', shots: ['one', 'two', 'three'].map((id) => ({ id })) }] },
      plan: { name: 'Yard', period: 'modern', summary: 'A yard.', area: { min: [-7, -7], max: [7, 7] }, objects: [{ id: 'wall', what: 'brick wall', center: [3, 1, -2], size: [1.6, 2, 1.6], turn: 0, solid: true, part: 'wall' }], small: [], light: 'daylight', performers: [{ name: 'MARA', height: 1.7 }], shots: ['one', 'two', 'three'].map(shot) },
    })));
    const file = path.join(project.projectRoot, '.studio', 'project.json');
    const json = JSON.parse(await fs.readFile(file, 'utf8'));
    json.builtPlaces[placeId].versions[0].kind = 'plan';
    await fs.writeFile(file, JSON.stringify(json, null, 2));
  }
  const room = page.getByRole('region', { name: 'Shot room' });
  const shotOf = async (id: string) => (await load()).nodes[previs.id].previsShots?.[id];
  const tab = (name: string) => room.getByRole('tab', { name, exact: true });
  const loaded = () => expect(room.getByText('Loading 3D set…')).toHaveCount(0, { timeout: 20_000 });
  await page.goto(`/?projectId=${project.id}&workspace=linear`);
  return { base, load, previs, scene, room, shotOf, tab, yard, loaded };
}

const shoot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(`${name}.png`) });

test('opening Camera sets it up once, and passing by sets nothing up', async ({ page, request, project }) => {
  test.slow();
  const { room, shotOf, tab, loaded } = await film(page, request, project);
  await openShot(page, 5, 1);
  await tab('Camera').click();
  await cameraControls(room);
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
  await cameraControls(room);
  expect((await shotOf('two')).cameras).toHaveLength(1);
});

test('a change from another tab stays, a light stays with its camera, and Next shot sets nothing up', async ({ page, request, project }) => {
  test.slow();
  const { base, load, previs, room, shotOf, tab } = await ready(page, request, project);

  // Another tab turns the camera to a close-up while this one only looks at it.
  const camera = cameraOf(await shotOf('one'));
  const now = await load();
  const changed = await request.patch(`${base}/nodes/${previs.id}/shots/one/cameras/${camera.id}`, {
    headers: { 'X-Project-Revision': String(now.revision) },
    data: { revision: now.revision, plannedDurationSec: 4, actionMarks: [], camera: { ...camera.camera, shotType: 'close_up' } },
  });
  expect(changed.ok(), await changed.text()).toBeTruthy();
  await expect(room.locator('[data-camera-field="Shot size"]')).toContainText('Close-up');
  await page.waitForTimeout(3000);
  expect(cameraOf(await shotOf('one')).camera.shotType).toBe('close_up');

  await selectInScene(room, 'Mood');
  await (await cameraField(room, 'Counts for')).getByRole('button', { name: 'Only this shot', exact: true }).click();
  await (await cameraField(room, 'Mood')).getByRole('button', { name: 'Night', exact: true }).click();
  await expect.poll(async () => Boolean(cameraOf(await shotOf('one')).lightRig)).toBe(true);
  await shoot(page, 'light-own');
  await room.getByRole('button', { name: /shot menu$/ }).click();
  await page.getByRole('menuitem', { name: 'Next shot' }).click();
  await expect(room.getByRole('heading', { name: 'No camera yet' })).toBeVisible();
  await page.waitForTimeout(1500);
  expect((await shotOf('two'))?.cameras ?? []).toHaveLength(0);
  await tab('Camera').click();
  await cameraControls(room);
  await page.waitForTimeout(3000);
  expect(cameraOf(await shotOf('two')).lightRig).toBeUndefined();
  const stage = (await load()).nodes[previs.id];
  expect([stage.lightRig, ...Object.values(stage.places ?? {}).map((place: any) => place.lightRig)].filter(Boolean)).toEqual([]);
});

async function ready(page: Page, request: APIRequestContext, project: any) {
  const setup = await film(page, request, project);
  await openShot(page, 5, 1);
  await setup.tab('Camera').click();
  await cameraControls(setup.room);
  await setup.loaded();
  const current = async () => {
    const data = await setup.load();
    return cameraInUseOf(data, data.nodes[setup.previs.id], 'one')!;
  };
  return { ...setup, current, button: (name: string) => setup.room.getByRole('button', { name, exact: true }) };
}

async function coordinate(room: Locator, axis: string, value: number) {
  const input = (await cameraField(room, 'Place')).getByLabel(`${axis} (m)`);
  await input.fill(String(value));
  await input.press('Enter');
  await expect(input).toHaveValue(String(value));
}

test('a picture drag saves once and undoes in one step, then named choices and C work', async ({ page, request, project }) => {
  test.slow();
  const { room, current, button } = await ready(page, request, project);
  const before = await current();
  let writes = 0;
  page.on('request', (req) => {
    if (req.method() === 'PATCH' && req.url().endsWith('/shots/one/cameras/' + before.id)) writes++;
  });
  const thumbnail = (await cameraField(room, 'Height')).locator('img').first();
  await expect(thumbnail).toBeVisible();
  const original = await thumbnail.getAttribute('src');
  const picture = room.locator('canvas[tabindex="0"]');
  await picture.focus();
  const box = (await picture.boundingBox())!;
  const x = box.x + box.width / 3, y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 65, y, { steps: 12 });
  await page.waitForTimeout(1500);
  expect(writes).toBe(0);
  await page.mouse.up();
  await expect(room.locator('[data-camera-field="Side"]')).toContainText('Custom');
  await expect.poll(async () => Math.abs((await current()).camera?.cameraOffset?.[0] ?? 0)).toBeGreaterThan(0.1);
  await expectSaved(page);
  await page.waitForTimeout(2500);
  expect(writes).toBe(1);
  await expect(thumbnail).not.toHaveAttribute('src', original!);
  await shoot(page, 'custom');
  await cameraMore(room, 'Undo');
  await expect.poll(async () => (await current()).camera).toEqual(before.camera);
  await expect(room.locator('[data-camera-field="Side"]')).not.toContainText('Custom');

  await (await cameraField(room, 'Shot size')).getByRole('button', { name: /^Close-up\b/ }).press('Enter');
  await (await cameraField(room, 'Side')).getByRole('button', { name: /^Front left\b/ }).press('Enter');
  await expect.poll(async () => (await current()).camera?.shotType).toBe('close_up');
  await expect.poll(async () => (await current()).changes?.camera?.side).toBe('front_three_quarter_left');
  await button('Enlarge the picture').click();
  await expect(room.getByRole('toolbar', { name: 'Tools of the picture' })).toBeVisible();
  await shoot(page, 'enlarged');
  await page.keyboard.press('c');
  await expect(button('Enlarge the picture')).toBeVisible();
});

test('a mark changes only its moment and can be removed', async ({ page, request, project }) => {
  test.slow();
  const { room, button, current } = await ready(page, request, project);
  await (await cameraField(room, 'Movement')).getByRole('button', { name: 'Push in', exact: true }).click();
  const time = room.getByRole('slider', { name: 'Time', exact: true });
  await time.press('Home');
  for (let i = 0; i < 5; i++) await time.press('PageUp');
  await expect(time).toHaveValue('2');
  await button('Add mark').click();
  await expect(room.getByText(/only this moment changes/)).toBeVisible();
  const keys = async () => (await current()).camera?.path?.keys ?? [];
  await expect.poll(async () => (await keys()).some(k => k.at === 0.5)).toBe(true);
  const before = await keys();
  const others = before.filter(k => k.at !== 0.5);
  expect(others.length).toBeGreaterThanOrEqual(2);
  await coordinate(room, 'X', 1.25);
  await expect.poll(async () => (await keys()).find(k => k.at === 0.5)?.position[0]).toBeCloseTo(1.25);
  expect((await keys()).filter(k => k.at !== 0.5)).toEqual(others);
  await button('Remove mark').click();
  await expect.poll(keys).toEqual(others);
});

test('recording makes an editable custom path and deleting the second camera keeps it', async ({ page, request, project }) => {
  test.slow();
  const { room, button, current, shotOf, yard } = await ready(page, request, project);
  await button('Record').click();
  await expect(room.getByRole('status').filter({ hasText: 'Recording' })).toBeVisible();
  await page.keyboard.down('ArrowUp');
  await page.waitForTimeout(900);
  await page.keyboard.up('ArrowUp');
  await button('Stop and keep it').click();
  const movement = await cameraField(room, 'Movement');
  await expect(movement).toContainText('Custom path');
  await expect(movement.getByRole('button', { name: 'Use a simple move' })).toBeVisible();
  await movement.getByRole('button', { name: 'Smooth', exact: true }).click();
  await expect.poll(async () => (await current()).camera?.path?.easing).toBe('smooth');
  const first = await current();
  const keys = first.camera!.path!.keys;
  expect(keys.length).toBeGreaterThan(1);
  expect(keys.at(-1)!.position).not.toEqual(keys[0].position);
  await shoot(page, 'recorded');
  await cameraMore(room, 'Try another camera');
  await expect(room.getByText(/^Camera 2 of 2/)).toBeVisible();
  await button('Compare').click();
  await expect(button('Stop comparing')).toBeVisible();
  await shoot(page, 'compare');
  await button('Stop comparing').click();
  await cameraMore(room, 'Delete this camera');
  await page.getByRole('dialog', { name: 'Delete Camera 2?' }).getByRole('button', { name: 'Delete' }).click();
  await expect.poll(async () => camerasHere(await shotOf('one'), yard.id).map(c => c.id)).toEqual([first.id]);
  expect((await current()).camera?.path?.keys).toEqual(keys);
});

test('the scene list finds, hides, restores and removes MARA, and edits her place and posture', async ({ page, request, project }) => {
  test.slow();
  const { room, load, previs, scene, button } = await ready(page, request, project);
  const person = async () => {
    const data = await load(), node = data.nodes[previs.id];
    const camera = cameraInUseOf(data, node, 'one');
    return shotLayout(data, node, data.nodes[scene.id].shotList, 'one', camera?.id)?.objects.find(o => o.name === 'MARA');
  };
  await selectInScene(room, 'Camera');
  const find = room.getByLabel('Find in the scene');
  await find.fill('mar');
  await expect(button('MARA')).toBeVisible();
  await expect(button('Camera')).toHaveCount(0);
  await button('MARA').hover();
  await button('Hide MARA in this shot').click();
  await expect.poll(person).toBeUndefined();
  await button('Show MARA in this shot').click();
  await expect.poll(person).toBeTruthy();
  await find.clear();
  await button('Hide the scene list').click();
  await expect(find).toBeHidden();
  await selectInScene(room, 'MARA');
  await coordinate(room, 'X', -1.75);
  await expect.poll(async () => (await person())?.position[0]).toBeCloseTo(-1.75);
  await (await cameraField(room, 'Posture')).getByRole('button', { name: 'Sits', exact: true }).click();
  await expect.poll(async () => (await person())?.stance).toBe('sit');
  expect((await person())?.position[0]).toBeCloseTo(-1.75);
  await shoot(page, 'posture');
  await button('Take MARA out').click();
  await expect.poll(person).toBeUndefined();
  await button('Show MARA in this shot').click();
  await expect.poll(person).toBeTruthy();
});

test('the mood and the sun are saved for all three shots at this place', async ({ page, request, project }) => {
  test.slow();
  const { room, load, previs, yard, current } = await ready(page, request, project);
  const light = async () => previsAt((await load()).nodes[previs.id], yard.id).lightRig;
  await selectInScene(room, 'Mood');
  await (await cameraField(room, 'Counts for')).getByRole('button', { name: 'All 3 shots here', exact: true }).click();
  await (await cameraField(room, 'Mood')).getByRole('button', { name: 'Night', exact: true }).click();
  await expect.poll(async () => (await light())?.key.source).toBe('moon');
  await selectInScene(room, 'Sun');
  const before = (await light())!.sun!.azimuthDeg;
  await (await cameraField(room, 'Turn')).getByRole('slider', { name: 'Sun turn' }).press('ArrowRight');
  await expect.poll(async () => (await light())?.sun?.azimuthDeg).toBe((before + 5) % 360);
  expect((await current()).lightRig).toBeUndefined();
});

test('a wall blocks approval until Move it out pulls the camera clear', async ({ page, request, project }) => {
  test.slow();
  const { room, button, current, tab } = await ready(page, request, project);
  await coordinate(room, 'X', 3);
  await coordinate(room, 'Y', 1);
  await coordinate(room, 'Z', -2);
  await expectNews(room, /camera is inside or goes through the .*wall/i);
  const approve = button('Approve, go to the frame');
  await expect(approve).toBeDisabled();
  await shoot(page, 'blocked');
  await button('Move it out').click();
  await expect(approve).toBeEnabled();
  await expect.poll(async () => {
    const position = (await current()).camera?.path?.keys[0]?.position;
    return position && (Math.abs(position[0] - 3) > 0.8 || Math.abs(position[2] + 2) > 0.8);
  }).toBe(true);
  await approve.click();
  await expect(tab('Frame')).toHaveAttribute('aria-selected', 'true', { timeout: 40_000 });
  expect((await current()).approvedRehearsal?.frames?.startUrl).toBeTruthy();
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
  await cameraControls(room);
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

test('a sketch gives its framing to a new camera, only when somebody asks', async ({ page, request, project }, info) => {
  test.slow();
  const { room, shotOf, tab, loaded } = await film(page, request, project);
  await openShot(page, 5, 1);
  await tab('Camera').click();
  await cameraControls(room);
  await loaded();
  await tab('Plan').click();
  const sketch = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  await room.getByLabel('Import a sketch').setInputFiles({ name: 'sketch.png', mimeType: 'image/png', buffer: sketch });
  await expect(room.getByRole('button', { name: 'Compare' })).toBeVisible();
  // A sketch alone changes nothing.
  expect((await shotOf('one')).cameras).toHaveLength(1);
  expect(model.images.flat()).toEqual([]);

  await tab('Camera').click();
  await cameraControls(room);
  await room.getByRole('button', { name: 'More for this camera' }).click();
  await page.getByRole('menuitem', { name: 'Choose model for Start from the sketch' }).hover();
  await expect(page.getByRole('menuitem', { name: /Claude CLI/ })).toBeDisabled();
  // The menu beside it closes when the mouse jumps there without a way in between.
  const codex = page.getByRole('menuitem', { name: /Codex CLI/ });
  const at = (await codex.boundingBox())!;
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2, { steps: 8 });
  await codex.click();
  await expect(page.getByRole('menuitem')).toHaveCount(0);
  await room.getByRole('button', { name: 'More for this camera' }).click();
  await expect(page.getByRole('menuitem', { name: /^Start from the sketch/ })).toBeEnabled();
  await page.screenshot({ path: info.outputPath('use-this-framing.png') });
  await page.getByRole('menuitem', { name: /^Start from the sketch/ }).click();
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
  await room.getByRole('button', { name: 'In the scene', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'In the scene' });
  await expect(sheet.getByRole('button', { name: 'Hide MARA in this shot' })).toHaveCSS('opacity', '1');
  await expect(sheet.getByText(/wall/i)).toHaveCount(0);
  await sheet.getByRole('button', { name: 'MARA', exact: true }).click();
  await expect(sheet).toBeHidden();
  await expect(room.getByText('Posture', { exact: true })).toBeVisible();
  await room.getByRole('button', { name: 'More for this camera' }).click();
  await expect(page.getByRole('menuitem', { name: /^Start from the sketch/ })).toBeVisible();
  await page.screenshot({ path: info.outputPath('phone.png') });
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1440, height: 900 });

  // Pass through Camera on the second shot without asking for an automatic setup.
  await openShot(page, 5, 2);
  await tab('Plan').click();
  await room.getByLabel('Import a sketch').setInputFiles({ name: 'second.png', mimeType: 'image/png', buffer: sketch });
  await expect(room.getByText('Sketch 1', { exact: true })).toBeVisible();
  await openShot(page, 5, 1);
  await tab('Camera').click();
  await room.getByRole('button', { name: /shot menu$/ }).click();
  await page.getByRole('menuitem', { name: 'Next shot' }).click();
  await expect(room.getByRole('heading', { name: 'No camera yet' })).toBeVisible();
  await expect(room.getByRole('button', { name: 'Set up the camera' })).toBeVisible();
  expect(model.images.flat()).toHaveLength(1);
  await room.getByRole('button', { name: /^Start from the sketch/ }).click();
  await expect.poll(async () => cameraOf(await shotOf('two'))?.camera?.path?.keys[0].position, { timeout: 30_000 }).toEqual([-2, 1.5, 5]);
  expect(model.images.flat()).toEqual([sketch.toString('base64'), sketch.toString('base64')]);
});

test('an interior camera keeps its mount through setup and produces an approved still', async ({ page, request, project }) => {
  test.slow();
  const { base, load, scene, room, shotOf, tab, loaded } = await film(page, request, project);
  const shotList = (await load()).nodes[scene.id].shotList.map((plan: any) => plan.id === 'one' ? { ...plan, action: 'MARA drives the car.' } : plan);
  const planned = await request.patch(`${base}/nodes/${scene.id}`, { data: { shotList } });
  expect(planned.ok(), await planned.text()).toBeTruthy();
  await page.reload();
  await openShot(page, 5, 1);
  await tab('Camera').click();
  await cameraControls(room);
  await loaded();
  expect(cameraOf(await shotOf('one'))).toMatchObject({ stagedIn: {}, changes: { camera: { mount: 'interior' } } });
  await room.getByRole('button', { name: /Approve/ }).click();
  await expect.poll(async () => cameraOf(await shotOf('one')).approvedRehearsal?.frames?.startUrl, { timeout: 30_000 }).toBeTruthy();
});
