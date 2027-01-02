import { cameraOf } from './cameras';
import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { caller, clip, fakeVideoProvider, seedEditFilm, useFakeProvider } from './editFilm';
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
  const sizes = room.getByRole('group', { name: 'How close' });
  await expect(sizes.getByRole('button', { name: /^close.up$/i })).toHaveCount(1);
  await expect(sizes.getByRole('button', { name: 'Close-up', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await sizes.getByRole('button', { name: 'Wide', exact: true }).click();
  await expect.poll(async () => cameraOf((await film.read()).nodes[film.previs.id].previsShots['p-face']).camera.shotType).toBe('wide_establishing');
});

for (const width of [390, 768, 1024, 1440]) {
  test(`the header and the player fit at ${width} px`, async ({ page, request, project }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 844 });
    await seedEditFilm(caller(request), project);
    await open(page, project.id);
    if (width < 640) await page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: 'Film' }).click();
    else await page.getByRole('navigation', { name: 'Writing sections' }).getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(page.locator('[data-section="edit"]').getByRole('button', { name: 'Play', exact: true })).toBeEnabled({ timeout: 40_000 });
    expect(await overlaps(page, '[data-section="edit"] [role="toolbar"]:not([aria-label="Tools"])')).toEqual([]);
    expect(await overlaps(page, '.studio-header')).toEqual([]);
    expect((await page.locator('.studio-header').boundingBox())!.height).toBeLessThanOrEqual(57);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.screenshot({ path: test.info().outputPath(`edit-${width}.png`) });
  });
}

test('the room walks the film: one note makes another take, and what fits leads to the next shot', async ({ page, request, project, ports }) => {
  test.setTimeout(150_000);
  const provider = await fakeVideoProvider(ports.comfy, clip(120, 3));
  try {
    const call = caller(request);
    const film = await seedEditFilm(call, project);
    await useFakeProvider(call, film.base);
    await open(page, project.id);
    await openShot(page, 1, 1);
    const room = page.getByRole('region', { name: 'Shot room' });
    const tab = (name: string) => room.getByRole('tablist', { name: 'Shot steps' }).getByRole('tab', { name, exact: true });
    await expect(tab('Take')).toHaveAttribute('aria-selected', 'true');
    for (const name of ['Plan', 'Camera', 'Frame', 'Take']) await expect(tab(name)).toHaveAccessibleDescription('Done');
    const takes = room.getByRole('group', { name: 'Takes of this shot' });
    await expect(takes.getByRole('button', { name: 'Take 1 of 2' })).toBeVisible();
    await expect(room.getByRole('status').filter({ hasText: 'In the film' })).toBeVisible();

    // The room has its own player.
    const player = room.getByRole('group', { name: 'Player of Take 1' });
    await expect(player.getByText('0:00 / 0:06')).toBeVisible();
    await player.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(player.getByRole('button', { name: 'Pause' })).toBeVisible();
    await player.getByRole('slider', { name: 'Time' }).fill('5');
    await expect(player.getByText('0:05 / 0:06')).toBeVisible();

    await expect(page.locator('[data-lane-index="0"] [aria-label^="Open shot "]')).toHaveCount(3);
    // The shot menu navigates between shots of the film.
    const stepShot = async (item: 'Previous shot' | 'Next shot') => {
      await room.getByRole('button', { name: /shot menu$/ }).click();
      await page.getByRole('menuitem', { name: item, exact: true }).click();
    };
    await stepShot('Next shot');
    await expect(room.getByRole('button', { name: 'Her face, shot menu' })).toBeVisible();
    await expect(tab('Take')).toHaveAccessibleDescription('Done');
    await stepShot('Next shot');
    // This one has a camera only.
    await expect(room.getByRole('button', { name: 'The lantern goes out, shot menu' })).toBeVisible();
    await expect(tab('Frame')).toHaveAttribute('aria-selected', 'true');
    await expect(room.getByRole('button', { name: 'Make the frame', exact: true })).toBeVisible();
    await stepShot('Next shot');
    await expect(tab('Plan')).toHaveAttribute('aria-selected', 'true');
    await expect(tab('Frame')).toHaveAttribute('aria-disabled', 'true');
    for (let back = 0; back < 2; back += 1) await stepShot('Previous shot');
    await expect(room.getByRole('button', { name: 'Her face, shot menu' })).toBeVisible();
    await tab('Take').click();

    await room.getByLabel('What should be different?').fill('She turns away more slowly.');
    await expect(room.getByText(/runs on your own server/)).toBeVisible();
    await room.getByRole('button', { name: 'Make another take', exact: true }).click();
    await expect.poll(() => provider.prompts.length).toBe(1);
    expect(provider.prompts[0]).toContain('She turns away more slowly.');
    provider.release();
    await expect(takes.getByRole('button', { name: 'Take 2 of 2' })).toBeVisible({ timeout: 30_000 });
    await expect(room.getByLabel('What should be different?')).toHaveValue('');
    await room.getByRole('button', { name: 'Use take 2, go to shot 3' }).click();
    await expect(tab('Frame')).toHaveAttribute('aria-selected', 'true');
    await expect(room.getByRole('button', { name: 'The lantern goes out, shot menu' })).toBeVisible();
    const face = (await film.read()).nodes[film.shots['p-face']];
    expect(JSON.stringify(face)).not.toContain('She turns away more slowly.');
  } finally {
    await provider.close();
  }
});

