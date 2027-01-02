import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect, createAsset, writeScriptScenes } from './fixtures';
import { aliceWalks, fakeLanguageModel } from './languageModel';
import { clickOnStage, goToShots, openShot, undoButton, openNews, expectNews } from './steps';

type Point = [number, number, number];
/** A plain yard. The camera of shot "two" stands where `two` says, and `more` are things only this version has. */
const yardPlan = (two: Point, more: Array<{ id: string; what: string; center: Point; size: Point }> = []) => ({
  name: 'Yard', period: 'today, a town, midday', summary: 'A brick yard.', area: { min: [-12, -12], max: [12, 12] },
  objects: [
    ...Array.from({ length: 18 }, (_, i) => ({ id: `yard.crate-${i}`, what: `crate ${i}`, center: [-9 + (i % 6) * 3.5, 0.5, -5 - Math.floor(i / 6) * 2], size: [1, 1, 1], turn: 0, solid: true, part: 'crates' })),
    ...more.map((thing) => ({ ...thing, turn: 0, solid: true, part: 'yard' })),
  ],
  small: ['bucket', 'rope', 'chalk'], light: 'Clear midday sun.', performers: [{ name: 'Alice', height: 1.7 }],
  shots: ([['one', [0, 1.4, 5]], ['two', two]] as Array<[string, Point]>).map(([id, position]) => ({
    id, why: 'Sees all of Alice.', camera: [{ t: 0, position, target: [0, 0.9, 0], mm: 35 }],
    marks: [{ name: 'Alice', main: true, keys: [{ t: 0, position: [0, 0, 0] }], visible: [0, 4] }],
  })),
});

let plan: object;
let needs: string[] = [];
/** What the model answers when things are to be added to the set, one answer after the other. */
let additions: object[] = [];
let model: Awaited<ReturnType<typeof fakeLanguageModel>>;
test.beforeAll(async ({ ports }) => {
  model = await fakeLanguageModel(ports.language, (prompt) => {
    if (prompt.includes('Add what this set lacks')) return additions.shift() ?? {};
    return prompt.includes('production designer') ? plan : { ...aliceWalks, needsFromSet: needs };
  });
});
test.afterAll(() => model.close());

/** A scene with two shots in a yard with a 3D set, and an approved camera for each. */
async function film(page: Page, request: APIRequestContext, project: any, lacks: string[] = []) {
  needs = lacks;
  page.setDefaultTimeout(15_000);
  plan = yardPlan([2.6, 1.4, 4]);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/monitoring', (route) => route.fulfill({ json: { services: [] } }));
  const base = `/api/projects/${project.id}`;
  const load = async () => (await request.get(base)).json();
  const yard = await createAsset(request, base, { name: 'Yard', category: 'environment' });
  await createAsset(request, base, { name: 'Alice', category: 'character' });
  const script = Object.values((await load()).nodes).find((node: any) => node.stage === 'script') as any;
  const { sc_yard: scene } = await writeScriptScenes(request, base, script.id, [{ id: 'sc_yard', name: 'Alice waits in the yard.' }]);
  const shot = (id: string, label: string) => ({ id, label, shotType: 'WS', action: `Alice waits. ${label}.`, notes: '', duration: 4, locationId: yard.id });
  const planned = await request.patch(`${base}/nodes/${scene.id}`, { data: { shotList: [shot('one', 'Across'), shot('two', 'Closer')] } });
  expect(planned.ok(), await planned.text()).toBeTruthy();
  const { node: previs } = await (await request.post(`${base}/nodes`, { data: { stage: 'previs', parentId: scene.id, planId: 'one' } })).json();
  await request.patch(`${base}/nodes/${previs.id}`, { data: { modelEngine: 'ollama' } });
  const chosen = await request.patch(`${base}/ai/action-models`, { data: { revision: (await load()).revision, action: 'place.plan', modelId: 'engine:ollama' } });
  expect(chosen.ok(), await chosen.text()).toBeTruthy();
  await page.goto(`/?projectId=${project.id}&workspace=linear`);
  await goToShots(page);
  const lane = page.locator('[data-lane-index="4"]');
  await clickOnStage(lane.getByRole('button', { name: 'Make the 3D set of Yard, then 2 cameras for scene 5' }).first());
  await clickOnStage(lane.getByRole('button', { name: 'Approve 2 cameras of scene 5' }).first());
  await expect(lane.getByRole('button', { name: /Approve .* cameras|^Approving/ })).toHaveCount(0, { timeout: 90_000 });
  const shots = async () => (await load()).nodes[previs.id].previsShots;
  await expect.poll(async () => Object.values(await shots()).filter((entry: any) => entry.approved).length).toBe(2);
  const placeId = (await load()).assets[yard.id].builtPlaceId as string;
  return {
    base, load, lane, shots, yard, placeId, previsId: previs.id as string,
    /** Makes the set again as `next` says, and waits until it is in use. */
    async change(next: object) {
      plan = next;
      const before = (await load()).builtPlaces[placeId].versionId;
      const asked = await request.post(`${base}/built-places/plan`, { data: { assetIds: [yard.id], placeId, change: 'Add a shed.', engine: 'ollama' } });
      expect(asked.ok(), await asked.text()).toBeTruthy();
      await expect.poll(async () => (await load()).builtPlaces[placeId].versionId, { timeout: 90_000 }).not.toBe(before);
    },
  };
}
const shed = { id: 'yard.shed', what: 'a shed', center: [2.6, 1.5, 4] as Point, size: [1.6, 3, 1] as Point };

