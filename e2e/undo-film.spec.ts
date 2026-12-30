import { cameraOf } from './cameras';
import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { seedEditFilm, type Call } from './editFilm';
import { expectProse } from './prose';
import { cameraControls, cameraDial, cameraMore, newVariant, openShot, switchTo, variantPill } from './steps';

test.use({ actionTimeout: 15_000, viewport: { width: 1440, height: 870 } });

/** Longer than autosave waits, so an old draft written back would have landed by then. */
const AUTOSAVE = 3000;

const caller = (request: APIRequestContext): Call => async (method, path, body) => {
  const response = await request.fetch(path, { method, ...(Buffer.isBuffer(body) ? { data: body, headers: { 'Content-Type': 'application/octet-stream' } } : { data: body }) });
  expect(response.ok(), `${method} ${path}: ${await response.text()}`).toBeTruthy();
  return response.json();
};
const undoIn = (page: Page) => page.getByRole('button', { name: /^(Undo: |Nothing to undo)/ });
const redoIn = (page: Page) => page.getByRole('button', { name: /^(Redo: |Nothing to redo)/ });

async function open(page: Page, projectId: string, workspace: 'linear' | 'nodes') {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/monitoring', (route) => route.fulfill({ json: { services: [] } }));
  await page.goto(`/?projectId=${projectId}&workspace=${workspace}`);
}

async function openHud(page: Page, id: string, title: string) {
  await page.getByRole('button', { name: 'Find node', exact: true }).click();
  const find = page.getByRole('textbox', { name: 'Find node' });
  await find.fill(title); await find.press('Enter'); await find.press('Escape');
  const button = page.locator(`.react-flow__node[data-id="${id}"]`).getByRole('button', { name: 'Open in panel', exact: true });
  await button.focus(); await button.press('Enter');
}

/** The value stays what it was put to, after every autosave had its chance. */
async function stays(page: Page, read: () => Promise<unknown>, value: unknown) {
  await expect.poll(read).toEqual(value);
  await page.waitForTimeout(AUTOSAVE);
  expect(await read()).toEqual(value);
}

test('a camera is taken back in the room of its shot, and stays back', async ({ page, request, project }) => {
  test.setTimeout(150_000);
  const film = await seedEditFilm(caller(request), project);
  await open(page, project.id, 'linear');
  await openShot(page, 1, 1);
  const room = page.getByRole('region', { name: 'Shot room' });
  await room.getByRole('tab', { name: 'Camera', exact: true }).click();
  await cameraControls(room);
  await cameraDial(room, 'Movement');
  const move = room.getByRole('button', { name: 'Push in', exact: true });
  await expect(move).toHaveAttribute('aria-pressed', 'false', { timeout: 40_000 });
  const camera = async () => cameraOf((await film.read()).nodes[film.previs.id].previsShots['p-wait']).camera ?? null;
  const before = await camera();
  await move.click();
  await expect.poll(async () => (await camera())?.cameraMovement).toBe('push_in');
  const after = await camera();
  await expect(undoIn(page)).toHaveAccessibleName(/^Undo: changed camera 1 of /);
  await undoIn(page).click();
  await expect(move).toHaveAttribute('aria-pressed', 'false');
  await stays(page, camera, before);
  await redoIn(page).click();
  await expect(move).toHaveAttribute('aria-pressed', 'true');
  await stays(page, camera, after);
  await cameraMore(room, 'Undo');
  await expect(move).toHaveAttribute('aria-pressed', 'false');
  await stays(page, camera, before);
  await page.screenshot({ path: test.info().outputPath('room.png') });
});

test('the story goes back and forward on the page', async ({ page, request, project }) => {
  const read = async () => (await request.get(`/api/projects/${project.id}`)).json();
  const story = Object.values(project.nodes as Record<string, any>).find((node) => node.stage === 'story');
  const synopsis = async () => (await read()).nodes[story.id].artifacts.synopsis?.trim() ?? '';
  const saved = await request.patch(`/api/projects/${project.id}/nodes/${story.id}`, { data: { artifacts: { ...story.artifacts, synopsis: 'A pier at night.' } } });
  expect(saved.ok(), await saved.text()).toBeTruthy();
  await open(page, project.id, 'linear');
  await page.getByRole('navigation', { name: 'Writing sections' }).getByRole('button', { name: 'Story', exact: true }).click();
  const field = page.getByLabel(/^(Opening: |Synopsis)/).first();
  await expectProse(field, 'A pier at night.');
  await field.fill('Mara waits for a boat.');
  await expect.poll(synopsis).toBe('Mara waits for a boat.');
  await undoIn(page).click();
  await expectProse(field, 'A pier at night.');
  await stays(page, synopsis, 'A pier at night.');
  await redoIn(page).click();
  await expectProse(field, 'Mara waits for a boat.');
  await stays(page, synopsis, 'Mara waits for a boat.');
});

test('the cut is taken back in Edit, also right after an edit', async ({ page, request, project }) => {
  test.setTimeout(150_000);
  const film = await seedEditFilm(caller(request), project);
  await open(page, project.id, 'linear');
  await page.getByRole('navigation', { name: 'Writing sections' }).getByRole('button', { name: 'Edit', exact: true }).click();
  const edit = page.locator('[data-section="edit"]');
  await expect(edit.getByRole('button', { name: 'Play', exact: true })).toBeEnabled({ timeout: 40_000 });
  const frames = async () => (await film.read()).timelines[film.timelineId].sequence.map((entry: any) => entry.frames);
  const before = await frames();
  const end = edit.getByRole('slider', { name: 'Trim end of shot 1' });
  await edit.getByRole('button', { name: /^Shot 1, Mara waits/ }).click();
  await end.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(edit.getByRole('button', { name: /^Shot 1, Mara waits, 3\.0 seconds$/ }).or(edit.getByRole('button', { name: /^Shot 1, Mara waits, 2\.\d seconds$/ }))).toBeVisible();
  // The keys work here too, and save what is still on its way first.
  await page.keyboard.press('ControlOrMeta+z');
  await expect(redoIn(page)).toHaveAccessibleName('Redo: edited a shot in the cut');
  await stays(page, frames, before);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect.poll(frames).not.toEqual(before);
  await page.screenshot({ path: test.info().outputPath('edit.png') });
});

