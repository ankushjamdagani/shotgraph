import { cameraOf } from './cameras';
import fs from 'node:fs/promises';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect, createAsset, writeScriptScenes } from './fixtures';
import { aliceWalks, fakeLanguageModel } from './languageModel';
import { clickOnStage, goToShots, openShot } from './steps';
import { effectiveOptics, verticalFov } from '../server/src/domain/previs/camera';

test.describe.configure({ mode: 'parallel' });

// Cameras in a set are planned by the language model.
let model: Awaited<ReturnType<typeof fakeLanguageModel>>;
test.beforeAll(async ({ ports }) => { model = await fakeLanguageModel(ports.language, () => aliceWalks); });
test.afterAll(() => model.close());

const view = (position: number[], target = [0, 1, 0]) => ({ position, target, mm: 35 });

/** A yard with one tower, which gives versions something to differ in. */
function yard(towerHeight: number) {
  return {
    seed: 1,
    materials: { ground: { type: 'concrete', color: '#4c525e' }, brick: { type: 'paint', color: '#b4532a' } },
    nodes: [
      { id: 'ground', type: 'box', size: [14, 0.2, 14], at: [0, -0.1, 0], material: 'ground' },
      { id: 'tower', type: 'box', size: [1.6, towerHeight, 1.6], at: [1, towerHeight / 2, 0], material: 'brick' },
    ],
  };
}

const VIEWS = {
  ids: ['ground', 'tower'],
  scouts: { 'shot-1': view([0, 2.5, 9]), high: view([6, 9, 8]) },
  track: [{ t: 0, ...view([0, 2.5, 9]) }, { t: 4, ...view([2, 2.5, 9]) }],
  trackTimes: [0],
};

async function build(request: APIRequestContext, base: string, data: Record<string, unknown>) {
  const started = await request.post(`${base}/built-places`, { data: { name: 'Yard', views: VIEWS, ...data } });
  expect(started.status(), await started.text()).toBe(202);
  const { job } = await started.json();
  await expect.poll(async () => {
    const body = await (await request.get(`${base}/jobs`)).json();
    const found = (body.jobs ?? body).find((entry: any) => entry.jobId === job.id);
    return found?.error ?? found?.status;
  }, { timeout: 60_000 }).toBe('complete');
}

async function places(page: Page, request: APIRequestContext, project: any) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/monitoring', (route) => route.fulfill({ json: { services: [] } }));
  const base = `/api/projects/${project.id}`;
  const load = async () => (await request.get(base)).json();
  const names = ['Yard gate', 'Yard wall', 'Harbour'];
  const [gate, wall] = await Promise.resolve().then(async () => {
    const made = [];
    for (const name of names) made.push(await createAsset(request, base, { name, category: 'environment' }));
    return made;
  });
  await build(request, base, { assetIds: [gate.id, wall.id], source: yard(2) });
  const placeId = (await load()).assets[gate.id].builtPlaceId as string;
  await page.goto(`/?projectId=${project.id}&workspace=linear`);
  const section = page.getByRole('region', { name: '3D place' });
  const viewer = page.getByRole('dialog', { name: 'Yard' });
  return {
    base, load, placeId, gate, section, viewer,
    edit: async (name: string) => {
      await page.getByRole('toolbar', { name: 'Cast and places' }).getByRole('button', { name: /^All cast and places/ }).click();
      await page.getByRole('list', { name: 'Cast and places' }).getByRole('button', { name: new RegExp(`^${name}`) }).click();
      await page.getByRole('button', { name: 'Edit everything' }).click();
      await expect(section).toBeVisible();
    },
    look: async () => {
      await section.getByRole('button', { name: 'Look around Yard' }).click();
      await expect(viewer.getByRole('group', { name: 'Saved views' })).toBeVisible({ timeout: 20_000 });
    },
    choose: async (item: string) => {
      await section.getByRole('button', { name: '3D place options' }).click();
      await page.getByRole('menuitem', { name: item }).click();
    },
  };
}