test('after the set changed, the cameras that still fit are kept together and the others are opened', async ({ page, request, project }) => {
  test.slow();
  const { base, previsId, lane, shots, change } = await film(page, request, project);
  await expect(page.getByRole('button', { name: /^Yard: look at/ })).toHaveCount(0);
  const before = await shots();
  await change(yardPlan([-2.6, 1.4, 4], [shed]));

  await clickOnStage(page.getByRole('button', { name: 'Yard: look at 2 cameras' }));
  const list = page.getByRole('dialog', { name: 'The 3D set changed. Look at 1 camera.' });
  await expect(list).toContainText('A shed was added.');
  await expect(list.getByRole('region', { name: 'Still fit' })).toContainText('5.1');
  await expect(list.getByRole('region', { name: 'Need a look' }).getByRole('listitem')).toContainText(/5\.2 Closer.*shed/);
  await page.screenshot({ path: test.info().outputPath('list.png') });
  // Looking changes nothing.
  expect(await shots()).toEqual(before);

  await list.getByRole('button', { name: 'Keep it' }).click();
  await expect(list.getByRole('region', { name: 'Still fit' })).toHaveCount(0);
  await expect.poll(async () => (await shots()).one.cameras[0].approvedRehearsal.keptIn).toBeTruthy();
  expect((await shots()).two).toEqual(before.two);

  await list.getByRole('button', { name: 'Open camera of 5.2' }).click();
  const room = page.getByRole('region', { name: 'Shot room' });
  await expect(room.getByText('Shot size', { exact: true })).toBeVisible();
  const news = await openNews(room);
  await expect(news.getByText('The 3D set changed')).toBeVisible();
  await expect(news.getByText('A shed was added.')).toBeVisible();
  await expect(news.getByText('Fix this before you approve.')).toBeVisible();
  await expect(news.getByText(/Approve it again/)).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('camera.png') });
  if (await page.getByRole('dialog', { name: 'More status' }).isVisible()) await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'All shots' }).click();
  await room.waitFor({ state: 'hidden' });

  // The scene's own button leads to the list too.
  await clickOnStage(lane.getByRole('button', { name: 'Check 1 camera of scene 5' }).first());
  await expect(list).toBeVisible();
  await page.keyboard.press('Escape');

  // Keeping is one step to undo.
  await undoButton(page).click();
  await expect(page.getByRole('button', { name: 'Yard: look at 2 cameras' })).toBeVisible();
  expect(await shots()).toEqual(before);

  // The list opens the approved camera, also when another one of the shot is in use.
  const [approved] = (await shots()).two.cameras;
  const copied = await request.post(`${base}/nodes/${previsId}/shots/two/cameras`, { data: { copyOf: approved.id } });
  expect(copied.ok(), await copied.text()).toBeTruthy();
  expect((await shots()).two.inUse).not.toBe(approved.id);
  await clickOnStage(page.getByRole('button', { name: 'Yard: look at 2 cameras' }));
  await list.getByRole('button', { name: 'Open camera of 5.2' }).click();
  await expect(room).toBeVisible();
  await expect.poll(async () => (await shots()).two.inUse).toBe(approved.id);
});

