import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect, openShotTake } from './fixtures';
import { actOnVariant, newVariant, openVariants, switchTo, variantPill } from './steps';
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
  const pick = async (kind: 'Look' | 'Story' | 'Screenplay', at: number) =>
    (await openVariants(page, kind)).getByRole('button', { name: /^Switch to / }).nth(at).click();
  const inUse = (id: string) => card(page, id).getByLabel('Variant status').getByText('Active', { exact: true });

  await openNodes(page, project.id);
  await expect(inUse(first.story)).toBeAttached();
  await openLinear();
  await pick('Screenplay', 1);
  await expect.poll(using).toEqual({ story: first.story, script, look, cutOf: script });
  await pick('Look', 1);
  await expect.poll(async () => (await using()).look).toBe(cold);
  await openNodes(page, project.id);
  for (const id of [first.story, script, cold]) await expect(inUse(id)).toBeAttached();
  for (const id of [storyId, first.script, look]) await expect(inUse(id)).toHaveCount(0);

  // Each story opens the script and the look last used in it.
  await openLinear();
  await pick('Story', 1);
  await expect.poll(async () => (await using()).story).toBe(storyId);
  expect((await using()).look).toBe(look);
  await openNodes(page, project.id);
  await card(page, first.story).getByRole('button', { name: /^Activate/ }).press('Enter');
  await expect.poll(using).toEqual({ story: first.story, script, look: cold, cutOf: script });
  await page.reload();
  await card(page, look).getByRole('button', { name: /^Activate/ }).press('Enter');
  await expect.poll(async () => (await using()).look).toBe(look);
  await openLinear();
  await expect(variantPill(page, 'Screenplay')).toHaveAccessibleDescription('2 of 2');
  await expect(variantPill(page, 'Look')).toHaveAccessibleDescription('1 of 2');
});