test('A location shows its 3D place, and the view opens, moves and frees the graphics card each time', async ({ page, request, project }) => {
  test.slow();
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    const contexts = new Set<WebGLRenderingContext>();
    (window as any).liveContexts = () => [...contexts].filter((context) => !context.isContextLost()).length;
    (window as any).madeContexts = () => contexts.size;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: any[]) {
      const context = (original as any).apply(this, args);
      if (context && this.getAttribute('aria-label')?.startsWith('3D view')) contexts.add(context);
      return context;
    } as any;
  });
  const { edit, look, section, viewer } = await places(page, request, project);
  await edit('Yard gate');
  await expect(section.getByText('Also used by Yard wall')).toBeVisible();

  await look();
  const canvas = viewer.getByRole('img', { name: '3D view of Yard' });
  const first = await canvas.screenshot();
  await expect(viewer.getByRole('button', { name: 'Shot 1' })).toHaveAttribute('aria-pressed', 'true');
  await viewer.getByRole('button', { name: 'From above' }).click();
  await expect(viewer.getByRole('button', { name: 'From above' })).toHaveAttribute('aria-pressed', 'true');
  expect((await canvas.screenshot()).equals(first)).toBe(false);

  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 120, box.y + box.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect(viewer.getByRole('button', { name: 'From above' })).toHaveAttribute('aria-pressed', 'false');

  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
  for (let round = 0; round < 9; round += 1) {
    await look();
    await page.keyboard.press('Escape');
    await expect(viewer).toHaveCount(0);
  }
  expect(await page.evaluate(() => (window as any).madeContexts())).toBeGreaterThanOrEqual(10);
  await expect.poll(() => page.evaluate(() => (window as any).liveContexts())).toBe(0);
});