test('the node workspace has the same undo, and an open form follows it', async ({ page, request, project }) => {
  const read = async () => (await request.get(`/api/projects/${project.id}`)).json();
  const story = Object.values(project.nodes as Record<string, any>).find((node) => node.stage === 'story');
  const synopsis = async () => (await read()).nodes[story.id].artifacts.synopsis?.trim() ?? '';
  await open(page, project.id, 'nodes');
  await openHud(page, story.id, story.title);
  const field = page.getByRole('region', { name: 'Selected node inspector' }).getByLabel('Synopsis');
  await field.fill('Mara waits for a boat.');
  await page.getByRole('region', { name: 'Selected node inspector' }).getByRole('button', { name: 'Apply', exact: true }).click();
  await expect.poll(synopsis).toBe('Mara waits for a boat.');
  await expect(undoIn(page)).toHaveAccessibleName('Undo: edited the story');
  await undoIn(page).click();
  await expect(field).not.toContainText('Mara waits');
  await stays(page, synopsis, '');
  await redoIn(page).click();
  await expectProse(field, 'Mara waits for a boat.');
  await stays(page, synopsis, 'Mara waits for a boat.');
  await page.screenshot({ path: test.info().outputPath('nodes.png') });
});

test('undo switches a version and a take back, with the clips of the cut', async ({ page, request, project }) => {
  test.setTimeout(150_000);
  const film = await seedEditFilm(caller(request), project);
  const clips = async () => (await film.read()).timelines[film.timelineId].sequence;
  const before = await clips();
  await open(page, project.id, 'linear');
  const sections = page.getByRole('navigation', { name: 'Writing sections' });
  await sections.getByRole('button', { name: 'Shots', exact: true }).click();
  await newVariant(page, 'Previs', 'scene 1');
  const pill = variantPill(page, 'Previs', 'scene 1');
  await expect(pill).toHaveAccessibleName('Previs variant of scene 1: Previs 2');
  await undoIn(page).click();
  // With only one left there is nothing to choose from.
  await expect(pill).toHaveCount(0);
  expect((await film.read()).nodes[film.previs.id]).toBeDefined();
  await stays(page, clips, before);
  await redoIn(page).click();
  await expect(pill).toHaveAccessibleName('Previs variant of scene 1: Previs 2');
  await switchTo(page, 'Previs', 'Previs 1', 'scene 1');
  await expect.poll(clips).toEqual(before);
  await undoIn(page).click();
  await expect(pill).toHaveAccessibleName('Previs variant of scene 1: Previs 2');
  await redoIn(page).click();
  await expect(pill).toHaveAccessibleName('Previs variant of scene 1: Previs 1');
  await stays(page, clips, before);

  await sections.getByRole('button', { name: 'Shots', exact: true }).click();
  const take = async () => (await film.read()).timelines[film.timelineId].takes[film.shots['p-wait']];
  const shot = 'shot 1 of scene 1';
  await switchTo(page, 'Take', 'Take 2', shot);
  await expect.poll(take).toBe(film.takes['p-wait'][1]);
  await undoIn(page).click();
  await stays(page, take, film.takes['p-wait'][0]);
  await expect(variantPill(page, 'Take', shot)).toHaveAccessibleName(`Take variant of ${shot}: Take 1`);
});

test('a scene’s length and a dragged node are taken back in Nodes', async ({ page, request, project }) => {
  const read = async () => (await request.get(`/api/projects/${project.id}`)).json();
  const scene = Object.values(project.nodes as Record<string, any>).find((node) => node.stage === 'scene');
  const length = async () => (await read()).nodes[scene.id].plannedDurationSec ?? null;
  const place = async () => (await read()).nodes[scene.id].position;
  await open(page, project.id, 'nodes');
  await openHud(page, scene.id, scene.title);
  const panel = page.getByRole('region', { name: 'Selected node inspector' });
  const field = panel.getByRole('spinbutton', { name: /duration|length/i }).first();
  await expect(field).toBeVisible();
  const shown = await field.inputValue(), before = await length();
  await field.fill('27');
  await panel.getByRole('button', { name: /^(Apply|Save)/ }).first().click();
  await expect.poll(length).toBe(27);
  await undoIn(page).click();
  await expect(field).toHaveValue(shown);
  await stays(page, length, before);
  await panel.getByRole('button', { name: 'Close panel' }).click();

  const from = await place();
  const card = (await page.locator(`.react-flow__node[data-id="${scene.id}"]`).boundingBox())!;
  await page.mouse.move(card.x + card.width / 2, card.y + 8);
  await page.mouse.down();
  await page.mouse.move(card.x + card.width / 2 + 60, card.y + 48, { steps: 6 });
  await page.mouse.up();
  await expect.poll(place).not.toEqual(from);
  await expect(undoIn(page)).toHaveAccessibleName(/^Undo: moved .* on the canvas$/);
  await undoIn(page).click();
  await stays(page, place, from);
});
