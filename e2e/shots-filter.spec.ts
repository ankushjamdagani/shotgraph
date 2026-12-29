import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { caller, cutScroller, expectFramesLanded, seedEditFilm } from './editFilm';
import { clickOnStage, goToShots, sceneTool } from './steps';

test.use({ actionTimeout: 15_000, viewport: { width: 1440, height: 870 } });

async function board(page: Page, projectId: string, reducedMotion: 'reduce' | 'no-preference' = 'reduce') {
  await page.emulateMedia({ reducedMotion });
  await page.route('**/api/monitoring', (route) => route.fulfill({ json: { services: [] } }));
  await page.goto(`/?projectId=${projectId}&workspace=linear`);
  await goToShots(page);
  const group = page.getByRole('radiogroup', { name: 'Show shots' });
  const all = group.getByRole('radio', { name: /^All, / });
  await expect(all).toBeInViewport();
  return {
    all,
    camera: group.getByRole('radio', { name: 'Needs a camera, 2 shots' }),
    take: group.getByRole('radio', { name: 'Needs a take, 3 shots' }),
  };
}

test('filters count the whole film and put away scenes that need nothing', async ({ page, request, project }) => {
  await seedEditFilm(caller(request), project);
  const { all, camera, take } = await board(page, project.id);
  const first = page.locator('[data-lane-index="0"]');
  const second = page.locator('[data-lane-index="1"]');
  await expect(all).toBeChecked();
  await expect(take).toBeEnabled();
  await camera.click();
  await expect(first).toHaveAttribute('inert', '');
  await expect(first.locator('[data-scene-card]')).toBeHidden();
  await expect(first.locator('[data-shot-frame]').first()).toBeHidden();
  await expect(second.getByRole('button', { name: /^Open shot/ })).toHaveCount(2);
  await second.getByRole('button', { name: 'Tools for scene 2' }).click({ trial: true });
  await expect(page.locator('[data-film-stage]').getByRole('status').filter({ hasText: '2 shots in 1 scene' })).toHaveCount(1);

  await take.click();
  await expect(first.locator('[data-scene-card]')).toBeVisible();
  await expect(second.locator('[data-scene-card]')).toBeVisible();
  for (const id of ['p-wait', 'p-face', 'p-lantern', 'p-rope', 'p-away']) {
    await expect(page.locator(`[data-shot-frame="${id}"]`)).toHaveCSS('opacity', ['p-wait', 'p-face'].includes(id) ? '0.25' : '1');
  }
  await camera.click();
  await clickOnStage(second.getByRole('button', { name: /^Open shot 1, Untying/ }), { x: 12, y: 10 });
  await expect(page.getByRole('region', { name: 'Shot room' })).toBeVisible();
});

test('folding a scene away saves its open settings, and a camera they make outdated brings it back', async ({ page, request, project }) => {
  const { read, pier } = await seedEditFilm(caller(request), project);
  const { camera } = await board(page, project.id);
  const first = page.locator('[data-lane-index="0"]');
  await sceneTool(page, 1, 'Scene settings');
  const panel = page.getByRole('group', { name: 'Scene 1 settings' });
  await panel.getByRole('textbox', { name: 'Ends with' }).fill('The pier is dark');
  await camera.click();
  await expect(panel).toBeHidden();
  await expect.poll(async () => (await read()).nodes[pier.id].artifacts.continuity?.exitingState).toBe('The pier is dark');
  await expect(first.getByRole('button', { name: 'Check 1 camera of scene 1' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Needs a camera, 3 shots' })).toBeChecked();
});

test('keyboard filtering and Next to a folded scene', async ({ page, request, project }) => {
  const call = caller(request);
  const { base, read, pier } = await seedEditFilm(call, project);
  // An unfinished description puts the first scene ahead of the cameras in Next.
  const plans = (await read()).nodes[pier.id].shotList;
  await call('PATCH', `${base}/nodes/${pier.id}`, {
    shotList: plans.map((plan: { id: string }) => plan.id === 'p-wait' ? { ...plan, action: '' } : plan),
  });
  const { all, camera } = await board(page, project.id);
  await all.focus();
  await page.keyboard.press('ArrowRight');
  await expect(camera).toBeFocused();
  await page.keyboard.press('Space');
  await expect(camera).toBeChecked();
  const first = page.locator('[data-lane-index="0"] [data-scene-card]');
  await expect(first).toBeHidden();
  await page.getByRole('button', { name: 'Next: Describe 1 shot' }).click();
  await expect(all).toBeChecked();
  await expect(first).toBeVisible();
});

test('the filtered board restores every frame for its landing in Edit', async ({ page, request, project }) => {
  test.setTimeout(120_000);
  await seedEditFilm(caller(request), project);
  const { camera } = await board(page, project.id, 'no-preference');
  await clickOnStage(camera);
  await expect(page.locator('[data-lane-index="0"] [data-scene-card]')).toBeHidden();
  await page.getByRole('navigation', { name: 'Writing sections' }).getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page.locator('[data-section="edit"]').getByRole('button', { name: 'Play', exact: true })).toBeEnabled({ timeout: 40_000 });
  const scrollTo = await cutScroller(page);
  await scrollTo(-0.1);
  await expect(camera).toBeChecked();
  await expect(page.locator('[data-lane-index="0"]')).toHaveAttribute('inert', '');
  await expectFramesLanded(page, scrollTo);
});

test('a line no shot shows stands among the frames as one to make, and makes it', async ({ page, request, project }) => {
  const call = caller(request);
  const { base, read, pier } = await seedEditFilm(call, project);
  const heard = (await read()).nodes[pier.id].shotList.map((plan: { beatIds?: string[] }) => ({ ...plan, beatIds: [] }));
  await call('PATCH', `${base}/nodes/${pier.id}`, { shotList: heard });
  await board(page, project.id);
  const lane = page.locator('[data-lane-index="0"]');
  await expect(page.getByRole('button', { name: 'Next: Cover 1 script line' })).toBeVisible();
  await lane.getByRole('button', { name: 'Cover 1 script line of scene 1' }).click();
  const missing = lane.getByRole('button', { name: 'Add a shot for “You came back.”' });
  await expect(missing).toBeFocused();
  await missing.click();
  await expect(missing).toHaveCount(0);
  await expect(lane.getByRole('button', { name: /^Open shot/ })).toHaveCount(4);
});
