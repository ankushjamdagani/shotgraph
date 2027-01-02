import { expect, type Locator, type Page } from '@playwright/test';

const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();

/** From a written premise to an empty story. Without a chosen look it gets the default one. */
export async function startStory(page: Page) {
  const skip = page.getByRole('button', { name: 'Skip to the story', exact: true });
  const write = page.getByRole('button', { name: 'Write it myself', exact: true });
  await skip.or(write).first().waitFor();
  if (await skip.isVisible()) await skip.click();
  await write.click();
}

/** Writes all three parts of the story. The opening is `synopsis`. */
export async function writeStory(page: Page, synopsis: string, { middle = 'Every night it gets harder to stay away.', ending = 'She answers.' } = {}) {
  await page.getByLabel(/^Opening: /).fill(synopsis);
  await page.getByLabel(/^Middle: /).fill(middle);
  await page.getByLabel(/^Ending: /).fill(ending);
}

/** From a written story to a script with one empty scene. */
export const startScript = (page: Page) => press(page, 'Write it myself');

type Kind = 'Look' | 'Story' | 'Screenplay' | 'Scene' | 'Previs' | 'Take' | 'Cut';
/** The switcher names the variant in use. `of` is the scene or shot it belongs to. */
export const variantPill = (page: Page, kind: Kind, of = '') =>
  page.getByRole('button', { name: new RegExp(`^${kind} variant${of && ` of ${of}`}: `) });
/** Chooses from the menu on a scene's line in Shots (1-based). */
export async function sceneTool(page: Page, scene: number, name: string | RegExp) {
  await clickOnStage(page.getByRole('button', { name: `Tools for scene ${scene}`, exact: true }));
  await page.getByRole('menuitem', { name }).click();
}
/** Opens the switcher or reuses it during a rename. */
export async function openVariants(page: Page, kind: Kind, of = '') {
  const box = page.getByRole('group', { name: `${kind} variants${of && ` of ${of}`}`, exact: true });
  if (!(await box.isVisible())) {
    // A scene or previs with nothing to choose from has no pill, only an item in the menu of its scene.
    if (of.startsWith('scene') && !(await variantPill(page, kind, of).isVisible())) await sceneTool(page, Number(of.slice(6)), `Variants of the ${kind.toLowerCase()}`);
    else await variantPill(page, kind, of).click();
    await expect(box).toBeVisible();
  }
  return box;
}
export const switchTo = async (page: Page, kind: Kind, name: string, of = '') =>
  (await openVariants(page, kind, of)).getByRole('button', { name: `Switch to ${kind.toLowerCase()} ${name}`, exact: true }).click();
export const newVariant = async (page: Page, kind: Kind, of = '') =>
  (await openVariants(page, kind, of)).getByRole('button', { name: `New ${kind.toLowerCase()}`, exact: true }).click();
/** Renames, duplicates, archives or deletes the variant in use. */
export async function actOnVariant(page: Page, kind: Kind, action: 'Rename' | 'Duplicate' | 'Archive' | 'Delete', of = '') {
  const box = await openVariants(page, kind, of);
  const current = box.getByRole('button', { pressed: true });
  await current.hover();
  const name = await current.getAttribute('title');
  await box.getByRole('group', { name: `Actions for ${name}`, exact: true }).getByRole('button', { name: action, exact: true }).click();
}
export async function renameVariant(page: Page, kind: Kind, name: string, of = '') {
  await actOnVariant(page, kind, 'Rename', of);
  const box = await openVariants(page, kind, of);
  const input = box.getByRole('textbox', { name: /^Rename / });
  await input.fill(name);
  await input.press('Enter');
  await expect(box.getByRole('button', { pressed: true })).toHaveAttribute('title', name);
  await page.keyboard.press('Escape');
}

/**
 * Clicks a button on the film stage once it stands still. When Playwright retries a click it scrolls the button to an
 * edge of the page, which can move a pinned frame out from under the pointer.
 */
export async function clickOnStage(button: Locator, position?: { x: number; y: number }) {
  let last = '';
  await expect.poll(async () => {
    const before = last;
    last = JSON.stringify(await button.boundingBox({ timeout: 1000 }).catch(() => null));
    return last !== 'null' && last === before;
  }, { intervals: [150], timeout: 30_000 }).toBe(true);
  await button.click({ position });
}

