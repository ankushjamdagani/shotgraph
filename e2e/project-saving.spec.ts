import fs from 'node:fs/promises';
import path from 'node:path';
import { test, expect } from './fixtures';
const saveShortcut = process.platform === 'darwin' ? 'Meta+s' : 'Control+s';

test('Save project flushes open settings and records an immutable save point without duplicating unchanged saves', async ({ page, project, request, scratch }) => {
  await page.goto('/?projectId=' + project.id);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const name = page.getByRole('textbox', { name: 'Project Name', exact: true });
  await name.fill('Saved from global shortcut');
  await page.keyboard.press(saveShortcut);
  await expect.poll(async () => (await (await request.get('/api/projects/' + project.id)).json()).name).toBe('Saved from global shortcut');
  const markerPath = path.join(scratch, '.studio/history/last-explicit-save.json');
  await expect.poll(async () => fs.readFile(markerPath, 'utf8').catch(() => '')).not.toBe('');
  const first = JSON.parse(await fs.readFile(markerPath, 'utf8'));
  const snapshot = JSON.parse(await fs.readFile(path.join(scratch, '.studio/history', first.id + '.json'), 'utf8'));
  expect(snapshot.name).toBe('Saved from global shortcut');
  const saved = page.waitForResponse(response => response.url().endsWith('/save') && response.request().method() === 'POST');
  await page.keyboard.press(saveShortcut);
  await saved;
  expect(JSON.parse(await fs.readFile(markerPath, 'utf8'))).toEqual(first);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Saved from global shortcut', exact: true })).toBeVisible();
});

test('ordinary settings save automatically and invalid drafts prevent navigation', async ({ page, project, request }) => {
  await page.goto('/?projectId=' + project.id);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('textbox', { name: 'Project Name', exact: true }).fill('Automatically saved title');
  await expect.poll(async () => (await (await request.get('/api/projects/' + project.id)).json()).name).toBe('Automatically saved title');
  await page.getByRole('spinbutton', { name: 'Target Duration (Seconds)' }).fill('0');
  await expect(page.getByRole('status').filter({ hasText: 'Needs attention' })).toBeAttached();
  await page.keyboard.press(saveShortcut);
  expect((await (await request.get('/api/projects/' + project.id)).json()).targetDurationSec).toBeGreaterThan(0);
  await page.getByRole('dialog', { name: 'Project Settings', exact: true }).getByRole('button', { name: 'Close', exact: true }).click();
  const guard = page.getByRole('dialog', { name: 'Unsaved project changes' });
  await expect(guard).toBeVisible();
  await guard.getByRole('button', { name: 'Return to editor' }).click();
  await expect(page.getByRole('spinbutton', { name: 'Target Duration (Seconds)' })).toHaveValue('0');
});

test('failed writes retain the field value and global Save retries the draft', async ({ page, project, request }) => {
  await page.goto('/?projectId=' + project.id);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  let failed = false;
  await page.route('**/api/projects/' + project.id, async route => {
    if (route.request().method() === 'PATCH' && !failed) {
      failed = true;
      await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Project folder unavailable' }) });
    } else await route.continue();
  });
  const name = page.getByRole('textbox', { name: 'Project Name', exact: true });
  await name.fill('Retained after failed write');
  await expect(page.getByRole('status').filter({ hasText: 'Couldn’t save' })).toBeAttached();
  await expect(name).toHaveValue('Retained after failed write');
  expect((await (await request.get('/api/projects/' + project.id)).json()).name).toBe(project.name);
  await page.keyboard.press(saveShortcut);
  await expect.poll(async () => (await (await request.get('/api/projects/' + project.id)).json()).name).toBe('Retained after failed write');
  await expect(page.getByRole('status').filter({ hasText: 'All changes saved' })).toBeAttached();
});

test('revision conflicts preserve local edits and block an explicit Save overwrite', async ({ page, project, request }) => {
  await page.goto('/?projectId=' + project.id);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.route('**/api/projects/' + project.id, async route => {
    if (route.request().method() === 'PATCH') await route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'Project changed in another session' }) });
    else await route.continue();
  });
  const name = page.getByRole('textbox', { name: 'Project Name', exact: true });
  await name.fill('Local conflicting draft');
  await expect(page.getByRole('status').filter({ hasText: 'Project changed elsewhere' })).toBeAttached();
  await page.keyboard.press(saveShortcut);
  await expect(name).toHaveValue('Local conflicting draft');
  expect((await (await request.get('/api/projects/' + project.id)).json()).name).toBe(project.name);
});

