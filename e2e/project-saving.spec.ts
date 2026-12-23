import fs from 'node:fs/promises';
import path from 'node:path';
import { test, expect, openProjectSettings } from './fixtures';
const saveShortcut = process.platform === 'darwin' ? 'Meta+s' : 'Control+s';

test('Save project flushes open settings and records an immutable save point without duplicating unchanged saves', async ({ page, project, request, scratch }) => {
  await page.goto('/?projectId=' + project.id + '&workspace=nodes');
  await openProjectSettings(page);
  const name = page.getByRole('textbox', { name: 'Project Name', exact: true });
  await name.fill('Saved from global shortcut');
  await page.keyboard.press(saveShortcut);
  await expect.poll(async () => (await (await request.get('/api/projects/' + project.id)).json()).name).toBe('Saved from global shortcut');
  const markerPath = path.join(scratch, '.studio/history/last-explicit-save.json');
  await expect.poll(async () => fs.readFile(markerPath, 'utf8').catch(() => '')).not.toBe('');
  const first = JSON.parse(await fs.readFile(markerPath, 'utf8'));
  const snapshot = JSON.parse(await fs.readFile(path.join(scratch, '.studio/history', first.id + '.json'), 'utf8'));
  expect(snapshot.name).toBe('Saved from global shortcut');
  // The save point is on disk before the page has heard so, and a press until then joins the save under way.
  await expect(async () => {
    const saved = page.waitForResponse(response => response.url().endsWith('/save') && response.request().method() === 'POST', { timeout: 2_000 });
    await page.keyboard.press(saveShortcut);
    await saved;
  }).toPass();
  expect(JSON.parse(await fs.readFile(markerPath, 'utf8'))).toEqual(first);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Saved from global shortcut', exact: true })).toBeVisible();
});

test('ordinary settings save automatically and invalid drafts prevent navigation', async ({ page, project, request }) => {
  await page.goto('/?projectId=' + project.id + '&workspace=nodes');
  await openProjectSettings(page);
  await page.getByRole('textbox', { name: 'Project Name', exact: true }).fill('Automatically saved title');
  await expect.poll(async () => (await (await request.get('/api/projects/' + project.id)).json()).name).toBe('Automatically saved title');
  await page.getByRole('textbox', { name: 'Project Name', exact: true }).fill('');
  await expect(page.getByRole('status').filter({ hasText: 'Needs attention' })).toBeAttached();
  await page.keyboard.press(saveShortcut);
  expect((await (await request.get('/api/projects/' + project.id)).json()).name).toBe('Automatically saved title');
  await page.getByRole('dialog', { name: 'Project Settings', exact: true }).getByRole('button', { name: 'Close', exact: true }).click();
  const guard = page.getByRole('dialog', { name: 'Unsaved project changes' });
  await expect(guard).toBeVisible();
  await guard.getByRole('button', { name: 'Return to editor' }).click();
  await expect(page.getByRole('textbox', { name: 'Project Name', exact: true })).toHaveValue('');
});

test('failed writes retain the field value and global Save retries the draft', async ({ page, project, request }) => {
  await page.goto('/?projectId=' + project.id + '&workspace=nodes');
  await openProjectSettings(page);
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
  await page.goto('/?projectId=' + project.id + '&workspace=nodes');
  await openProjectSettings(page);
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

test('global Save includes an open Idea inspector', async ({ page, project, request }) => {
  const idea = Object.values(project.nodes as Record<string, { id: string; title: string; stage: string }>).find(node => node.stage === 'ideation')!;
  await page.goto('/?projectId=' + project.id + '&workspace=nodes');
  await page.getByRole('button', { name: 'Find node', exact: true }).click();
  const find = page.getByRole('textbox', { name: 'Find node' });
  await find.fill(idea.title);
  await find.press('Enter');
  const card = page.locator('.react-flow__node[data-id="' + idea.id + '"]');
  await card.hover();
  await card.getByRole('button', { name: 'Open in panel', exact: true }).click();
  const inspector = page.getByRole('region', { name: 'Selected node inspector' });
  await inspector.getByRole('textbox', { name: 'Pitch', exact: true }).fill('An editor saves an unfinished film.');
  await page.keyboard.press(saveShortcut);
  await expect.poll(async () => (await (await request.get('/api/projects/' + project.id)).json()).nodes[idea.id].artifacts.pitch)
    .toBe('An editor saves an unfinished film.');
  await expect(page.getByRole('status').filter({ hasText: 'All changes saved' })).toBeAttached();
});

test('footer status fits laptop widths in both themes', async ({ page, project }, info) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/?projectId=' + project.id + '&workspace=nodes');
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

test('global Save includes a note while its text editor still has focus', async ({ page, project, request }) => {
  await page.goto('/?projectId=' + project.id + '&workspace=nodes');
  const pane = page.locator('.react-flow__pane');
  await page.getByRole('button', { name: 'Add note', exact: true }).dragTo(pane, { targetPosition: { x: 300, y: 120 } });
  const note = page.locator('.react-flow__node-stickyNote').first();
  await expect(note).toBeVisible();
  await note.dblclick();
  const field = page.getByRole('textbox', { name: 'Director note' });
  await field.fill('Keep the opening quiet.');
  await page.keyboard.press(saveShortcut);
  await expect.poll(async () => (await (await request.get('/api/projects/' + project.id)).json()).stickyNotes?.some((item: { text: string }) => item.text === 'Keep the opening quiet.')).toBe(true);
  await expect(field).toBeFocused();
});

test('an edit made during a slow automatic save is also saved', async ({ page, project, request }) => {
  await page.goto('/?projectId=' + project.id + '&workspace=nodes');
  await openProjectSettings(page);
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
  await page.goto('/?projectId=' + project.id + '&workspace=nodes');
  await page.getByRole('button', { name: project.name, exact: true }).click();
  await page.getByText('Rename Project', { exact: true }).click();
  const field = page.getByRole('textbox', { name: 'Project name', exact: true });
  await field.fill('Renamed by global Save');
  await page.keyboard.press(saveShortcut);
  await expect.poll(async () => (await (await request.get('/api/projects/' + project.id)).json()).name).toBe('Renamed by global Save');
  await expect(page.getByRole('button', { name: 'Renamed by global Save', exact: true })).toBeVisible();
});

test('project defaults preserve creative settings from older projects', async ({ page, project, request }) => {
  const url = '/api/projects/' + project.id;
  const before = await (await request.get(url)).json();
  const idea = (Object.values(before.nodes) as Array<{ id: string; stage: string }>).find((node) => node.stage === 'ideation')!;
  const seed = await request.patch(`${url}/nodes/${idea.id}`, { data: {
    creativeBrief: { kind: 'Documentary', genre: 'Noir', language: 'en' },
  } });
  expect(seed.ok()).toBe(true);
  await page.goto('/?projectId=' + project.id + '&workspace=nodes');
  await openProjectSettings(page);
  const settings = page.getByRole('dialog', { name: 'Project Settings' });
  await expect(settings.getByText(/Genre|Work Mode|Target Duration|Typography/)).toHaveCount(0);
  await settings.getByRole('textbox', { name: 'Project Name', exact: true }).fill('Updated defaults');
  await page.keyboard.press(saveShortcut);
  await expect.poll(async () => (await (await request.get(url)).json()).nodes[idea.id].creativeBrief)
    .toMatchObject({ kind: 'Documentary', genre: 'Noir', language: 'en' });
});