test('a scene, previs, take or cut picked in one view is the one in use in the other', async ({ page, request, project }) => {
  test.setTimeout(120_000);
  const call = caller(request);
  const film = await seedEditFilm(call, project);
  const read = film.read;
  const [firstTake, secondTake] = film.takes['p-wait'];
  const linear = async (step: string) => {
    await page.goto(`/?projectId=${project.id}&workspace=linear`);
    await page.getByRole('navigation', { name: 'Writing sections' }).getByRole('button', { name: step, exact: true }).click();
  };
  const inUse = (id: string) => card(page, id).getByLabel('Variant status').getByText('Active', { exact: true });
  const activate = (id: string) => card(page, id).getByRole('button', { name: /^Activate/ }).press('Enter');
  const picks = async () => {
    const now = await read();
    const choices = now.variantChoices?.[now.activeWorkingCutId] ?? {};
    return { previs: choices[film.previs.id] ?? film.previs.id, take: now.timelines[now.activeWorkingCutId].takes[film.shots['p-wait']] };
  };
  const clips = async () => (await read()).timelines[film.timelineId].sequence;
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/monitoring', (route) => route.fulfill({ json: { services: [] } }));
  const before = await clips();
  const taken = (await picks()).take;

  // A new previs is in use at once, with no shots or takes, and the first one comes back as it was.
  await linear('Shots');
  await newVariant(page, 'Previs', 'scene 1');
  await expect(variantPill(page, 'Previs', 'scene 1')).toHaveAccessibleName('Previs variant of scene 1: Previs 2');
  await expect(variantPill(page, 'Previs', 'scene 2')).toHaveCount(0);
  const other = (await picks()).previs;
  expect(other).not.toBe(film.previs.id);
  expect((await clips()).some((clip: any) => clip.sourceId === taken)).toBe(false);
  await openNodes(page, project.id);
  await expect(inUse(other)).toBeAttached();
  await expect(inUse(film.previs.id)).toHaveCount(0);
  await activate(film.previs.id);
  await expect.poll(async () => (await picks()).previs).toBe(film.previs.id);
  expect(await clips()).toEqual(before);

  // Takes, from the shot's own title.
  await linear('Shots');
  const shot = 'shot 1 of scene 1';
  await expect(variantPill(page, 'Take', shot)).toHaveAccessibleDescription(/ of 2$/);
  const nextTake = taken === firstTake ? secondTake : firstTake;
  const { nodes } = await read();
  const name = (id: string) => nodes[id].title as string;
  await switchTo(page, 'Take', name(nextTake), shot);
  await expect.poll(async () => (await picks()).take).toBe(nextTake);
  // On the canvas takes are inside their shot, and the timeline names the one it plays.
  await openNodes(page, project.id);
  await expect(page.getByRole('button', { name: 'Select Mara waits' })).toContainText(name(nextTake));
  await openShotTake(page, film.shots['p-wait'], name(taken));
  await page.getByRole('region', { name: 'Selected node inspector' }).getByRole('button', { name: /^(Use in cut|Prefer take)$/ }).click();
  await expect.poll(async () => (await picks()).take).toBe(taken);
  await linear('Shots');
  await expect(variantPill(page, 'Take', shot)).toHaveAccessibleName(`Take variant of ${shot}: ${name(taken)}`);

  // In the shot room, the take that was just chosen is the one shown.
  await page.getByRole('button', { name: /^Open shot 1, Mara waits/ }).click();
  const inRoom = page.getByRole('region', { name: 'Shot room' });
  const numbered = (id: string) => film.takes['p-wait'].indexOf(id) + 1;
  await expect(inRoom.getByRole('button', { name: `Take ${numbered(taken)} of 2` })).toBeVisible();
  await inRoom.getByRole('button', { name: `${numbered(nextTake) > numbered(taken) ? 'Next' : 'Previous'} take` }).click();
  await inRoom.getByRole('button', { name: new RegExp(`^Use take ${numbered(nextTake)}`) }).click();
  await expect.poll(async () => (await picks()).take).toBe(nextTake);
  await page.getByRole('button', { name: 'All shots' }).click();
  await switchTo(page, 'Take', name(taken), shot);
  await expect.poll(async () => (await picks()).take).toBe(taken);

  // A scene, with its own previs. Deleting the one in use says what comes back.
  await linear('Shots');
  await newVariant(page, 'Scene', 'scene 1');
  await expect(variantPill(page, 'Scene', 'scene 1')).toHaveAccessibleName('Scene variant of scene 1: Scene 2');
  await openNodes(page, project.id);
  const scenes = Object.values((await read()).nodes).filter((node: any) => node.stage === 'scene' && node.artifacts.scriptSceneId === 'sc_pier').map((node: any) => node.id);
  expect(scenes).toHaveLength(2);
  await expect(inUse(scenes.find((id) => id !== film.pier.id)!)).toBeAttached();
  await linear('Shots');
  await actOnVariant(page, 'Scene', 'Delete', 'scene 1');
  await expect(page.getByRole('alertdialog')).toContainText('The film will switch to “Scene 1”.');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(variantPill(page, 'Scene', 'scene 1')).toHaveCount(0);
  await expect.poll(clips).toEqual(before);

  // Cuts.
  await linear('Edit');
  await actOnVariant(page, 'Cut', 'Duplicate');
  await expect(variantPill(page, 'Cut')).toHaveAccessibleName('Cut variant: Cut 1 copy');
  await openNodes(page, project.id);
  await expect(variantPill(page, 'Cut')).toHaveAccessibleName('Cut variant: Cut 1 copy');
  await switchTo(page, 'Cut', 'Cut 1');
  await expect.poll(async () => (await read()).activeWorkingCutId).toBe(film.timelineId);
  await linear('Edit');
  await expect(variantPill(page, 'Cut')).toHaveAccessibleName('Cut variant: Cut 1');
});