test.fixme('global Save includes an open Idea inspector', async ({ page, project, request }) => {
  const idea = Object.values(project.nodes as Record<string, { id: string; title: string; stage: string }>).find(node => node.stage === 'ideation')!;
  await page.goto('/?projectId=' + project.id);
  await page.getByRole('button', { name: 'Find node', exact: true }).click();
  const find = page.getByRole('textbox', { name: 'Find node' });
  await find.fill(idea.title);
  await find.press('Enter');
  const card = page.locator('.react-flow__node[data-id="' + idea.id + '"]');
  await card.hover();
  await card.getByRole('button', { name: 'Open in panel', exact: true }).click();
  const inspector = page.getByRole('region', { name: 'Selected node inspector' });
  await inspector.locator('textarea').first().fill('An editor saves an unfinished film.');
  await page.keyboard.press(saveShortcut);
  await expect.poll(async () => (await (await request.get('/api/projects/' + project.id)).json()).nodes[idea.id].prompt)
    .toBe('An editor saves an unfinished film.');
  await expect(page.getByRole('status').filter({ hasText: 'All changes saved' })).toBeAttached();
});

test('footer status fits laptop widths in both themes', async ({ page, project }, info) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/?projectId=' + project.id);
  const save = page.getByRole('contentinfo', { name: 'Project status' });
  await expect(save).toBeVisible();
  await expect(page.getByRole('toolbar', { name: 'Canvas tools' })).toBeVisible();
  await page.screenshot({ path: info.outputPath('save-dark.png') });
  await page.evaluate(() => { localStorage.setItem('studio_theme', 'paper-ink'); });
  await page.reload();
  await expect(save).toBeVisible();
  await page.screenshot({ path: info.outputPath('save-light.png') });
  const box = await save.boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(1280);
});

test.fixme('global Save includes a note while its text editor still has focus', async ({ page, project, request }) => {
  await page.goto('/?projectId=' + project.id);
  const pane = page.locator('.react-flow__pane');
  await page.getByRole('button', { name: 'Add note', exact: true }).dragTo(pane, { targetPosition: { x: 300, y: 120 } });
  const note = page.locator('.react-flow__node-stickyNote').first();
  await expect(note).toBeVisible();
  await note.dblclick({ position: { x: 100, y: 95 } });
  const field = page.getByRole('textbox', { name: 'Director note' });
  await field.fill('Keep the opening quiet.');
  await page.keyboard.press(saveShortcut);
  await expect.poll(async () => (await (await request.get('/api/projects/' + project.id)).json()).stickyNotes?.some((item: { text: string }) => item.text === 'Keep the opening quiet.')).toBe(true);
  await expect(field).toBeFocused();
});

test('an edit made during a slow automatic save is also saved', async ({ page, project, request }) => {
  await page.goto('/?projectId=' + project.id);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  let first = true;
  let started!: () => void;
  const startedSaving = new Promise<void>(resolve => { started = resolve; });
  await page.route('**/api/projects/' + project.id, async route => {
    if (route.request().method() === 'PATCH' && first) {
      first = false;
      started();
      // Keep the older write open longer than the newer edit's debounce interval.
      await new Promise(resolve => setTimeout(resolve, 1400));
    }
    await route.continue();
  });
  const name = page.getByRole('textbox', { name: 'Project Name', exact: true });
  await name.fill('First draft title');
  await startedSaving;
  await name.fill('Newer draft title');
  await expect.poll(async () => (await (await request.get('/api/projects/' + project.id)).json()).name).toBe('Newer draft title');
  await expect(name).toHaveValue('Newer draft title');
  await expect(page.getByRole('status').filter({ hasText: 'All changes saved' })).toBeAttached();
});

test('the global Save shortcut commits an inline project rename', async ({ page, project, request }) => {
  await page.goto('/?projectId=' + project.id);
  await page.getByRole('button', { name: project.name, exact: true }).click();
  await page.getByText('Rename Project', { exact: true }).click();
  const field = page.getByRole('textbox', { name: 'Project name', exact: true });
  await field.fill('Renamed by global Save');
  await page.keyboard.press(saveShortcut);
  await expect.poll(async () => (await (await request.get('/api/projects/' + project.id)).json()).name).toBe('Renamed by global Save');
  await expect(page.getByRole('button', { name: 'Renamed by global Save', exact: true })).toBeVisible();
});

test('clearing the genre in settings removes it from the saved project', async ({ page, project, request }) => {
  const genreOf = async () => (await (await request.get('/api/projects/' + project.id)).json()).projectIntent?.genre;
  await page.goto('/?projectId=' + project.id);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const genre = page.getByPlaceholder('e.g. Drama, Noir, Documentary');
  await genre.fill('Noir');
  await page.keyboard.press(saveShortcut);
  await expect.poll(genreOf).toBe('Noir');
  await genre.fill('');
  await page.keyboard.press(saveShortcut);
  await expect.poll(genreOf).toBeUndefined();
});
