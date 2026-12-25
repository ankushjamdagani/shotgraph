import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect, createAsset, replaceScriptScenes } from './fixtures';

/** Longer than autosave waits, so an old draft written back would have landed by then. */
const AUTOSAVE = 3000;

async function film(page: Page, request: APIRequestContext, project: any) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/monitoring', (route) => route.fulfill({ json: { services: [] } }));
  const base = `/api/projects/${project.id}`;
  const load = async () => (await request.get(base)).json();
  const harbour = await createAsset(request, base, { name: 'Harbour', category: 'environment' });
  const mara = await createAsset(request, base, { name: 'Mara', category: 'character' });
  const script = Object.values((await load()).nodes).find((node: any) => node.stage === 'script') as any;
  const says = (id: string, line: string) => ({ id, kind: 'dialogue', speakerId: mara.id, speaker: 'MARA', line, channel: 'on_screen' });
  const scenes = [{ id: 'sc_1', setting: 'EXT', locationId: harbour.id, timeOfDay: 'NIGHT', objective: '', elements: [says('d1', 'Wait!'), says('d2', 'Stay.')] }];
  const saved = await replaceScriptScenes(request, await load(), script, scenes);
  expect(saved.ok(), await saved.text()).toBeTruthy();
  const lines = async () => (await load()).nodes[script.id].artifacts.scenes[0].elements.map((beat: any) => beat.line);
  const open = async (target: Page) => {
    await target.goto(`/?projectId=${project.id}&workspace=linear`);
    await target.getByRole('button', { name: 'Script', exact: true }).first().click();
    await expect(target.locator('#dialogue-d1')).toBeVisible();
  };
  await open(page);
  const tools = page.getByRole('toolbar', { name: 'Tools', exact: true });
  return { load, lines, open, mara, undo: tools.getByRole('button', { name: /^(Undo: |Nothing to undo)/ }), redo: tools.getByRole('button', { name: /^(Redo: |Nothing to redo)/ }) };
}

test('undo takes typing back for good, survives a reload, and redo brings it again', async ({ page, request, project }) => {
  const { lines, undo, redo } = await film(page, request, project);
  const line = page.locator('#dialogue-d1');
  await expect(undo).toHaveCount(0);
  await line.fill('Wait for me!');
  await expect.poll(lines).toEqual(['Wait for me!', 'Stay.']);
  await expect(undo).toHaveAccessibleName(/^Undo: edited a dialogue line in EXT\. HARBOUR/);
  await page.reload();
  await page.getByRole('button', { name: 'Script', exact: true }).first().click();
  // Without planned shots the film stage is hidden, and Edit after it must not count as reached.
  await expect(page.getByRole('toolbar', { name: 'Tools', exact: true }).getByRole('button', { name: 'Play the scene' })).toBeVisible();
  await undo.click();
  await expect(line).toHaveValue('Wait!');
  await page.waitForTimeout(AUTOSAVE);
  expect(await lines()).toEqual(['Wait!', 'Stay.']);
  await expect(undo).toHaveAttribute('aria-disabled', 'true');
  await redo.click();
  await expect(line).toHaveValue('Wait for me!');
  await page.waitForTimeout(AUTOSAVE);
  expect(await lines()).toEqual(['Wait for me!', 'Stay.']);
});

test('undo saves what is still being typed first, and takes that back', async ({ page, request, project }) => {
  const { lines, undo } = await film(page, request, project);
  await page.locator('#dialogue-d1').fill('First.');
  await expect(undo).toBeVisible();
  await page.locator('#dialogue-d2').fill('Second.');
  await undo.click();
  await expect(page.locator('#dialogue-d2')).toHaveValue('Stay.');
  await page.waitForTimeout(AUTOSAVE);
  expect(await lines()).toEqual(['First.', 'Stay.']);
});