test('Export says how much of the film is there and leads to what is missing', async ({ page, request, project }) => {
  test.setTimeout(150_000);
  const call = caller(request);
  const film = await seedEditFilm(call, project);
  await call('PATCH', `${film.base}/nodes/${film.boat.id}`, { shotList: [] });
  await open(page, project.id);
  const panel = page.getByRole('dialog', { name: 'Export' });
  const openPanel = () => page.getByRole('button', { name: 'Export', exact: true }).click();
  await openPanel();
  await expect(panel.getByText(/^5\.5 of [\d.]+ seconds have a real take\.$/)).toBeVisible();
  await expect(panel.getByRole('list', { name: 'What the film shows' }).getByRole('listitem').filter({ hasText: 'Takes' })).toContainText('5.5 s');
  await expect(panel.getByRole('button', { name: 'Export a draft' })).toBeEnabled();
  await expect(panel.getByRole('radio')).toHaveCount(0);

  await panel.getByRole('button', { name: 'Make: 1 shot needs a take' }).click();
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Shot room' }).getByRole('button', { name: 'The lantern goes out, shot menu' })).toBeVisible();

  await openPanel();
  await panel.getByRole('button', { name: 'Plan: Scene 2 has no shots' }).click();
  await expect(page.getByRole('region', { name: 'Shot room' })).toHaveCount(0);
  await expect(page.locator('[data-lane-index="1"]')).toBeInViewport();

  await openPanel();
  await panel.getByRole('button', { name: 'Choose: Mara has no voice' }).click();
  await expect(page.getByRole('region', { name: 'Mara', exact: true })).toBeVisible();
});

