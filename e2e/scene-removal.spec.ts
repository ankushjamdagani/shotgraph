import type { APIRequestContext } from '@playwright/test';
import { test, expect, createAsset } from './fixtures';
import { seedEditFilm, type Call } from './editFilm';

test.use({ actionTimeout: 15_000 });

const caller = (request: APIRequestContext): Call => async (method, path, body) => {
  const response = await request.fetch(path, { method, ...(Buffer.isBuffer(body) ? { data: body, headers: { 'Content-Type': 'application/octet-stream' } } : { data: body }) });
  expect(response.ok(), `${method} ${path}: ${await response.text()}`).toBeTruthy();
  return response.json();
};

test('what happens to a removed scene is asked again when the project changed meanwhile', async ({ page, request, project }) => {
  test.setTimeout(120_000);
  const film = await seedEditFilm(caller(request), project);
  const scenes = async () => (Object.values((await film.read()).nodes) as any[]).find((node) => node.stage === 'script').artifacts.scenes.map((scene: any) => scene.id);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/monitoring', (route) => route.fulfill({ json: { services: [] } }));
  await page.goto(`/?projectId=${project.id}&workspace=linear`);
  await page.getByRole('navigation', { name: 'Writing sections' }).getByRole('button', { name: 'Script', exact: true }).click();
  const remove = page.getByRole('button', { name: 'Delete scene 2', exact: true });
  await remove.scrollIntoViewIfNeeded();
  await remove.click();
  const dialog = page.getByRole('dialog', { name: 'Remove scenes with work' });
  const decide = async () => {
    await dialog.getByRole('button', { name: 'Keep as orphan' }).click();
    await dialog.getByRole('button', { name: 'Save script' }).click();
  };
  await expect(dialog).toBeVisible();
  await createAsset(request, `/api/projects/${project.id}`, { name: 'Lantern', category: 'prop' });
  await decide();
  await expect(page.getByText('The project changed meanwhile. Look at the scenes again and choose.')).toBeVisible();
  await expect(dialog).toBeVisible();
  expect(await scenes()).toEqual(['sc_pier', 'sc_boat']);
  await decide();
  await expect(dialog).toHaveCount(0);
  await expect.poll(scenes).toEqual(['sc_pier']);
});
