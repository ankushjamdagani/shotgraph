import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { caller, cutScroller, expectMapLanded, seedEditFilm } from './editFilm';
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
  await expect(first.locator('[data-scene-card]')).toBeHidden();
  await expect(first.locator('[data-shot-frame]').first()).toBeHidden();
  await expect(second.getByRole('button', { name: /^Open shot/ })).toHaveCount(2);
  await second.getByRole('button', { name: 'Tools for scene 2' }).click({ trial: true });
  await expect(page.locator('[data-film-stage]').getByRole('status').filter({ hasText: '2 shots in 1 scene' })).toHaveCount(1);

  await take.click();
  await expect(first.locator('[data-scene-card]')).toBeVisible();
  await expect(second.locator('[data-scene-card]')).toBeVisible();
  for (const id of ['p-wait', 'p-face', 'p-lantern', 'p-rope', 'p-away']) {
    await expect(page.locator(`[data-shot-frame="${id}"]`)).toBeVisible({ visible: !['p-wait', 'p-face'].includes(id) });
  }
  await camera.click();
  await clickOnStage(second.getByRole('button', { name: /^Open shot 1, Untying/ }));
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
  // The shot whose description went has a take made from the old one.
  await expect(page.getByRole('radio', { name: 'Waiting for you, 1 shot' })).toBeFocused();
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