test('Locations share a 3D place, and it can be renamed, taken off, put back and deleted', async ({ page, request, project }) => {
  test.slow();
  const { edit, section, load, placeId, gate, choose, base } = await places(page, request, project);
  await edit('Yard gate');
  await choose('Rename');
  await page.getByRole('textbox', { name: '3D place name' }).fill('Old yard');
  await page.getByRole('textbox', { name: '3D place name' }).press('Enter');
  await expect(section.getByRole('button', { name: 'Look around Old yard' })).toBeVisible();
  expect((await load()).builtPlaces[placeId].name).toBe('Old yard');

  await choose('Remove from this location');
  await expect(section.getByText('Used by Yard wall')).toBeVisible();
  // Still used by the wall, so it cannot be deleted from here.
  await expect(section.getByRole('button', { name: 'Delete Old yard' })).toHaveCount(0);
  await section.getByRole('button', { name: /^Old yard/ }).click();
  await expect(section.getByRole('button', { name: 'Look around Old yard' })).toBeVisible();
  expect((await load()).assets[gate.id].builtPlaceId).toBe(placeId);

  const wall = Object.values((await load()).assets).find((asset: any) => asset.name === 'Yard wall') as any;
  const freed = await request.patch(`${base}/assets/${wall.id}`, { data: { revision: (await load()).revision, builtPlaceId: null } });
  expect(freed.ok(), await freed.text()).toBeTruthy();
  await expect(section.getByText('Also used by')).toHaveCount(0);
  await choose('Remove from this location');
  await section.getByRole('button', { name: 'Delete Old yard' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(section.getByText('No 3D place yet.')).toBeVisible();
  expect((await load()).builtPlaces?.[placeId]).toBeUndefined();
});

test('An earlier version can be brought back, and a damaged one says so and recovers', async ({ page, request, project }) => {
  test.slow();
  const { edit, look, section, viewer, load, placeId, base } = await places(page, request, project);
  await build(request, base, { assetIds: [], placeId, source: yard(5), note: 'Taller tower' });
  const place = (await load()).builtPlaces[placeId];
  expect(place.versions).toHaveLength(2);
  expect(place.versionId).toBe(place.versions[1].id);

  await edit('Yard gate');
  await section.getByRole('button', { name: '3D place options' }).click();
  await page.getByRole('menuitem', { name: 'Earlier versions' }).press('ArrowRight');
  await expect(page.getByRole('menuitemradio', { name: /Taller tower/ })).toBeChecked();
  await page.getByRole('menuitemradio').nth(1).click();
  await expect.poll(async () => (await load()).builtPlaces[placeId].versionId).toBe(place.versions[0].id);
  await expect(section.locator('img')).toHaveAttribute('src', new RegExp(place.versions[0].id));

  let broken = true;
  await page.route('**/zones/*.glb.gz', (route) => (broken ? route.fulfill({ body: 'not a place' }) : route.fallback()));
  await section.getByRole('button', { name: 'Look around Yard' }).click();
  await expect(viewer.getByRole('alert')).toContainText('could not be opened');
  broken = false;
  await viewer.getByRole('button', { name: 'Try again' }).click();
  await expect(viewer.getByRole('group', { name: 'Saved views' })).toBeVisible({ timeout: 20_000 });
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
  await look();
});

test('A location without a 3D place offers to plan one with others, and says what is missing', async ({ page, request, project }) => {
  test.slow();
  const { edit, section, base } = await places(page, request, project);
  let sent: any;
  await page.route(`**${base}/built-places/plan`, async (route) => {
    sent = route.request().postDataJSON();
    await route.fulfill({ status: 400, json: { success: false, error: 'Plan the shots of these scenes first.' } });
  });
  await edit('Harbour');
  await section.getByRole('button', { name: 'Plan this place', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Plan this place' });
  await expect(dialog.getByRole('checkbox', { name: /Harbour/ })).toBeChecked();
  await expect(dialog.getByRole('checkbox', { name: /Harbour/ })).toBeDisabled();
  // No scene takes place there, so there is nothing to plan it from.
  await expect(dialog.getByRole('checkbox', { name: /Yard gate/ })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Plan', exact: true }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Plan the shots of these scenes first.');
  expect(sent.assetIds).toHaveLength(1);
});

async function setupStagedShot({
  page,
  request,
  project,
  opened = true,
}: {
  page: Page;
  request: APIRequestContext;
  project: any;
  /** Whether somebody has already opened the shot's camera. */
  opened?: boolean;
}) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/monitoring', (route) => route.fulfill({ json: { services: [] } }));
  const base = `/api/projects/${project.id}`;
  const load = async () => (await request.get(base)).json();

  const gate = await createAsset(request, base, { name: 'Yard gate', category: 'environment' });
  await createAsset(request, base, { name: 'Alice', category: 'character' });
  await build(request, base, { assetIds: [gate.id], source: yard(2) });

  const current = await load();
  const placeId = current.assets[gate.id].builtPlaceId as string;
  const versionId = current.builtPlaces[placeId].versionId as string;

  // Create a scene at Yard gate with one shot in cut
  const script = Object.values(current.nodes).find((n: any) => n.stage === 'script') as any;
  const { sc_yard: yardScene } = await writeScriptScenes(request, base, script.id, [
    { id: 'sc_yard', name: 'Alice crosses the yard.', locationId: gate.id },
  ]);
  const shotPlanId = 'shot-1';
  const patchedScene = await request.patch(`${base}/nodes/${yardScene.id}`, {
    data: {
      shotList: [{ id: shotPlanId, label: 'Yard wide', shotType: 'WS', action: 'Alice walks across the yard.', notes: '', duration: 4, locationId: gate.id }],
    },
  });
  expect(patchedScene.ok(), await patchedScene.text()).toBeTruthy();

  const createdPrevis = await request.post(`${base}/nodes`, {
    data: { stage: 'previs', parentId: yardScene.id, ...(opened ? { planId: shotPlanId } : {}) },
  });
  expect(createdPrevis.ok(), await createdPrevis.text()).toBeTruthy();
  const previsId = (await createdPrevis.json()).node.id as string;
  const engine = await request.patch(`${base}/nodes/${previsId}`, { data: { modelEngine: 'ollama' } });
  expect(engine.ok(), await engine.text()).toBeTruthy();

  // Save a plan.json.gz for the built place and mark the version as kind: 'plan'
  const planData = {
    input: { places: [{ name: 'Yard' }], scenes: [{ slugline: 'EXT. YARD - DAY', shots: [{ id: shotPlanId }] }] },
    plan: {
      name: 'Yard',
      period: 'modern',
      summary: 'A yard with a brick tower.',
      area: { min: [-7, -7], max: [7, 7] },
      objects: [],
      small: [],
      light: 'daylight',
      performers: [{ name: 'Alice', height: 1.7 }],
      shots: [
        {
          id: shotPlanId,
          why: 'Wide view of the yard and tower',
          camera: [
            { t: 0, position: [0, 2.2, 8], target: [0.5, 1, 0], mm: 35 },
            { t: 4, position: [2, 2.2, 8], target: [0.5, 1, 0], mm: 35 },
          ],
          marks: [
            {
              name: 'Alice',
              keys: [
                { t: 0, position: [-1, 0, 1] },
                { t: 4, position: [1, 0, 1] },
              ],
            },
          ],
        },
      ],
    },
  };
  await fs.writeFile(
    path.join(project.projectRoot, 'assets', 'places', placeId, 'versions', versionId, 'plan.json.gz'),
    gzipSync(JSON.stringify(planData)),
  );
  const projectJsonPath = path.join(project.projectRoot, '.studio', 'project.json');
  const projectJson = JSON.parse(await fs.readFile(projectJsonPath, 'utf8'));
  projectJson.builtPlaces[placeId].versions[0].kind = 'plan';
  await fs.writeFile(projectJsonPath, JSON.stringify(projectJson, null, 2));

  const openShotPrevis = async () => {
    await page.goto(`/?projectId=${project.id}&workspace=linear`);
    await openShot(page, 5, 1);
    const room = page.getByRole('region', { name: 'Shot room' });
    await room.getByRole('tab', { name: 'Camera', exact: true }).click();
    return room;
  };

  return { base, load, placeId, previsId, sceneId: yardScene.id as string, shotPlanId, openShotPrevis };
}

test('A shot can be staged in a planned 3D place, survives reload, and approves a non-blank still', async ({ page, request, project }) => {
  test.slow();
  const { load, placeId, previsId, shotPlanId, openShotPrevis } = await setupStagedShot({ page, request, project });

  let room = await openShotPrevis();
  await room.getByRole('button', { name: 'Set up in Yard' }).click();
  await expect(room.getByText('In Yard')).toBeVisible({ timeout: 20_000 });
  await expect(room.getByRole('status', { name: 'Loading 3D set…' })).toHaveCount(0, { timeout: 20_000 });

  // The open editor must take over the staged camera, not autosave its old one over it.
  await page.waitForTimeout(4000);
  const stagedShot = cameraOf((await load()).nodes[previsId].previsShots[shotPlanId]);
  expect(stagedShot.stagedIn).toMatchObject({ placeId });
  const people = Object.values(stagedShot.changes?.items ?? {}).length + (stagedShot.changes?.added?.length ?? 0);
  expect(people).toBe(1);

  // Reload and verify still staged
  await page.reload();
  await openShot(page, 5, 1);
  room = page.getByRole('region', { name: 'Shot room' });
  await room.getByRole('tab', { name: 'Camera', exact: true }).click();
  await expect(room.getByText('In Yard')).toBeVisible({ timeout: 20_000 });

  // Approve rehearsal and verify stored still is not blank
  await room.getByRole('button', { name: /Approve/ }).click();
  await expect.poll(async () => {
    const fresh = await load();
    return cameraOf(fresh.nodes[previsId]?.previsShots?.[shotPlanId])?.approvedRehearsal?.frames?.startUrl;
  }, { timeout: 30_000 }).toBeTruthy();

  const current = await load();
  const startUrl = cameraOf(current.nodes[previsId].previsShots[shotPlanId]).approvedRehearsal.frames.startUrl as string;
  const stillBytes = await fs.readFile(path.join(project.projectRoot, startUrl));
  expect(stillBytes.byteLength).toBeGreaterThan(2000);
});

test('Scouting from a staged shot saves a bookmark, sets the lens, and uses the view as the shot camera', async ({ page, request, project }) => {
  test.slow();
  const { load, previsId, shotPlanId, openShotPrevis } = await setupStagedShot({ page, request, project });

  let room = await openShotPrevis();
  await room.getByRole('button', { name: 'Set up in Yard' }).click();
  await expect(room.getByText('In Yard')).toBeVisible({ timeout: 20_000 });
  await expect(room.getByRole('status', { name: 'Loading 3D set…' })).toHaveCount(0, { timeout: 20_000 });

  await room.getByRole('button', { name: 'Look around' }).click();
  const viewer = page.getByRole('dialog', { name: 'Yard' });
  await expect(viewer.getByRole('group', { name: 'Move' })).toBeVisible({ timeout: 20_000 });

  await viewer.getByRole('group', { name: 'Lens' }).getByRole('button', { name: '50', exact: true }).click();
  await viewer.getByRole('button', { name: 'Save view' }).click();
  const nameInput = viewer.getByRole('textbox', { name: 'View name' });
  // Its picture is drawn in software here, which is slow beside other tests.
  await expect(nameInput).toBeVisible({ timeout: 30_000 });
  await nameInput.fill('Gate 50');
  await nameInput.press('Enter');
  await expect(viewer.getByRole('button', { name: 'Gate 50' })).toBeVisible();

  await viewer.getByRole('button', { name: 'Use as shot camera' }).click();
  await expect(viewer).toHaveCount(0);

  await page.waitForTimeout(4000);
  const fresh = await load();
  const shot = cameraOf(fresh.nodes[previsId].previsShots[shotPlanId]);
  expect(shot.camera.path?.keys).toHaveLength(1);
  const optics = effectiveOptics(
    fresh.camera,
    shot.camera?.cameraBody,
    shot.camera?.aspectRatio ?? fresh.aspectRatio ?? '16:9',
  );
  expect(shot.camera.path.keys[0].fov).toBeCloseTo(verticalFov(50, optics), 3);

  await page.reload();
  room = await openShotPrevis();
  await room.getByRole('button', { name: 'Look around' }).click();
  await expect(viewer.getByRole('button', { name: 'Gate 50' })).toBeVisible({ timeout: 20_000 });
});

test("Set up cameras puts a scene's shots in its 3D set", async ({ page, request, project }) => {
  test.slow();
  const { base, load, placeId, sceneId, shotPlanId, openShotPrevis } = await setupStagedShot({ page, request, project, opened: false });
  // Added after the set was made. It is filmed in the set like the others.
  const scene = (await load()).nodes[sceneId];
  const added = await request.patch(`${base}/nodes/${sceneId}`, {
    data: { shotList: [...scene.shotList, { id: 'shot-late', label: 'Late', shotType: 'CU', action: 'Alice looks up.', notes: '', duration: 3, locationId: scene.shotList[0].locationId }] },
  });
  expect(added.ok(), await added.text()).toBeTruthy();

  await page.goto(`/?projectId=${project.id}&workspace=linear`);
  await goToShots(page);
  const card = page.locator('[data-lane-index="4"] [data-scene-card]');
  await clickOnStage(card.getByRole('button', { name: 'Set up 2 cameras for scene 5' }));
  await expect(card.getByRole('button', { name: /^Set up \d+ cameras? for scene 5$/ })).toHaveCount(0, { timeout: 30_000 });
  await page.screenshot({ path: test.info().outputPath('board.png') });

  const room = await openShotPrevis();
  await expect(room.getByText('In Yard')).toBeVisible({ timeout: 20_000 });
  await expect(room.getByRole('status', { name: 'Loading 3D set…' })).toHaveCount(0, { timeout: 20_000 });
  await page.screenshot({ path: test.info().outputPath('camera.png') });

  // The open editor must not save an old camera over the placed one.
  await page.waitForTimeout(4000);
  const previs = Object.values((await load()).nodes).filter((node: any) => node.stage === 'previs' && node.parentId === sceneId) as any[];
  expect(previs).toHaveLength(1);
  expect(cameraOf(previs[0].previsShots[shotPlanId])).toMatchObject({ stagedIn: { placeId } });
  expect(cameraOf(previs[0].previsShots['shot-late'])).toMatchObject({ stagedIn: { placeId } });
});

async function pngMeanBrightness(page: Page, pngBytes: Buffer): Promise<number> {
  const dataUrl = `data:image/png;base64,${pngBytes.toString('base64')}`;
  return page.evaluate(async (url) => {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('PNG decode failed'));
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    let sum = 0;
    for (let i = 0; i < data.length; i += 4) {
      sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    }
    return sum / (data.length / 4);
  }, dataUrl);
}

test('Two scenes staged in one place can have different times of day without affecting each other', async ({ page, request, project }) => {
  test.slow();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/monitoring', (route) => route.fulfill({ json: { services: [] } }));
  const base = `/api/projects/${project.id}`;
  const load = async () => (await request.get(base)).json();

  const gate = await createAsset(request, base, { name: 'Yard gate', category: 'environment' });
  await createAsset(request, base, { name: 'Alice', category: 'character' });
  await build(request, base, { assetIds: [gate.id], source: yard(2) });

  const current = await load();
  const placeId = current.assets[gate.id].builtPlaceId as string;
  const versionId = current.builtPlaces[placeId].versionId as string;

  const script = Object.values(current.nodes).find((n: any) => n.stage === 'script') as any;
  const { sc_day: dayScene, sc_night: nightScene } = await writeScriptScenes(request, base, script.id, [
    { id: 'sc_day', name: 'Alice crosses the yard by day.', locationId: gate.id },
    { id: 'sc_night', name: 'Alice crosses the yard at night.', locationId: gate.id },
  ]);

  const dayShotId = 'shot-day';
  const nightShotId = 'shot-night';
  await request.patch(`${base}/nodes/${dayScene.id}`, {
    data: {
      shotList: [{ id: dayShotId, label: 'Day wide', shotType: 'WS', action: 'Alice walks across the yard.', notes: '', duration: 4, locationId: gate.id }],
    },
  });
  await request.patch(`${base}/nodes/${nightScene.id}`, {
    data: {
      shotList: [{ id: nightShotId, label: 'Night wide', shotType: 'WS', action: 'Alice walks across the yard.', notes: '', duration: 4, locationId: gate.id }],
    },
  });

  const previsDay = (await (await request.post(`${base}/nodes`, {
    data: { stage: 'previs', parentId: dayScene.id, planId: dayShotId },
  })).json()).node;
  const previsNight = (await (await request.post(`${base}/nodes`, {
    data: { stage: 'previs', parentId: nightScene.id, planId: nightShotId },
  })).json()).node;

  for (const { id } of [previsDay, previsNight]) await request.patch(`${base}/nodes/${id}`, { data: { modelEngine: 'ollama' } });

  const makeShotPlan = (id: string) => ({
    id,
    why: 'Wide view of the yard and tower',
    camera: [
      { t: 0, position: [0, 2.2, 8], target: [0.5, 1, 0], mm: 35 },
      { t: 4, position: [2, 2.2, 8], target: [0.5, 1, 0], mm: 35 },
    ],
    marks: [{ name: 'Alice', keys: [{ t: 0, position: [-1, 0, 1] }, { t: 4, position: [1, 0, 1] }] }],
  });

  const planData = {
    input: { places: [{ name: 'Yard' }], scenes: [{ slugline: 'EXT. YARD - DAY', shots: [{ id: dayShotId }, { id: nightShotId }] }] },
    plan: {
      name: 'Yard',
      period: 'modern',
      summary: 'A yard with a brick tower.',
      area: { min: [-7, -7], max: [7, 7] },
      objects: [],
      small: [],
      light: 'daylight',
      performers: [{ name: 'Alice', height: 1.7 }],
      shots: [makeShotPlan(dayShotId), makeShotPlan(nightShotId)],
    },
  };
  await fs.writeFile(
    path.join(project.projectRoot, 'assets', 'places', placeId, 'versions', versionId, 'plan.json.gz'),
    gzipSync(JSON.stringify(planData)),
  );
  const projectJsonPath = path.join(project.projectRoot, '.studio', 'project.json');
  const projectJson = JSON.parse(await fs.readFile(projectJsonPath, 'utf8'));
  projectJson.builtPlaces[placeId].versions[0].kind = 'plan';
  await fs.writeFile(projectJsonPath, JSON.stringify(projectJson, null, 2));

  const openShotPrevis = async (scene: number, shot: number) => {
    await openShot(page, scene, shot);
    const room = page.getByRole('region', { name: 'Shot room' });
    await room.getByRole('tab', { name: 'Camera', exact: true }).click();
    return room;
  };

  const openLighting = async (room: Locator) => {
    const fineTune = room.getByRole('button', { name: 'Fine-tune' });
    if (await fineTune.getAttribute('aria-expanded') !== 'true') await fineTune.click();
    await room.getByRole('tab', { name: 'Light', exact: true }).click();
  };

  await page.goto(`/?projectId=${project.id}&workspace=linear`);

  // Stage and approve the day scene
  let room = await openShotPrevis(5, 1);
  await room.getByRole('button', { name: 'Set up in Yard' }).click();
  await expect(room.getByText('In Yard')).toBeVisible({ timeout: 20_000 });
  await expect(room.getByRole('status', { name: 'Loading 3D set…' })).toHaveCount(0, { timeout: 20_000 });
  await room.getByRole('button', { name: /Approve/ }).click();
  await expect.poll(async () => {
    const fresh = await load();
    return cameraOf(fresh.nodes[previsDay.id]?.previsShots?.[dayShotId])?.approvedRehearsal?.frames?.startUrl;
  }, { timeout: 30_000 }).toBeTruthy();

  const dayBeforeNight = (await load()).nodes[previsDay.id];

  // Stage the night scene, switch its lighting to Night, apply, and approve
  room = await openShotPrevis(6, 1);
  await room.getByRole('button', { name: 'Set up in Yard' }).click();
  await expect(room.getByText('In Yard')).toBeVisible({ timeout: 20_000 });
  await expect(room.getByRole('status', { name: 'Loading 3D set…' })).toHaveCount(0, { timeout: 20_000 });

  await openLighting(room);
  await room.getByRole('button', { name: 'Customize lighting' }).click();
  await room.getByRole('button', { name: 'Night', exact: true }).click();
  // The light saves itself, under this shot's location.
  await expect.poll(async () => {
    const fresh = await load();
    return fresh.nodes[previsNight.id]?.places?.[gate.id]?.lightRig?.key?.source;
  }, { timeout: 15_000 }).toBe('moon');

  await room.getByRole('button', { name: /Approve/ }).click();
  await expect.poll(async () => {
    const fresh = await load();
    return cameraOf(fresh.nodes[previsNight.id]?.previsShots?.[nightShotId])?.approvedRehearsal?.frames?.startUrl;
  }, { timeout: 30_000 }).toBeTruthy();

  const afterBoth = await load();
  const dayUrl = cameraOf(afterBoth.nodes[previsDay.id].previsShots[dayShotId]).approvedRehearsal.frames.startUrl as string;
  const nightUrl = cameraOf(afterBoth.nodes[previsNight.id].previsShots[nightShotId]).approvedRehearsal.frames.startUrl as string;
  const dayBrightness = await pngMeanBrightness(page, await fs.readFile(path.join(project.projectRoot, dayUrl)));
  const nightBrightness = await pngMeanBrightness(page, await fs.readFile(path.join(project.projectRoot, nightUrl)));
  expect(nightBrightness).toBeLessThan(dayBrightness * 0.75);

  // Day scene's stored data is untouched
  expect(afterBoth.nodes[previsDay.id].lightRig).toEqual(dayBeforeNight.lightRig);
  expect(afterBoth.nodes[previsDay.id].places).toEqual(dayBeforeNight.places);
  expect(afterBoth.nodes[previsDay.id].previsShots[dayShotId]).toEqual(dayBeforeNight.previsShots[dayShotId]);

  const savedNightRig = afterBoth.nodes[previsNight.id].places[gate.id].lightRig;
  expect(cameraOf(afterBoth.nodes[previsNight.id].previsShots[nightShotId]).approvedRehearsal.context.scene.environment.lightRig).toEqual(savedNightRig);
  const savedNightCamera = cameraOf(afterBoth.nodes[previsNight.id].previsShots[nightShotId]).camera;

  // After reload, rig and stored camera remain the same
  await page.reload();
  room = await openShotPrevis(6, 1);
  await openLighting(room);
  await expect(room.getByRole('button', { name: 'Night', exact: true })).toHaveAttribute('aria-pressed', 'true');

  const afterReload = await load();
  expect(afterReload.nodes[previsNight.id].places[gate.id].lightRig).toEqual(savedNightRig);
  expect(cameraOf(afterReload.nodes[previsNight.id].previsShots[nightShotId]).camera).toEqual(savedNightCamera);
});