test('a set is extended by what a shot needs, without moving anything, and the cameras are kept together', async ({ page, request, project }) => {
  test.slow();
  const { load, shots, placeId } = await film(page, request, project, ['ladder']);
  await openShot(page, 5, 1);
  const room = page.getByRole('region', { name: 'Shot room' });
  await room.getByRole('tab', { name: 'Camera', exact: true }).click();
  await expect(room.getByText('Shot size', { exact: true })).toBeVisible();
  const news = await openNews(room);
  await expect(news.getByText('Needs ladder')).toBeVisible();
  await news.getByRole('button', { name: 'Extend the set' }).click();
  const ask = page.getByRole('dialog', { name: 'Extend the 3D set of Yard' });
  await expect(ask.getByLabel('What does it need?')).toHaveValue('ladder');
  await expect(ask).toContainText('This may affect 2 approved cameras: Across, Closer.');
  await page.screenshot({ path: test.info().outputPath('extend.png') });

  // The first answer moves a crate, so it is refused.
  const ladder = { id: 'ladder', what: 'ladder, worn wood', center: [9, 1, 9], size: [0.5, 2, 0.1], turn: 0, solid: true, part: 'yard' };
  const crate = { id: 'yard.crate-0', what: 'crate 0', center: [-8, 0.5, -5], size: [1, 1, 1], turn: 0, solid: true, part: 'crates' };
  additions = [{ objects: [ladder, crate] }, { objects: [ladder] }];
  await ask.getByRole('button', { name: 'Extend the set' }).click();
  await expect(ask).toHaveCount(0);
  await expect.poll(async () => (await load()).builtPlaces[placeId].versions.length, { timeout: 90_000 }).toBe(2);
  expect(additions).toEqual([]);
  expect((await load()).builtPlaces[placeId].versions[1].note).toBe('Added: ladder');
  await expectNews(room, 'Needs ladder', false);
  // The camera says at once that it still fits.
  await expect((await openNews(room)).getByText('Nothing in its picture changed.')).toBeVisible();
  await expect((await openNews(room)).getByRole('button', { name: 'Keep camera 1' })).toBeVisible();
  if (await page.getByRole('dialog', { name: 'More status' }).isVisible()) await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'All shots' }).click();
  await room.waitFor({ state: 'hidden' });
  await clickOnStage(page.getByRole('button', { name: 'Yard: look at 2 cameras' }));
  const list = page.getByRole('dialog', { name: 'The 3D set changed. Every camera still fits.' });
  await expect(list).toContainText('A ladder was added.');
  await list.getByRole('button', { name: 'Keep all 2' }).click();
  await expect(page.getByRole('dialog', { name: 'Every approved camera fits the 3D set' })).toBeVisible();
  await expect.poll(async () => Object.values(await shots()).filter((shot: any) => shot.cameras[0].approvedRehearsal.keptIn).length).toBe(2);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: /^Yard: look at/ })).toHaveCount(0);
});