test('the filtered board sends every shot of the film into Edit', async ({ page, request, project }) => {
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
  await expectMapLanded(page, scrollTo);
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

/** Leaves the third shot with two cameras and none approved, so that it waits for somebody. */
async function twoCameras(call: ReturnType<typeof caller>, base: string, read: () => Promise<any>) {
  const previs = (Object.values((await read()).nodes) as any[]).find((node) => node.stage === 'previs' && node.previsShots?.['p-lantern']);
  const shot = `${base}/nodes/${previs.id}/shots/p-lantern`;
  await call('POST', `${shot}/unapprove`);
  await call('POST', `${shot}/cameras`, { copyOf: previs.previsShots['p-lantern'].cameras[0].id });
  return async () => (await read()).nodes[previs.id].previsShots['p-lantern'];
}

test('Waiting for you shows only what a person decides, and one of two cameras is approved on its card', async ({ page, request, project }) => {
  test.setTimeout(90_000);
  const call = caller(request);
  const { base, read } = await seedEditFilm(call, project);
  const lantern = await twoCameras(call, base, read);
  await board(page, project.id);
  await page.getByRole('radio', { name: 'Waiting for you, 1 shot' }).click();
  const lane = page.locator('[data-lane-index="0"]');
  await expect(lane.getByRole('button', { name: /^Open shot/ })).toHaveCount(1);
  await expect(lane.getByText('1 of 3 shots')).toBeVisible();
  await expect(page.locator('[data-lane-index="1"]')).toBeHidden();
  // The map keeps the whole film, and puts out what the filter leaves out.
  await expect(page.locator('[data-film-stage] [data-map-bar]')).toHaveCount(5);
  await expect(page.locator('[data-film-stage] [data-map-left]')).toHaveCount(4);

  await lane.getByRole('button', { name: 'Pick a camera for shot 3 of scene 1' }).click();
  await expect(lane.getByRole('group', { name: 'Cameras of shot 3 of scene 1' })).toContainText('Camera 1 of 2');
  await lane.getByRole('button', { name: 'Next camera of shot 3 of scene 1' }).click();
  // Nobody has approved it, so its picture is drawn now.
  await expect(page.locator('[data-shot-frame="p-lantern"] img')).toHaveAttribute('src', /^data:image/, { timeout: 20_000 });
  // Refused once, trying again approves the same camera and not the one in use.
  let refuse = true;
  await page.route('**/cameras/*/approve', async (route) => {
    if (!refuse) return route.continue();
    refuse = false;
    await route.fulfill({ status: 422, json: { error: 'The camera is inside a wall.' } });
  });
  await lane.getByRole('button', { name: 'Approve camera 2 of shot 3 of scene 1' }).click();
  await lane.getByRole('button', { name: 'Try shot 3 of scene 1 again' }).click();
  await expect.poll(async () => {
    const { approved, cameras } = await lantern();
    return cameras.find((camera: any) => camera.id === approved)?.number;
  }, { timeout: 30_000 }).toBe(2);
  // Nothing waits any more, so the board lets go of the filter.
  await expect(page.getByRole('radio', { name: 'All, 5 shots' })).toBeChecked();
});

test('takes are gone through and played on their card, and a scene plays from card to card', async ({ page, request, project }) => {
  test.setTimeout(90_000);
  const { read } = await seedEditFilm(caller(request), project);
  await board(page, project.id);
  const lane = page.locator('[data-lane-index="0"]');
  const takes = lane.getByRole('group', { name: 'Takes of shot 1 of scene 1' });
  await lane.getByRole('button', { name: /^Open shot 1,/ }).hover();
  const before = await takes.getByRole('button', { name: /^Take variant/ }).getAttribute('aria-label');
  const by = before!.endsWith('Take 1') ? 'Next' : 'Previous';
  await takes.getByRole('button', { name: `${by} take of shot 1 of scene 1` }).click();
  const use = lane.getByRole('button', { name: /^Use take \d of shot 1/ });
  const revision = (await read()).revision;
  await use.click();
  await expect(use).toHaveCount(0);
  await expect.poll(async () => (await read()).revision).toBeGreaterThan(revision);
  await expect(takes.getByRole('button', { name: /^Take variant/ })).not.toHaveAccessibleName(before!);

  await lane.getByRole('button', { name: 'Play shot 1 of scene 1' }).click();
  const playing = page.locator('[data-card-playing]');
  await expect(playing.locator('video')).toHaveJSProperty('paused', false);
  await lane.getByRole('button', { name: 'Pause shot 1 of scene 1' }).click();
  await expect(playing).toHaveCount(0);

  // From the keyboard the focus goes to Pause and comes back, and nothing under the player can be reached.
  await lane.getByRole('button', { name: 'Play shot 1 of scene 1' }).focus();
  await page.keyboard.press('Enter');
  await expect(lane.getByRole('button', { name: 'Pause shot 1 of scene 1' })).toBeFocused();
  expect(await lane.getByRole('button', { name: /^Open shot 1,/ }).evaluate((el) => el.closest('[inert]') !== null)).toBe(true);
  await page.keyboard.press('Enter');
  await expect(lane.getByRole('button', { name: 'Play shot 1 of scene 1' })).toBeFocused();

  // Looking at the camera does not take the card's other controls away.
  const camera = lane.getByRole('button', { name: 'See the camera of shot 1 of scene 1' });
  await camera.click();
  await expect(camera).toHaveAttribute('aria-pressed', 'true');
  await camera.click();
  await expect(takes.getByRole('button', { name: /^Take variant/ })).toBeVisible();

  await lane.getByRole('button', { name: 'Play scene 1' }).click();
  await expect(lane.getByRole('button', { name: 'Pause shot 1 of scene 1' })).toBeVisible();
  await expect(lane.getByRole('button', { name: 'Pause shot 2 of scene 1' })).toBeVisible({ timeout: 20_000 });
  await expect(playing).toHaveCount(1);
  await lane.getByRole('button', { name: 'Stop scene 1' }).click();
  await expect(playing).toHaveCount(0);
});

test('the map shows a scene when it is pointed at, and goes to it, on the board and in the shot room', async ({ page, request, project }) => {
  await seedEditFilm(caller(request), project);
  await board(page, project.id);
  const map = page.locator('[data-film-stage]').getByRole('navigation', { name: 'Map of the film' });
  const second = map.getByRole('button', { name: /^Go to scene 2,/ });
  await second.hover();
  const away = map.getByRole('button', { name: /^Go to shot 2 of scene 2, Away from the pier/ });
  await expect(away).toBeVisible();
  await away.click();
  await expect(page.getByRole('button', { name: /^Open shot 2, Away from the pier/ })).toBeFocused();
  await expect(away).toHaveCount(0);

  // From the keyboard: along the scenes, down into the preview, and out again.
  await map.getByRole('button', { name: /^Go to scene 1,/ }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(second).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(map.getByRole('button', { name: /^Go to shot 1 of scene 2/ })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(away).toHaveCount(0);
  await expect(second).toBeFocused();

  await page.getByRole('button', { name: /^Open shot 1, Mara waits/ }).click();
  const room = page.getByRole('region', { name: 'Shot room' });
  await room.getByRole('button', { name: /^Go to scene 2,/ }).click();
  await expect(room.getByRole('button', { name: 'Untying the rope, shot menu' })).toBeVisible();
});
