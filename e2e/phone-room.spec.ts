import type { Page } from '@playwright/test';
import { cameraOf } from './cameras';
import { caller, clip, fakeVideoProvider, seedEditFilm, useFakeProvider } from './editFilm';
import { expect, test } from './fixtures';
import { cameraControls, cameraDial } from './steps';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, actionTimeout: 15_000 });

const shoot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(`${name}.png`) });
const sheet = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true });

/** Opens Shots on a phone that answers `motion` when it is asked to share how it moves. */
async function open(page: Page, projectId: string, motion: 'granted' | 'denied' = 'granted') {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/monitoring', (route) => route.fulfill({ json: { services: [] } }));
  await page.addInitScript((answer) => {
    (window.DeviceOrientationEvent as any).requestPermission = async () => answer;
  }, motion);
  await page.goto(`/?projectId=${projectId}&workspace=linear`);
  await page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: 'Shots' }).click();
  return page.getByRole('region', { name: 'Shot room' });
}

/** Holds the phone upright and turned this far to the left. */
const hold = (page: Page, alpha: number) => page.evaluate((angle) => {
  window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: angle, beta: 90, gamma: 0 }));
}, alpha);
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
/** Which way a camera looks, in degrees to the left of straight ahead. */
const looks = ({ position, target }: { position: number[]; target: number[] }) => (Math.atan2(position[0] - target[0], position[2] - target[2]) * 180) / Math.PI;

test('Shots: two side by side, the filter, the scenes and what a scene can do', async ({ page, request, project }) => {
  test.setTimeout(90_000);
  await seedEditFilm(caller(request), project);
  await open(page, project.id);
  const shots = page.getByRole('group', { name: 'Show shots' });
  await expect(shots.getByRole('button', { name: /^All/ })).toHaveText('All 5');
  const first = page.getByRole('button', { name: /^Open shot 1, Mara waits/ }), second = page.getByRole('button', { name: /^Open shot 2, Her face/ });
  const [left, right] = [(await first.boundingBox())!, (await second.boundingBox())!];
  expect(Math.abs(left.y - right.y)).toBeLessThan(2);
  expect(right.x + right.width).toBeLessThanOrEqual(390);

  await shots.getByRole('button', { name: 'Filter' }).click();
  await sheet(page, 'Show').getByRole('button', { name: /^Needs take/ }).click();
  await expect(sheet(page, 'Show')).toHaveCount(0);
  await expect(first).toBeHidden();
  await expect(shots.getByRole('button', { name: 'Filter: Needs take' })).toBeVisible();
  await shots.getByRole('button', { name: /^All/ }).click();

  await page.getByRole('button', { name: 'Scene 1 of 2' }).click();
  await shoot(page, 'scenes');
  await sheet(page, 'Scenes').getByRole('button', { name: /^2/ }).click();
  await expect(page.getByRole('button', { name: 'Scene 2 of 2' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Open shot 1, Untying the rope/ })).toBeInViewport();

  // Its next job has no button here, so it comes first in the menu.
  await page.getByRole('button', { name: 'Tools for scene 2' }).click();
  await expect(page.getByRole('menuitem').first()).toHaveAccessibleName(/camera/i);
  await page.keyboard.press('Escape');
  await fits(page);
});