test('the variant pill works from the keyboard, with nine variants, long names and little room', async ({ page, request, project }, info) => {
  test.setTimeout(90_000);
  const call = caller(request);
  const base = `/api/projects/${project.id}`;
  const { activeStoryId: story, activeScriptId: script } = await call('GET', base);
  const long = 'The night ferry leaves without anyone who was meant to be on board that evening';
  await call('PATCH', `${base}/nodes/${story}`, { title: 'Pier', artifacts: { synopsis: 'Mara waits on the pier until the boat comes back.' } });
  for (const name of ['Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', long]) {
    await call('POST', `${base}/writing/drafts`, { revision: (await call('GET', base)).revision, name, storyId: story, scriptId: script });
  }
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/?projectId=${project.id}&workspace=linear`);
  const pill = variantPill(page, 'Story');
  await expect(pill).toHaveAccessibleName(`Story variant: ${long}`);
  await expect(pill).toHaveAccessibleDescription('9 of 9');
  const row = (name: string) => page.getByRole('button', { name: `Switch to story ${name}`, exact: true });

  await pill.press('Enter');
  await expect(row(long)).toBeFocused();
  await expect(row(long)).toBeInViewport();
  await page.keyboard.press('ArrowUp');
  await expect(row('Eight')).toBeFocused();
  await expect(row('Eight')).toBeInViewport();
  await page.keyboard.press('Home');
  await expect(row('Pier')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'New story', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  const actions = (name: string) => page.getByRole('group', { name: `Actions for ${name}`, exact: true });
  await expect(actions('Pier').getByRole('button', { name: 'Rename' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(pill).toBeFocused();
  expect((await call('GET', base)).nodes[story].title).toBe('Pier');
  await pill.press('Enter');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await expect(pill).toHaveAccessibleName('Story variant: Eight');
  await expect(pill).toBeFocused();

  // A name another story has is refused, and Escape leaves the name as it was.
  await actOnVariant(page, 'Story', 'Rename');
  const name = page.getByRole('textbox', { name: 'Rename Eight' });
  await expect(name).toBeFocused();
  await name.fill('two');
  await name.press('Enter');
  await expect(page.getByRole('alert')).toHaveText('Choose a different name.');
  await name.press('Escape');
  await expect(row('Eight')).toBeFocused();

  // Rename and delete a different story without changing the one in use.
  const current = (await call('GET', base)).activeStoryId;
  await page.keyboard.press('End');
  await expect(row(long)).toBeFocused();
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowDown');
  await actions('Two').getByRole('button', { name: 'Rename' }).click();
  const other = page.getByRole('textbox', { name: 'Rename Two' });
  await other.fill('Harbour');
  await other.press('Enter');
  await expect(row('Harbour')).toBeFocused();
  await expect(row('Eight')).toHaveAttribute('aria-pressed', 'true');
  await expect(pill).toHaveAccessibleName('Story variant: Eight');
  expect((await call('GET', base)).activeStoryId).toBe(current);

  await row('Pier').focus();
  await row('Harbour').hover();
  await actions('Harbour').getByRole('button', { name: 'Delete' }).click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText('Delete “Harbour”?');
  await expect(dialog).not.toContainText('will switch');
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(pill).toHaveAccessibleName('Story variant: Eight');
  await expect(pill).toHaveAccessibleDescription('7 of 8');
  expect((await call('GET', base)).activeStoryId).toBe(current);
  await switchTo(page, 'Story', long);
  await expect(pill).toHaveAccessibleName(`Story variant: ${long}`);

  for (const width of [1440, 1053, 640, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await pill.scrollIntoViewIfNeeded();
    const variants = await openVariants(page, 'Story');
    await expect(row(long)).toBeFocused();
    for (const el of [pill, variants]) {
      const box = (await el.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
    }
    await page.screenshot({ path: info.outputPath(`pill-${width}.png`) });
    await page.keyboard.press('Escape');
  }
});
