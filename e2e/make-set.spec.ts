import type { APIRequestContext, Page } from '@playwright/test';
import { cameraOf } from './cameras';
import { test, expect, createAsset, writeScriptScenes } from './fixtures';
import { aliceWalks, fakeLanguageModel } from './languageModel';
import { goToShots, openShot, openWarnings, expectWarning } from './steps';

/** A plain yard in which every shot of the test film works. */
const yardPlan = (shots: string[]) => ({
  name: 'Yard', period: 'today, a town, midday', summary: 'A brick yard.', area: { min: [-12, -12], max: [12, 12] },
  objects: Array.from({ length: 18 }, (_, i) => ({
    id: `yard.crate-${i}`, what: `crate ${i}`, center: [-9 + (i % 6) * 3.5, 0.5, -5 - Math.floor(i / 6) * 2], size: [1, 1, 1], turn: 0, solid: true, part: 'crates',
  })),
  small: ['bucket', 'rope', 'chalk'], light: 'Clear midday sun.', performers: [{ name: 'Alice', height: 1.7 }],
  shots: shots.map((id) => ({
    id, why: 'Sees all of Alice.', camera: [{ t: 0, position: [0, 1.4, 5], target: [0, 0.9, 0], mm: 35 }],
    marks: [{ name: 'Alice', main: true, keys: [{ t: 0, position: [0, 0, 0] }], visible: [0, 4] }],
  })),
});

/** What the model does with a request to plan a set. Cameras are always answered at once. */
let onPlan: (prompt: string) => object | Promise<object>;
let plans = 0;
let model: Awaited<ReturnType<typeof fakeLanguageModel>>;
test.beforeAll(async ({ ports }) => {
  model = await fakeLanguageModel(ports.language, (prompt) => {
    if (!prompt.includes('production designer')) return aliceWalks;
    plans += 1;
    return onPlan(prompt);
  });
});
test.afterAll(() => model.close());

const held = () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  return { gate, release };
};

/** A scene with two shots in a yard that has no 3D set. */
async function film(page: Page, request: APIRequestContext, project: any) {
  plans = 0;
  page.setDefaultTimeout(15_000);
  onPlan = () => yardPlan(['one', 'two']);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/monitoring', (route) => route.fulfill({ json: { services: [] } }));
  const base = `/api/projects/${project.id}`;
  const load = async () => (await request.get(base)).json();
  const yard = await createAsset(request, base, { name: 'Yard', category: 'environment' });
  await createAsset(request, base, { name: 'Alice', category: 'character' });
  const script = Object.values((await load()).nodes).find((node: any) => node.stage === 'script') as any;
  const { sc_yard: scene } = await writeScriptScenes(request, base, script.id, [{ id: 'sc_yard', name: 'Alice waits in the yard.', locationId: yard.id }]);
  const plan = (id: string, label: string) => ({ id, label, shotType: 'WS', action: `Alice waits. ${label}.`, notes: '', duration: 4, locationId: yard.id });
  const planned = await request.patch(`${base}/nodes/${scene.id}`, { data: { shotList: [plan('one', 'Across'), plan('two', 'Closer')] } });
  expect(planned.ok(), await planned.text()).toBeTruthy();
  const { node: previs } = await (await request.post(`${base}/nodes`, { data: { stage: 'previs', parentId: scene.id, planId: 'one' } })).json();
  await request.patch(`${base}/nodes/${previs.id}`, { data: { modelEngine: 'ollama' } });
  const chosen = await request.patch(`${base}/ai/action-models`, { data: { revision: (await load()).revision, action: 'place.plan', modelId: 'engine:ollama' } });
  expect(chosen.ok(), await chosen.text()).toBeTruthy();
  const room = page.getByRole('region', { name: 'Shot room' });
  await page.goto(`/?projectId=${project.id}&workspace=linear`);
  return {
    base, load, room, yard, scene,
    lane: page.locator('[data-lane-index="4"]'),
    tab: (name: string) => room.getByRole('tab', { name, exact: true }),
    controls: room.getByRole('group', { name: 'Camera controls' }),
    shotOf: async (id: string) => (await load()).nodes[previs.id].previsShots?.[id],
  };
}

