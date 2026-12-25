import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect, createAsset, replaceScriptScenes } from './fixtures';

/** Two scenes at the harbour. Both call The Tiny Kitten "the kitten", and the second misspells the harbour. */
async function film(page: Page, request: APIRequestContext, project: any) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/monitoring', (route) => route.fulfill({ json: { services: [] } }));
  const base = `/api/projects/${project.id}`;
  const load = async () => (await request.get(base)).json();
  const harbour = await createAsset(request, base, { name: 'Harbour', category: 'environment' });
  const attic = await createAsset(request, base, { name: 'Attic', category: 'environment' });
  const kitten = await createAsset(request, base, { name: 'The Tiny Kitten', category: 'character' });
  const bob = await createAsset(request, base, { name: 'Bob', category: 'character' });
  const action = (id: string, description: string) => ({ id, kind: 'action', description });
  const scene = (n: number, elements: object[]) =>
    ({ id: `sc_${n}`, setting: 'EXT', locationId: harbour.id, timeOfDay: 'NIGHT', objective: '', elements });
  const now = await load();
  const script = Object.values(now.nodes).find((node: any) => node.stage === 'script') as any;
  const saved = await replaceScriptScenes(request, now, script, [
    scene(1, [action('a1', 'The Tiny Kitten sleeps.'), action('a2', 'The kitten wakes.'),
      { id: 'd1', kind: 'dialogue', speakerId: bob.id, speaker: 'BOB', line: 'Morning.', channel: 'on_screen' }]),
    scene(2, [action('a3', 'The kitten runs along the Harbuor.')]),
  ]);
  expect(saved.ok(), await saved.text()).toBeTruthy();
  await page.goto(`/?projectId=${project.id}&workspace=linear`);
  await page.getByRole('button', { name: 'Script', exact: true }).first().click();
  return {
    base, load, harbour, attic, kitten, bob,
    card: page.locator('[data-rail-track] [data-scene-card="0"]'),
    hoverCard: page.locator('[data-hover-card]'),
    scenes: async () => (await load()).nodes[script.id].artifacts.scenes as any[],
  };
}
/** On the first word of a line. */
const FIRST_WORD = { position: { x: 20, y: 10 } };

test('A scene shows its place on its card, and asks for a picture without starting one', async ({ page, request, project }) => {
  const { base, card } = await film(page, request, project);
  await card.getByRole('button', { name: 'Make a picture of Harbour' }).click();
  await expect(page.getByRole('region', { name: 'Harbour' })).toBeVisible();
  const jobs = await (await request.get(`${base}/jobs`)).json();
  expect(jobs.jobs ?? jobs).toEqual([]);
});

test('A scene without a place gets one from its card, and it is saved in the heading', async ({ page, request, project }) => {
  const { attic, scenes } = await film(page, request, project);
  await page.getByRole('button', { name: 'Add scene' }).last().click();
  const card = page.locator('[data-rail-track]').last();
  await card.getByRole('button', { name: 'Choose a place' }).click();
  await page.getByRole('menuitem', { name: 'Attic' }).click();
  await expect(card.getByRole('button', { name: 'Make a picture of Attic' })).toBeVisible();
  // A script with an empty line is not saved yet.
  await page.getByPlaceholder('Action description…').last().fill('Dust.');
  await expect.poll(async () => (await scenes()).at(-1)?.locationId).toBe(attic.id);
  expect((await scenes()).at(-1).slugline).toContain('ATTIC');
});

test('A face shows its card on hover and from the keyboard', async ({ page, request, project }) => {
  const { card, hoverCard } = await film(page, request, project);
  const face = card.getByRole('button', { name: 'Bob' });
  await face.hover();
  await expect(hoverCard).toContainText('Bob');
  await page.keyboard.press('Escape');
  await expect(hoverCard).toHaveCount(0);
  await face.focus();
  await page.keyboard.press('Alt+Enter');
  await expect(hoverCard.getByRole('button', { name: 'Open card' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(face).toBeFocused();
  await expect(hoverCard).toHaveCount(0);
});

test('Change place sets the scene somewhere else', async ({ page, request, project }) => {
  const { card, hoverCard, attic, scenes } = await film(page, request, project);
  await card.getByRole('button', { name: 'Make a picture of Harbour' }).hover();
  await hoverCard.getByRole('button', { name: 'Change place' }).click();
  await page.getByRole('menuitem', { name: 'Attic' }).click();
  await expect.poll(async () => (await scenes())[0].locationId).toBe(attic.id);
  expect((await scenes())[1].locationId).not.toBe(attic.id);
});

test('A name in a line shows its card, and typing goes on', async ({ page, request, project }) => {
  const { hoverCard } = await film(page, request, project);
  const line = page.locator('#action-a1');
  await line.hover(FIRST_WORD);
  await expect(hoverCard).toContainText('The Tiny Kitten');
  await line.press('End');
  await expect(hoverCard).toHaveCount(0);
  await line.press('Home');
  await line.press('Alt+Enter');
  await expect(hoverCard.getByRole('button', { name: 'Open card' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(line).toBeFocused();
  await page.keyboard.type('Now ');
  await expect(line).toHaveValue('Now The Tiny Kitten sleeps.');
});
