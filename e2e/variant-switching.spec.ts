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

test('a story, script or look picked in one view is the one in use in the other', async ({ page, request, project }) => {
  test.setTimeout(120_000);
  const call = caller(request);
  const base = `/api/projects/${project.id}`;
  const read = () => call('GET', base);
  const start = await read();
  const first = { story: start.activeStoryId, script: start.activeScriptId };
  const look = start.edges[Object.keys(start.edges).find((id) => start.edges[id].type === 'treatment')!].sourceNodeId;
  await call('PATCH', `${base}/nodes/${first.story}`, { artifacts: { synopsis: 'Mara waits on the pier until the boat comes back.' } });
  const script = (await branch(call, project.id, first.script)).id;
  const cold = (await branch(call, project.id, look)).id;
  const { storyId } = await call('POST', `${base}/writing/drafts`, { revision: (await read()).revision, name: 'Dawn', storyId: first.story, scriptId: first.script });
  await call('POST', `${base}/nodes/${first.script}/activate-variant`, { revision: (await read()).revision });
  const using = async () => {
    const film = await read();
    const used = Object.values(film.edges as Record<string, any>).find((edge) => edge.type === 'treatment' && edge.targetNodeId === film.activeStoryId);
    return { story: film.activeStoryId, script: film.activeScriptId, look: used?.sourceNodeId, cutOf: film.timelines[film.activeWorkingCutId]?.filmScriptId };
  };
  const openLinear = () => page.goto(`/?projectId=${project.id}&workspace=linear`);
  const sections = page.getByRole('complementary', { name: 'Writing sections' });
  const pick = async (section: string, group: string, at: number) => {
    await sections.getByRole('button', { name: section, exact: true }).click();
    await page.getByRole('group', { name: group }).getByRole('button', { name: /^Switch to / }).nth(at).click();
  };
  const inUse = (id: string) => card(page, id).getByLabel('Variant status').getByText('Active', { exact: true });

  await openNodes(page, project.id);
  await expect(inUse(first.story)).toBeAttached();
  await openLinear();
  await pick('Script', 'Screenplay variants', 1);
  await expect.poll(using).toEqual({ story: first.story, script, look, cutOf: script });
  await pick('Look', 'Look variants', 1);
  await expect.poll(async () => (await using()).look).toBe(cold);
  await openNodes(page, project.id);
  for (const id of [first.story, script, cold]) await expect(inUse(id)).toBeAttached();
  for (const id of [storyId, first.script, look]) await expect(inUse(id)).toHaveCount(0);

  // Each story opens the script and the look last used in it.
  await openLinear();
  await pick('Story', 'Story variants', 1);
  await expect.poll(async () => (await using()).story).toBe(storyId);
  expect((await using()).look).toBe(look);
  await openNodes(page, project.id);
  await card(page, first.story).getByRole('button', { name: /^Activate/ }).press('Enter');
  await expect.poll(using).toEqual({ story: first.story, script, look: cold, cutOf: script });
  await page.reload();
  await card(page, look).getByRole('button', { name: /^Activate/ }).press('Enter');
  await expect.poll(async () => (await using()).look).toBe(look);
  await openLinear();
  await sections.getByRole('button', { name: 'Script', exact: true }).click();
  await expect(page.getByRole('group', { name: 'Screenplay variants' }).getByRole('button', { name: /^Switch to / }).nth(1)).toHaveAttribute('aria-pressed', 'true');
  await sections.getByRole('button', { name: 'Look', exact: true }).click();
  await expect(page.getByRole('group', { name: 'Look variants' }).getByRole('button', { name: /^Switch to / }).first()).toHaveAttribute('aria-pressed', 'true');
});
