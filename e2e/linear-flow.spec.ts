import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { caller, seedEditFilm } from './editFilm';
import { goToShots, openShot } from './steps';

test.use({ actionTimeout: 15_000, viewport: { width: 1440, height: 900 } });

async function open(page: Page, projectId: string) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/monitoring', (route) => route.fulfill({ json: { services: [] } }));
  await page.goto(`/?projectId=${projectId}&workspace=linear`);
}

/** Pairs of visible buttons in `area` that lie on top of each other. */
const overlaps = (page: Page, area: string) => page.locator(area).evaluate((root) => {
  const boxes = [...root.querySelectorAll('button')].map((button) => ({ name: button.getAttribute('aria-label') || button.textContent || '', box: button.getBoundingClientRect() }))
    .filter(({ box }) => box.width > 1 && box.height > 1);
  return boxes.flatMap((a, i) => boxes.slice(i + 1).filter((b) =>
    Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left) > 2 && Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top) > 2)
    .map((b) => `${a.name} / ${b.name}`));
});

test('a shot is deleted with its camera and takes, and undo brings it back', async ({ page, request, project }) => {
  test.setTimeout(120_000);
  const film = await seedEditFilm(caller(request), project);
  await open(page, project.id);
  await openShot(page, 1, 1);
  const room = page.getByRole('region', { name: 'Shot room' });
  await room.getByRole('button', { name: 'Mara waits, shot menu' }).click();
  await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Delete this shot and its 2 takes?' }).click();
  await expect(room.getByRole('button', { name: 'Her face, shot menu' })).toBeVisible();
  const state = async () => {
    const now = await film.read();
    return { plans: now.nodes[film.pier.id].shotList.map((plan: any) => plan.id).join(' '), takes: film.takes['p-wait'].filter((id) => now.nodes[id]).length,
      clip: now.timelines[film.timelineId].sequence.some((clip: any) => clip.shotId === film.shots['p-wait']) };
  };
  await expect.poll(state).toEqual({ plans: 'p-face p-lantern', takes: 0, clip: false });
  await page.getByRole('button', { name: /^Undo: deleted Mara waits/i }).click();
  await expect.poll(state).toEqual({ plans: 'p-wait p-face p-lantern', takes: 2, clip: true });
});

test('the board, the list and Edit count the same work', async ({ page, request, project }) => {
  test.setTimeout(120_000);
  const call = caller(request);
  const film = await seedEditFilm(call, project);
  await call('PATCH', `${film.base}/nodes/${film.boat.id}`, { shotList: [] });
  await open(page, project.id);
  await goToShots(page);
  await page.getByRole('button', { name: /^Left to do/ }).click();
  const list = page.getByRole('dialog', { name: 'Left to do' });
  await expect(list.getByText('Plan 1 scene')).toBeVisible();
  await expect(list.getByText('1 take to make')).toBeVisible();
  await expect(list.getByText(/no planned shots|no real video Take|Local single-user/)).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.getByRole('navigation', { name: 'Writing sections' }).getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page.locator('[data-section="edit"]').getByRole('button', { name: '1 shot needs a take' })).toBeVisible({ timeout: 40_000 });
});

test('a camera size is offered once and saved in the words the camera reads', async ({ page, request, project }) => {
  test.setTimeout(120_000);
  const film = await seedEditFilm(caller(request), project);
  await open(page, project.id);
  await openShot(page, 1, 2);
  const room = page.getByRole('region', { name: 'Shot room' });
  await room.getByRole('tab', { name: /^(Previs|Camera)$/ }).click();
  const sizes = room.getByRole('group', { name: 'Shot type' });
  await expect(sizes.getByRole('button', { name: /^close.up$/i })).toHaveCount(1);
  await expect(sizes.getByRole('button', { name: 'Close-up', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await sizes.getByRole('button', { name: 'Wide', exact: true }).click();
  await expect.poll(async () => (await film.read()).nodes[film.previs.id].previsShots['p-face'].camera.shotType).toBe('wide_establishing');
});

for (const width of [390, 768, 1024, 1440]) {
  test(`the header and the player fit at ${width} px`, async ({ page, request, project }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 844 });
    await seedEditFilm(caller(request), project);
    await open(page, project.id);
    if (width < 768) {
      await page.getByRole('button', { name: /^Step: / }).click();
      await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();
    } else await page.getByRole('navigation', { name: 'Writing sections' }).getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(page.locator('[data-section="edit"]').getByRole('button', { name: 'Play', exact: true })).toBeEnabled({ timeout: 40_000 });
    expect(await overlaps(page, '[data-section="edit"] [role="toolbar"][aria-label="Edit the shot and play the film"]')).toEqual([]);
    expect(await overlaps(page, '.studio-header')).toEqual([]);
    expect((await page.locator('.studio-header').boundingBox())!.height).toBeLessThanOrEqual(57);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.screenshot({ path: test.info().outputPath(`edit-${width}.png`) });
  });
}