test('Find reaches a shot, a scene, a person, a line and an action by their words', async ({ page, request, project }) => {
  test.setTimeout(150_000);
  await seedEditFilm(caller(request), project);
  await open(page, project.id);
  const find = page.getByRole('dialog', { name: 'Find' });
  await expect(page.getByRole('main', { name: 'Writing document' })).toBeVisible();
  const search = async (text: string) => {
    await page.keyboard.press('ControlOrMeta+k');
    await find.getByRole('combobox').fill(text);
  };
  await search('lantern');
  await expect(find.getByRole('group', { name: 'Shots' }).getByRole('option')).toHaveText(['The lantern goes outScene 1, shot 3Needs a frame']);
  await expect(find.getByRole('group', { name: 'Do' }).getByRole('option')).toHaveText([/^Make a frame of The lantern goes out/]);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('region', { name: 'Shot room' }).getByRole('button', { name: 'The lantern goes out, shot menu' })).toBeVisible();

  await search('unties');
  await find.getByRole('option', { name: /She unties the boat/ }).click();
  await expect(page.getByRole('region', { name: 'Shot room' })).toHaveCount(0);
  await expect(page.locator('[data-beat-id="boat_1"]')).toBeInViewport();

  await search('mara');
  await find.getByRole('group', { name: 'Cast and places' }).getByRole('option', { name: /^Mara/ }).click();
  await expect(page.getByRole('region', { name: 'Mara', exact: true })).toBeVisible();

  await search('scene 2');
  await find.getByRole('group', { name: 'Scenes' }).getByRole('option').click();
  await expect(page.locator('[data-lane-index="1"]')).toBeInViewport();

  await search('nothing like it');
  await expect(find.getByText('Nothing in this film is called that.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(find).toHaveCount(0);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the page is taken apart into Write, Shots and Film, and each one works with a thumb', async ({ page, request, project }) => {
    test.setTimeout(150_000);
    await seedEditFilm(caller(request), project);
    await open(page, project.id);
    const views = page.getByRole('navigation', { name: 'Views' });
    const view = (name: string) => views.getByRole('button', { name });
    const section = (name: string) => page.locator(`[data-section="${name}"]`);
    await expect(view('Write')).toHaveAttribute('aria-current', 'page');
    await expect(section('idea')).toBeVisible();
    await expect(section('scene')).toBeHidden();
    await expect(section('edit')).toBeHidden();

    // Shots: only the board, and nothing over its buttons.
    await view('Shots').click();
    await expect(section('scene')).toBeVisible();
    await expect(section('idea')).toBeHidden();
    await expect(section('edit')).toBeHidden();
    await expect(page.getByRole('toolbar', { name: 'Tools' })).toHaveCount(0);

    // The open shot has one header, and closes back to the board.
    await page.getByRole('button', { name: /^Open shot 1, Mara waits/ }).click();
    const room = page.getByRole('region', { name: 'Shot room' });
    await expect(room.getByRole('tab')).toHaveText(['Plan', 'Camera', 'Frame', 'Take']);
    await expect(page.getByRole('button', { name: 'Projects', exact: true })).toBeHidden();
    await expect(room.getByRole('button', { name: /^(Use take \d, go|Go) / })).toBeInViewport();
    await expect(views).toHaveCount(0);
    await room.getByRole('button', { name: 'All shots' }).click();
    await expect(room).toHaveCount(0);
    await expect(section('scene')).toBeVisible();

    // Film: watch, move along the film, try another take and put it in.
    await view('Film').click();
    await expect(section('scene')).toBeHidden();
    const takes = section('edit').getByRole('group', { name: 'Takes' });
    await expect(takes.getByRole('button')).toHaveText([/^Take 1In the film/, /^Take 2New, tap to try/]);
    await takes.getByRole('button', { name: /^Take 2/ }).click();
    await page.getByRole('button', { name: 'Use take 2 in the film' }).click();
    await expect(takes.getByRole('button', { name: /^Take 2/ })).toContainText('In the film');
    await section('edit').getByRole('button', { name: 'Next shot' }).click();
    await expect(section('edit').getByRole('region', { name: /^Shot 2, / })).toBeVisible();
    await section('edit').getByRole('slider', { name: 'Place in the film' }).fill('0');
    await section('edit').getByRole('button', { name: 'Open Mara waits' }).click();
    await room.getByRole('button', { name: 'All shots' }).click();
    await expect(view('Film')).toHaveAttribute('aria-current', 'page');
    await section('edit').getByRole('button', { name: 'Export a draft' }).click();
    await expect(page.getByRole('dialog', { name: 'Export' })).toBeVisible();
    await page.keyboard.press('Escape');

    // Every view is where it was left, and nothing is wider than the screen.
    await view('Write').click();
    await expect(section('idea')).toBeVisible();
    await page.getByRole('main', { name: 'Writing document' }).evaluate((main) => main.scrollTo(0, 600));
    await view('Film').click();
    await view('Write').click();
    await expect.poll(() => page.getByRole('main', { name: 'Writing document' }).evaluate((main) => main.scrollTop)).toBe(600);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  });
});