test('the Camera step makes the set once, goes on while the page is closed, and the camera follows', async ({ page, request, project }) => {
  test.slow();
  const { room, tab, controls, shotOf, load, yard } = await film(page, request, project);
  const { gate, release } = held();
  onPlan = async () => { await gate; return yardPlan(['one', 'two']); };
  await openShot(page, 5, 1);
  await tab('Camera').click();
  // Opening Camera never starts something that takes long.
  await expect(room.getByRole('heading', { name: 'Yard has no 3D set yet' })).toBeVisible();
  expect(plans).toBe(0);
  await page.screenshot({ path: test.info().outputPath('no-set.png') });
  await room.getByRole('button', { name: /^Make the 3D set of Yard/ }).click();
  await expect(room.getByRole('heading', { name: 'Making the 3D set of Yard' })).toBeVisible();
  await expect(room.getByText('This shot’s camera follows by itself.')).toBeVisible();
  await expect(room.getByRole('listitem').filter({ hasText: 'Planning walls, doors and things' })).toHaveAttribute('aria-current', 'step');
  await page.screenshot({ path: test.info().outputPath('making.png') });

  await page.reload();
  await openShot(page, 5, 1);
  await tab('Camera').click();
  await expect(room.getByRole('heading', { name: 'Making the 3D set of Yard' })).toBeVisible();
  release();
  await expect(controls).toBeVisible({ timeout: 90_000 });
  expect(plans).toBe(1);
  const placeId = (await load()).assets[yard.id].builtPlaceId;
  expect(cameraOf(await shotOf('one'))).toMatchObject({ number: 1, stagedIn: { placeId } });
  expect((await shotOf('two'))?.cameras ?? []).toHaveLength(0);
});

test('a scene asks for its set by name, and a set that fails says why and can be tried again', async ({ page, request, project }) => {
  test.slow();
  const { lane, room, tab, controls } = await film(page, request, project);
  onPlan = () => ({ name: 'Yard' });
  await goToShots(page);
  await lane.getByRole('button', { name: 'Make the 3D set of Yard, then 2 cameras for scene 5' }).first().click();
  await expect.poll(() => plans, { timeout: 30_000 }).toBeGreaterThan(0);
  await openShot(page, 5, 1);
  await tab('Camera').click();
  await expect(room.getByRole('heading', { name: 'The 3D set was not made' })).toBeVisible({ timeout: 60_000 });
  await expect(room.getByText(/The model did not finish the 3D set/)).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('failed.png') });
  onPlan = () => yardPlan(['one', 'two']);
  await room.getByRole('button', { name: /^Try again/ }).click();
  await expect(controls).toBeVisible({ timeout: 90_000 });
});

test('a camera on a plain floor is offered a place in the set once there is one', async ({ page, request, project }) => {
  test.slow();
  const { room, tab, controls, shotOf } = await film(page, request, project);
  await openShot(page, 5, 1);
  await tab('Camera').click();
  await room.getByRole('button', { name: 'Set it up myself' }).click();
  await expect(controls).toBeVisible({ timeout: 30_000 });
  expect(cameraOf(await shotOf('one'))).toMatchObject({ number: 1, floor: true });
  await expect((await openWarnings(room)).getByText('No set yet')).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('floor.png') });

  await (await openWarnings(room)).getByRole('button', { name: /^Make the 3D set/ }).click();
  await page.keyboard.press('Escape');
  await expectWarning(room, 'Not in the 3D set');
  // A camera that is not in the set can no longer be approved.
  await expect(room.getByRole('button', { name: 'Approve, go to the frame' })).toBeDisabled();
  await page.screenshot({ path: test.info().outputPath('without-set.png') });
  await (await openWarnings(room)).getByRole('button', { name: 'Place it in the set' }).click();
  await expect.poll(async () => (await shotOf('one')).cameras.filter((camera: any) => !camera.making).length, { timeout: 60_000 }).toBe(2);
  const cameras = (await shotOf('one')).cameras;
  expect(cameras[0].stagedIn).toBeUndefined();
  expect(cameras[1].stagedIn).toBeTruthy();
  await expectWarning(room, 'Not in the 3D set', false);
});

test('cancelling while the set is made stops it, and the shot can start again', async ({ page, request, project }) => {
  const { room, tab, load, yard } = await film(page, request, project);
  const { gate, release } = held();
  onPlan = async () => { await gate; return yardPlan(['one', 'two']); };
  await openShot(page, 5, 1);
  await tab('Camera').click();
  await room.getByRole('button', { name: /^Make the 3D set of Yard/ }).click();
  await expect(room.getByRole('heading', { name: 'Making the 3D set of Yard' })).toBeVisible();
  await room.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(room.getByRole('heading', { name: 'Yard has no 3D set yet' })).toBeVisible({ timeout: 20_000 });
  release();
  await page.waitForTimeout(1500);
  expect((await load()).assets[yard.id].builtPlaceId).toBeUndefined();
});
