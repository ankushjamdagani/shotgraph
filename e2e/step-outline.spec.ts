import path from 'node:path';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { seedEditFilm, type Call } from './editFilm';
import { openShot, fromMore } from './steps';

test.use({ actionTimeout: 15_000, viewport: { width: 1440, height: 870 } });

const caller = (request: APIRequestContext): Call => async (method, path, body) => {
  const response = await request.fetch(path, { method, ...(Buffer.isBuffer(body) ? { data: body, headers: { 'Content-Type': 'application/octet-stream' } } : { data: body }) });
  expect(response.ok(), `${method} ${path}: ${await response.text()}`).toBeTruthy();
  return response.json();
};

async function open(page: Page, request: APIRequestContext, project: { id: string }) {
  await seedEditFilm(caller(request), project as never);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/monitoring', (route) => route.fulfill({ json: { services: [] } }));
  await page.goto(`/?projectId=${project.id}&workspace=linear`);
  const outline = page.getByRole('navigation', { name: 'Writing sections' });
  const tools = page.getByRole('toolbar', { name: 'Tools', exact: true });
  await expect(tools).toBeVisible();
  return { outline, tools, step: (name: string) => outline.getByRole('button', { name, exact: true }), main: page.getByRole('main', { name: 'Writing document' }) };
}
const box = async (locator: Locator) => (await locator.boundingBox())!;

test('the outline follows the page, by click, drag and keyboard', async ({ page, request, project }) => {
  test.setTimeout(90_000);
  const { outline, step, main } = await open(page, request, project);
  const line = (id: string) => outline.locator(`[data-outline-step="${id}"]`).evaluate((el) => Number(getComputedStyle(el).getPropertyValue('--line')));
  const top = () => main.evaluate((el) => el.scrollTop);
  const names = await outline.getByRole('button').all();
  expect(names).toHaveLength(6);
  const places = await Promise.all(names.map(box));

  for (const [name, id] of [['Script', 'script'], ['Shots', 'scene'], ['Edit', 'edit'], ['Idea', 'idea']]) {
    await step(name).click();
    await expect(step(name)).toHaveAttribute('aria-current', 'location');
    // The line is under the step on screen, and no name has moved.
    await expect.poll(() => line(id)).toBeGreaterThan(0.6);
    expect(await Promise.all(names.map(async (button) => (await box(button)).y))).toEqual(places.map(({ y }) => y));
  }

  // Dragging scrolls the page and does not press the name under the cursor.
  const strip = await box(outline);
  const before = await top();
  await page.mouse.move(strip.x + strip.width / 2, strip.y + 28);
  await page.mouse.down();
  await page.mouse.move(strip.x + strip.width / 2 - 320, strip.y + 28, { steps: 8 });
  await page.mouse.up();
  const dragged = await top();
  expect(dragged).toBeGreaterThan(before + 300);
  await page.waitForTimeout(300);
  expect(await top()).toBe(dragged);
  await expect(step('Idea')).not.toHaveAttribute('aria-current', 'location');

  // The arrow keys look along the steps without leaving the page's place; Enter goes there.
  await step('Idea').focus();
  await page.keyboard.press('End');
  await expect(step('Edit')).toBeFocused();
  expect(await top()).toBe(dragged);
  await page.keyboard.press('Enter');
  await expect(step('Edit')).toHaveAttribute('aria-current', 'location');
});

test('the tools go to what is next, the generations and the writing partner, and step aside in the shot room', async ({ page, request, project }) => {
  test.setTimeout(90_000);
  const { outline, tools, step } = await open(page, request, project);
  await expect(page.getByRole('contentinfo', { name: 'Project status' }).getByRole('button', { name: /^Checks/ })).toHaveCount(0);

  const leftToDoButton = tools.getByRole('button', { name: /^Left to do,/ });
  await leftToDoButton.click();
  const listDialog = page.getByRole('dialog', { name: 'Left to do' });
  await expect(listDialog).toBeVisible();
  const toMake = listDialog.getByRole('region', { name: 'To make' });
  await expect(toMake).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(listDialog).toHaveCount(0);
  await expect(leftToDoButton).toBeFocused();

  await leftToDoButton.click();
  await expect(listDialog).toBeVisible();
  await toMake.getByRole('button').first().click();
  await expect(listDialog).toHaveCount(0);
  await expect(step('Idea')).not.toHaveAttribute('aria-current', 'location');

  await step('Idea').click();
  await expect(step('Idea')).toHaveAttribute('aria-current', 'location');

  const next = tools.getByRole('button', { name: /^Next: / });
  await expect(next).toHaveAccessibleName(/^Next: .+/);
  await next.click();
  await expect(step('Idea')).not.toHaveAttribute('aria-current', 'location');

  const ask = tools.getByRole('button', { name: 'Ask AI', exact: true });
  await ask.click();
  await expect(page.getByLabel('Ask anything', { exact: true })).toBeFocused();
  await expect(ask).toHaveAttribute('aria-pressed', 'true');
  await ask.click();
  await expect(page.getByLabel('Ask anything', { exact: true })).toHaveCount(0);

  await fromMore(page, 'All generations');
  await expect(page.getByRole('dialog', { name: /generations/i })).toBeVisible();
  await page.keyboard.press('Escape');

  await openShot(page, 1, 1);
  await expect(page.getByRole('region', { name: 'Shot room' })).toBeVisible();
  await expect(tools).toHaveCount(0);
  // The steps stay in the header and lead out of the room.
  await expect(step('Shots')).toHaveAttribute('aria-current', 'location');
  await expect(page.getByRole('toolbar', { name: 'Cast and places' })).toBeVisible();
});

test('on a phone the steps of the text are a menu, and the rest are views of their own', async ({ page, request, project }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 800 });
  const { tools } = await open(page, request, project);
  await page.getByRole('button', { name: 'Step: Idea' }).click();
  await expect(page.getByRole('menuitem')).toHaveText(['Idea', 'Look', 'Story', 'Script']);
  await page.getByRole('menuitem', { name: 'Script', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Step: Script' })).toBeVisible();
  await expect(tools.getByRole('button', { name: 'Ask AI', exact: true })).toBeInViewport({ ratio: 1 });
});

test('in a new film a closed step says what it needs', async ({ page, request, scratch }) => {
  const { project } = await caller(request)('POST', '/api/projects/create', { basePresetId: 'naturalist_doc', name: 'Untitled', path: path.join(scratch, 'empty'), emptyDAG: true });
  await page.goto(`/?projectId=${project.id}&workspace=linear`);
  const edit = page.getByRole('navigation', { name: 'Writing sections' }).getByRole('button', { name: 'Edit', exact: true });
  await expect(edit).toHaveAttribute('aria-description', /\S/);
  await edit.click();
  await expect(page.getByRole('alert')).toContainText('Write a full sentence first');
});
