import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect, createAsset } from './fixtures';

test.describe.configure({ mode: 'parallel' });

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