test('another tab keeps its line, and a line it changed again is not overwritten', async ({ page, request, project, context }) => {
  const { lines, open, undo } = await film(page, request, project);
  const other = await context.newPage();
  await page.locator('#dialogue-d1').fill('Mine.');
  await expect.poll(lines).toEqual(['Mine.', 'Stay.']);
  await open(other);
  await other.locator('#dialogue-d2').fill('Theirs.');
  await expect.poll(lines).toEqual(['Mine.', 'Theirs.']);
  await undo.click();
  await expect.poll(lines).toEqual(['Wait!', 'Theirs.']);

  await page.locator('#dialogue-d1').fill('Mine again.');
  await expect.poll(lines).toEqual(['Mine again.', 'Theirs.']);
  await expect(other.locator('#dialogue-d1')).toHaveValue('Mine again.');
  await other.locator('#dialogue-d1').fill('Taken over.');
  await expect.poll(lines).toEqual(['Taken over.', 'Theirs.']);
  await undo.click();
  await expect(page.getByText(/was changed since\. Nothing was changed\./)).toBeVisible();
  expect(await lines()).toEqual(['Taken over.', 'Theirs.']);
});

test('the keys undo the project outside text fields and leave a text field to the browser', async ({ page, request, project }) => {
  const { load, lines, mara, undo } = await film(page, request, project);
  const column = page.getByRole('toolbar', { name: 'Cast and places' });
  await column.getByRole('button', { name: /^All cast and places/ }).click();
  await page.getByRole('list', { name: 'Cast and places' }).getByRole('button', { name: /^Mara/ }).click();
  await page.getByRole('button', { name: 'Edit everything' }).click();
  const names = async () => (await load()).assets[mara.id].aliases ?? [];
  const add = page.getByRole('textbox', { name: 'Add name', exact: true });
  await add.fill('the keeper');
  await add.press('Enter');
  await expect.poll(names).toEqual(['the keeper']);
  await expect(undo).toHaveAccessibleName('Undo: linked “the keeper”');

  await page.locator('#dialogue-d1').focus();
  await page.keyboard.press('ControlOrMeta+z');
  await page.waitForTimeout(500);
  expect(await names()).toEqual(['the keeper']);
  await undo.focus();
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(names).toEqual([]);
  await expect(page.getByRole('button', { name: 'Remove the keeper' })).toHaveCount(0);
  expect(await lines()).toEqual(['Wait!', 'Stay.']);
});

test('on a phone the message about an undo leaves the buttons free for the next', async ({ page, request, project }) => {
  const { lines, undo, redo } = await film(page, request, project);
  await page.locator('#dialogue-d1').fill('First.');
  await expect.poll(lines).toEqual(['First.', 'Stay.']);
  await page.locator('#dialogue-d2').fill('Second.');
  await expect.poll(lines).toEqual(['First.', 'Second.']);
  await page.setViewportSize({ width: 390, height: 800 });
  await undo.click();
  await expect(page.getByText(/^Undid: /)).toBeVisible();
  await undo.click({ timeout: 2000 });
  await expect.poll(lines).toEqual(['Wait!', 'Stay.']);
  await redo.click({ timeout: 2000 });
  await expect.poll(lines).toEqual(['First.', 'Stay.']);
});

test('words another window put back are not taken for this tab’s own', async ({ page, request, project }) => {
  const { load, lines, undo } = await film(page, request, project);
  const line = page.locator('#dialogue-d1');
  await line.fill('Version A.');
  await expect.poll(lines).toEqual(['Version A.', 'Stay.']);
  const versionA = await load();
  await undo.click();
  await expect(line).toHaveValue('Wait!');
  const now = await load();
  const script = Object.values(versionA.nodes).find((node: any) => node.stage === 'script') as any;
  await page.locator('#dialogue-d2').fill('Mine.');
  const back = await replaceScriptScenes(request, now, now.nodes[script.id], script.artifacts.scenes, now.revision);
  expect(back.ok(), await back.text()).toBeTruthy();
  await page.waitForTimeout(AUTOSAVE);
  expect((await lines())[0]).toBe('Version A.');
  await expect(page.locator('#dialogue-d2')).toHaveValue('Mine.');
});
