import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { seedEditFilm, type Call } from './editFilm';

test.use({ actionTimeout: 15_000, viewport: { width: 1440, height: 870 } });

const caller = (request: APIRequestContext): Call => async (method, path, body) => {
  const response = await request.fetch(path, { method, ...(Buffer.isBuffer(body) ? { data: body, headers: { 'Content-Type': 'application/octet-stream' } } : { data: body }) });
  expect(response.ok(), `${method} ${path}: ${await response.text()}`).toBeTruthy();
  return response.json();
};

const openNodes = async (page: Page, projectId: string) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/monitoring', (route) => route.fulfill({ json: { services: [] } }));
  await page.goto(`/?projectId=${projectId}&workspace=nodes`);
};
const card = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`);

/** A second Previs of the same Scene. */
const branch = async (call: Call, projectId: string, parentNodeId: string) =>
  (await call('POST', '/api/tree/branch', { projectId, parentNodeId, prompt: 'Another way', versionLabel: 'v2' })).node;

test('a Previs that already has shots is switched in Nodes with one click', async ({ page, request, project }) => {
  test.setTimeout(120_000);
  const call = caller(request);
  const film = await seedEditFilm(call, project);
  const other = await branch(call, project.id, film.previs.id);
  const chosen = async () => (await film.read()).variantChoices?.[film.timelineId]?.[film.previs.id];

  await openNodes(page, project.id);
  await card(page, other.id).getByRole('button', { name: /^Activate/ }).click();
  await expect.poll(chosen).toBe(other.id);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // Switching moves the view to the chosen card.
  await page.reload();
  await card(page, film.previs.id).getByRole('button', { name: /^Activate/ }).click();
  await expect.poll(chosen).toBe(film.previs.id);
});