test('a shot goes from its plan to a take, with the phone as its camera', async ({ page, request, project, ports }) => {
  test.setTimeout(150_000);
  const provider = await fakeVideoProvider(ports.comfy, clip(120, 3));
  try {
    const call = caller(request);
    const film = await seedEditFilm(call, project);
    await useFakeProvider(call, film.base);
    const room = await open(page, project.id);
    const press = (name: string | RegExp) => room.getByRole('button', { name, exact: typeof name === 'string' }).click();
    await page.getByRole('button', { name: /^Open shot 3, The lantern/ }).click();
    await expect(page.getByRole('navigation', { name: 'Views' })).toHaveCount(0);

    // Its shot menu navigates between shots and back to All shots.
    await press(/shot menu$/);
    await page.getByRole('menuitem', { name: 'Previous shot' }).click();
    await expect(room.getByRole('button', { name: '2 Her face', exact: true })).toBeVisible();
    await press(/shot menu$/);
    await page.getByRole('menuitem', { name: 'Previous shot' }).click();
    await expect(room.getByRole('button', { name: '1 Mara waits', exact: true })).toBeVisible();
    await press(/shot menu$/);
    await expect(page.getByRole('menuitem', { name: 'Previous shot' })).toBeDisabled();
    await page.getByRole('menuitem', { name: 'All shots' }).click();
    await page.getByRole('button', { name: 'Scene 1 of 2' }).click();
    await sheet(page, 'Scenes').getByRole('button', { name: /^2/ }).click();
    await page.getByRole('button', { name: /^Open shot 1, Untying the rope/ }).click();

    // The name is written in the header, which stays.
    await press('Untying the rope, shot menu');
    await page.getByRole('menuitem', { name: 'Rename' }).click();
    await expect(room.getByRole('textbox', { name: 'Shot title' })).toBeVisible();
    await page.waitForTimeout(300);
    await expect(room.getByRole('textbox', { name: 'Shot title' })).toBeFocused();
    await page.keyboard.press('Enter');

    // While somebody writes there is the picture, the field and the way out.
    await room.getByRole('tab', { name: 'Plan', exact: true }).click();
    // Turned on its side, a drawing is still there.
    await press('New picture');
    await page.getByRole('menuitem', { name: 'Draw it myself' }).click();
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(room.getByRole('button', { name: 'Thin', exact: true })).toBeVisible();
    await room.locator('canvas').first().evaluate((canvas) => { canvas.dataset.same = 'yes'; });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(room.locator('canvas[data-same]')).toHaveCount(1);
    await press('Cancel');
    const words = room.locator('#room-plan-action');
    await words.click();
    await expect(room.getByRole('tablist', { name: 'Shot steps' })).toBeHidden();
    await words.fill('She unties the rope with cold hands.');
    await expect(words).toBeInViewport({ ratio: 0.9 });
    // The keyboard of an iPhone lies over the page and moves it up; the page only hears what is left of it.
    await page.evaluate(() => {
      const view = window.visualViewport!;
      Object.defineProperties(view, { height: { configurable: true, value: 508 }, offsetTop: { configurable: true, value: 40 } });
      view.dispatchEvent(new Event('resize'));
    });
    const seen = async (what: ReturnType<typeof room.locator>) => { const box = (await what.boundingBox())!; return box.y >= 40 && box.y + box.height <= 548; };
    await expect.poll(() => seen(words)).toBe(true);
    expect(await seen(room.getByRole('button', { name: 'Done', exact: true }))).toBe(true);
    await shoot(page, 'typing');
    await page.evaluate(() => {
      const view = window.visualViewport as any;
      delete view.height; delete view.offsetTop;
      view.dispatchEvent(new Event('resize'));
    });
    await press('Done');
    await expect(room.getByRole('tablist', { name: 'Shot steps' })).toBeVisible();
    await fits(page);

    await room.getByRole('tab', { name: 'Camera', exact: true }).click();
    await cameraControls(room);
    const [previs] = Object.values((await film.read()).nodes).filter((node: any) => node.stage === 'previs' && node.previsShots?.['p-rope']) as any[];
    const camera = async () => cameraOf((await film.read()).nodes[previs.id].previsShots['p-rope']);
    await room.getByRole('group', { name: 'How close' }).getByRole('button', { name: 'Close-up', exact: true }).click();
    await expect.poll(async () => (await camera()).camera.shotType).toBe('close_up');

    // From above the picture goes into the corner, and a press on it brings it back.
    await cameraDial(room, 'From above');
    await expect(room.getByRole('group', { name: 'From above' })).toBeVisible();
    await shoot(page, 'from-above');
    await press('Back to the picture');
    await expect(room.getByRole('group', { name: 'From above' })).toHaveCount(0);

    // The phone says why it will ask, then it is the camera.
    await cameraDial(room, 'Movement');
    await room.getByRole('spinbutton', { name: 'Seconds' }).fill('6');
    await press('Done');
    await press('Record a move');
    await shoot(page, 'asks');
    await sheet(page, 'Use your phone as the camera').getByRole('button', { name: 'Turn the phone' }).click();
    await expect(room.getByRole('status').filter({ hasText: 'Recording' })).toBeVisible();
    // Over north, which is no jump.
    await hold(page, 10);
    await page.waitForTimeout(300);
    await hold(page, 350);
    await page.waitForTimeout(300);
    await hold(page, 340);
    const pad = (await room.getByRole('group', { name: 'Walk' }).boundingBox())!;
    await page.mouse.move(pad.x + pad.width / 2, pad.y + pad.height / 2);
    await page.mouse.down();
    await page.mouse.move(pad.x + pad.width / 2, pad.y + 4, { steps: 3 });
    await page.waitForTimeout(700);
    await shoot(page, 'recording');
    // On its side it is wider than a phone, and goes on recording.
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(room.getByRole('status').filter({ hasText: 'Recording' })).toBeVisible();
    await hold(page, 300);
    await page.waitForTimeout(700);
    await shoot(page, 'recording-sideways');
    await page.mouse.up();
    await press('Stop and keep it');
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(room.getByRole('button', { name: 'Record again' })).toBeVisible();
    await expect(room.getByRole('heading', { name: 'In words' })).toBeVisible();
    await shoot(page, 'recorded');
    await expect.poll(async () => (await camera()).camera.path?.keys.length ?? 0).toBeGreaterThan(5);
    const { keys } = (await camera()).camera.path;
    expect(looks(keys[0]) - looks(keys.at(-1))).toBeGreaterThan(66);
    expect(looks(keys[0]) - looks(keys.at(-1))).toBeLessThan(74);
    expect(Math.hypot(keys.at(-1).position[0] - keys[0].position[0], keys.at(-1).position[2] - keys[0].position[2])).toBeGreaterThan(0.3);
    expect(keys.at(-1).position[1]).toBeCloseTo(keys[0].position[1], 5);

    // Twice more on its side, turned upright in the middle: one recording never ends another. Escape stops and keeps it.
    for (const angle of [20, 40]) {
      await page.setViewportSize({ width: 844, height: 390 });
      await press('Record again');
      await hold(page, 0);
      await page.setViewportSize({ width: 390, height: 844 });
      await hold(page, angle);
      await page.waitForTimeout(700);
      await expect(room.getByRole('status').filter({ hasText: 'Recording' })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(room.getByRole('button', { name: 'Record again' })).toBeVisible();
      await expect.poll(async () => {
        const path = (await camera()).camera.path.keys;
        return Math.round((looks(path.at(-1)) - looks(path[0])) / 5) * 5;
      }).toBe(angle);
    }

    await press('Approve, go to the frame');
    await expect(room.getByRole('tab', { name: 'Frame', exact: true })).toHaveAttribute('aria-selected', 'true', { timeout: 40_000 });
    await room.getByLabel('Import a frame').setInputFiles({ name: 'start.png', mimeType: 'image/png', buffer: PNG });
    await shoot(page, 'frame');
    await room.getByRole('img', { name: 'Frame 1' }).tap();
    await expect(room.getByLabel('Note 1', { exact: true })).toBeFocused();
    await expect(room.getByRole('img', { name: 'Frame 1' })).toBeInViewport();
    await room.getByLabel('Note 1', { exact: true }).fill('Brighten');
    await room.getByLabel('Note 1', { exact: true }).blur();
    await press('Approve frame 1, go to the take');
    await press('Make the take');
    await expect.poll(() => provider.prompts.length, { timeout: 20_000 }).toBe(1);
    provider.release();
    await expect(room.getByRole('region', { name: 'Takes' }).getByRole('button', { name: 'Take 1' })).toBeVisible({ timeout: 30_000 });
    await expect(room.locator('[data-track]')).toHaveCSS('touch-action', 'none');
    await expect(room.getByLabel('For the whole take')).toHaveCSS('font-size', '16px');
    await shoot(page, 'take');
    await fits(page);
  } finally {
    await provider.close();
  }
});

test('a small phone that keeps its movement to itself records with fingers', async ({ page, request, project }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 360, height: 640 });
  const film = await seedEditFilm(caller(request), project);
  const room = await open(page, project.id, 'denied');
  await page.getByRole('button', { name: /^Open shot 3, The lantern/ }).click();
  for (const step of ['Plan', 'Camera', 'Frame', 'Take']) {
    await room.getByRole('tab', { name: step, exact: true }).click();
    await page.waitForTimeout(700);
    if (step === 'Plan') {
      const ways = room.getByRole('button', { name: 'Other ways to film it' });
      await expect(ways).toHaveText('Other ways');
      await ways.click();
      const panel = sheet(page, 'Other ways to film it');
      await expect(panel.getByLabel('Say what you want')).toHaveCSS('font-size', '16px');
      await fits(page);
      await panel.getByRole('button', { name: 'Done' }).click();
    }
    await shoot(page, `small-${step.toLowerCase()}`);
    await fits(page);
  }
  await room.getByRole('tab', { name: 'Camera', exact: true }).click();
  await cameraDial(room, 'Movement');
  await room.getByRole('button', { name: 'Record a move' }).click();
  await sheet(page, 'Use your phone as the camera').getByRole('button', { name: 'Turn the phone' }).click();
  await expect(room.getByText(/told not to share how it moves/)).toBeVisible();
  await expect(room.getByRole('button', { name: 'Turn the phone' })).toBeDisabled();

  await room.getByRole('button', { name: 'Record a move' }).click();
  await expect(room.getByText(/Drag the picture to look around/)).toBeVisible();
  await page.mouse.move(180, 250);
  await page.mouse.down();
  await page.mouse.move(260, 250, { steps: 4 });
  await page.waitForTimeout(400);
  await page.mouse.up();
  await shoot(page, 'small-recording');
  await room.getByRole('button', { name: 'Stop and keep it' }).click();
  await expect(room.getByRole('button', { name: 'Record again' })).toBeVisible();
  await expect.poll(async () => cameraOf((await film.read()).nodes[film.previs.id].previsShots['p-lantern']).camera.path?.keys.length ?? 0).toBeGreaterThan(2);
});
