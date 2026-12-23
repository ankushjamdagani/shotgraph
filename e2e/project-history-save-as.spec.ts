import { test, expect, openProjectSettings } from './fixtures';
const shortcut = process.platform === 'darwin' ? 'Meta+s' : 'Control+s';

test('moves save status into a thin footer and exposes an updating durable history list', async ({ page, project, request }, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // The footer reads the health of the local monitoring stacks; report them up so the test does not depend on
  // GlitchTip/Langfuse running on this machine (their probe also times out under parallel load).
  await page.route('**/api/monitoring', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    await route.fulfill({ response, json: { ...body, services: body.services.map((service: object) => ({ ...service, health: 'up' })) } });
  });
  await page.goto('/?projectId=' + project.id + '&workspace=nodes');
  const header = page.locator('header.studio-header');
  await expect(header.getByRole('button', { name: 'Save project', exact: true })).toHaveCount(0);
  const footer = page.getByRole('contentinfo', { name: 'Project status' });
  await expect(footer.getByRole('status').filter({ hasText: 'All changes saved' })).toBeVisible();
  await expect(footer.getByLabel('Project path', { exact: true })).toHaveText(project.projectRoot);
  await expect(footer.getByText('Local project', { exact: true })).toHaveCount(0);
  const systemStatus = footer.getByRole('button', { name: /^System status\./ });
  await expect(systemStatus).toHaveText('Connected');
  await expect(systemStatus).toHaveAttribute('aria-label', /Studio service: Connected/);
  await systemStatus.click();
  await expect(page.getByRole('dialog', { name: 'System status' }).getByTestId('connection-dot')).toHaveCSS('background-color', 'rgb(34, 160, 107)');
  await page.keyboard.press('Escape');
  expect((await footer.boundingBox())!.height).toBeLessThanOrEqual(26);
  await header.getByRole('button', { name: project.name, exact: true }).click();
  const menu = page.getByTestId('project-title-menu');
  await expect(menu.getByRole('button', { name: 'Save project', exact: true })).toHaveCount(0);
  await expect(menu.getByRole('button', { name: 'Save as…', exact: true })).toBeVisible();
  await expect(menu.getByRole('button', { name: 'History', exact: true })).toHaveCount(0);
  const actions = await menu.getByRole('button').allTextContents();
  expect(actions.findIndex(label => label.includes('Save as'))).toBe(actions.findIndex(label => label.includes('Duplicate Project')) + 1);
  await expect(menu.getByRole('button', { name: 'Save as…', exact: true }).locator('svg')).toHaveCount(1);
  await page.keyboard.press('Escape');
  const canvasWidth = (await page.locator('main.studio-main').boundingBox())!.width;
  await header.getByRole('button', { name: 'History', exact: true }).click();
  const history = page.getByRole('dialog', { name: 'Project history' });
  expect((await page.locator('main.studio-main').boundingBox())!.width).toBe(canvasWidth);
  expect((await history.boundingBox())!.height).toBeLessThan(500);
  const before=(await(await request.get('/api/projects/'+project.id+'/history')).json()).entries.length;
  await expect(history.getByRole('listitem')).toHaveCount(before);
  const save=page.waitForResponse(response=>response.url().endsWith('/save')&&response.request().method()==='POST');
  await page.keyboard.press(shortcut);expect((await save).ok()).toBeTruthy();
  await expect(history.getByRole('listitem')).toHaveCount(before);
  await openProjectSettings(page);
  await page.getByRole('textbox', { name: 'Project Name', exact: true }).fill('History title');
  await expect(header.getByRole('button', { name: 'History title', exact: true })).toBeAttached();
  await page.keyboard.press('Escape');
  await page.reload();
  await header.getByRole('button', { name: 'History', exact: true }).click();
  await expect(history.getByText('Renamed project', { exact: true })).toBeVisible();
  await expect(history.getByText(project.name + ' → History title', { exact: true })).toBeVisible();
  await expect(history).toHaveCSS('opacity', '1');
  await page.screenshot({ path: info.outputPath('history-dark.png') });
  await page.evaluate(() => { localStorage.setItem('studio_theme', 'paper-ink'); });
  await page.reload();
  await header.getByRole('button', { name: 'History', exact: true }).click();
  await expect(history.getByText('Renamed project', { exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath('history-light.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(footer).toBeVisible();
  await expect(history.getByRole('button', { name: 'Close history' })).toBeVisible();
  await page.screenshot({ path: info.outputPath('history-mobile.png') });
  await history.getByRole('button', { name: 'Close history' }).click();
  await expect(history).toHaveCount(0);
  await header.getByRole('button', { name: 'History', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(history).toHaveCount(0);
  await expect(header.getByRole('button', { name: 'History', exact: true })).toBeFocused();
});

test('Save as flushes edits, creates a named independent project, and opens it', async ({ page, project, request, scratch }) => {
  const destination = scratch + '-copy';
  let copyId: string | undefined;
  try {
    await page.goto('/?projectId=' + project.id + '&workspace=nodes');
    await page.getByRole('button', { name: project.name, exact: true }).click();
    await page.getByRole('button', { name: 'Save as…', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Save project as' });
    await dialog.getByRole('textbox', { name: 'Project name', exact: true }).fill('An independent cut');
    await dialog.getByRole('textbox', { name: 'New project folder' }).fill(destination);
    const result = page.waitForResponse(response => response.url().endsWith('/save-as') && response.request().method() === 'POST');
    await dialog.getByRole('button', { name: 'Save as', exact: true }).click();
    const response = await result;
    expect(response.ok()).toBeTruthy();
    const data = await response.json(); copyId = data.project.id;
    expect(copyId).not.toBe(project.id);
    await expect(page).toHaveURL(url => url.searchParams.get('projectId') === copyId);
    await expect(page.getByRole('button', { name: 'An independent cut', exact: true })).toBeVisible();
    expect((await (await request.get('/api/projects/' + project.id)).json()).name).toBe(project.name);
  } finally {
    if (copyId) await request.post('/api/projects/' + copyId + '/remove', { data: { moveToTrash: false } });
    const fs = await import('node:fs/promises');
    await fs.rm(destination, { recursive: true, force: true });
  }
});

test('Save as reports an existing destination and preserves its inputs', async ({ page, project, scratch }) => {
  await page.goto('/?projectId=' + project.id + '&workspace=nodes');
  await page.getByRole('button', { name: project.name, exact: true }).click();
  await page.getByRole('button', { name: 'Save as…', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Save project as' });
  await dialog.getByRole('textbox', { name: 'Project name', exact: true }).fill('Keep this name');
  await dialog.getByRole('textbox', { name: 'New project folder' }).fill(scratch);
  await dialog.getByRole('button', { name: 'Save as', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('outside the source project');
  await expect(dialog.getByRole('textbox', { name: 'Project name', exact: true })).toHaveValue('Keep this name');
});


test('AI Providers uses the same tab styling and icon treatment as the other settings tabs', async ({ page, project }, info) => {
  await page.goto('/?projectId=' + project.id + '&workspace=nodes');
  await openProjectSettings(page);
  const settings = page.getByRole('dialog', { name: 'Project Settings', exact: true });
  const general = settings.getByRole('button', { name: 'General Specs', exact: true });
  const providers = settings.getByRole('button', { name: 'AI Providers', exact: true });
  await expect(providers.locator('svg')).toHaveCount(1);
  const styles = (element: Element) => {
    const css = getComputedStyle(element);
    return { fontFamily: css.fontFamily, fontWeight: css.fontWeight, fontSize: css.fontSize, display: css.display, gap: css.gap, padding: css.padding };
  };
  expect(await providers.evaluate(styles)).toEqual(await general.evaluate(styles));
  await providers.click();
  await expect(providers).toHaveClass(/border-accent-primary/);
  await expect(providers).toHaveCSS('border-bottom-color', 'rgb(255, 255, 255)');
  await page.screenshot({ path: info.outputPath('settings-providers.png') });
});