/** Chooses from the “More” menu at the end of the header. */
export async function fromMore(page: Page, item: string | RegExp) {
  await page.locator('header.studio-header').getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: item }).click();
}
export const switchTheme = (page: Page) => fromMore(page, /^(Light|Dark) theme$/);
/** The undo button of every workspace, in the header. */
export const undoButton = (page: Page) =>
  page.locator('header.studio-header, [aria-label="Shot room"] header').last().getByRole('button', { name: /^(Undo: |Nothing to undo)/ });

/** Turns the page to the film stage, whose scenes are only drawn there. */
export const goToShots = (page: Page) =>
  page.getByRole('navigation', { name: 'Writing sections' }).getByRole('button', { name: 'Shots', exact: true }).click();

/** Opens a shot's room from the film stage (1-based scene and shot). Leaves an open room first. */
export async function openShot(page: Page, scene: number, shot: number) {
  const room = page.getByRole('region', { name: 'Shot room' });
  if (await room.isVisible()) {
    await page.getByRole('button', { name: 'All shots' }).click();
    await room.waitFor({ state: 'hidden' });
  }
  await goToShots(page);
  const button = page.locator(`[data-lane-index="${scene - 1}"]`).getByRole('button', { name: new RegExp(`^Open shot ${shot},`) });
  // The description field covers the lower part of an undescribed shot, and Play the upper left corner of any.
  await clickOnStage(button, { x: 12, y: 50 });
  await room.waitFor();
}

/** Opens the camera's controls in the room. A shot whose place has no 3D set is set up by hand. */
export async function cameraControls(room: Locator) {
  const controls = room.locator('[data-camera-field="Shot size"]');
  const byHand = room.getByRole('button', { name: 'Set it up myself', disabled: false });
  // A planned set briefly offers manual setup too, while automatic setup starts.
  const missing = room.getByRole('heading', { name: /has no (3D set|place) yet$/ });
  await controls.or(missing).first().waitFor({ timeout: 30_000 });
  if (await missing.isVisible()) await byHand.click();
  await controls.waitFor({ timeout: 30_000 });
}

export async function cameraField(room: Locator, name: string) {
  const field = room.locator(`[data-camera-field="${name}"]`);
  const toggle = field.locator('button[aria-expanded]').first();
  if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  return field;
}

export async function selectInScene(room: Locator, name: string) {
  const sheet = room.getByRole('button', { name: 'In the scene', exact: true });
  const show = room.getByRole('button', { name: 'Show what is in the scene' });
  const phone = await sheet.isVisible();
  if (phone) await sheet.click();
  else if (await show.isVisible()) await show.click();
  const list = phone ? room.page().getByRole('dialog', { name: 'In the scene' }) : room;
  await list.locator('[data-scene-row]').filter({ has: room.page().getByText(name, { exact: true }) }).click();
  if (phone) await expect(list).toBeHidden();
}

/** Picks something from the camera's "…" menu. */
export async function cameraMore(room: Locator, item: string) {
  await room.getByRole('button', { name: 'More for this camera' }).click();
  await room.page().getByRole('menuitem', { name: item, exact: true }).click();
}

/** The first item stays in the panel. The others open in a portal. */
export async function openNews(room: Locator) {
  const more = room.getByRole('button', { name: /^\d+ more$/ });
  const list = room.page().getByRole('dialog', { name: 'More status' });
  if (await more.isVisible() && !await list.isVisible()) await more.click();
  return room.locator('[role="note"], [role="alert"]').or(list);
}

export async function expectNews(room: Locator, text: string | RegExp, there = true) {
  await expect(async () => {
    const news = await openNews(room);
    const found = await news.getByText(text).count();
    const more = room.getByRole('button', { name: /^\d+ more$/, expanded: true });
    // On a phone the list is a sheet over its own button.
    const done = room.page().getByRole('dialog', { name: 'More status' }).getByRole('button', { name: 'Done' });
    if (await done.isVisible()) await done.click();
    else if (await more.isVisible()) await more.click();
    expect(found > 0).toBe(there);
  }).toPass({ timeout: 90_000 });
}

/** Waits until everything is saved. The label itself keeps still during an ordinary save, so its words do not tell. */
export async function expectSaved(page: Page) {
  await expect(page.locator('[data-save-status]').first()).toHaveAttribute('data-save-status', 'saved');
}
