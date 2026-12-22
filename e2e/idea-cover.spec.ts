import { expect, test } from './fixtures';

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

test('the cover takes a colour or an image and can be removed', async ({ page, project, request }) => {
  const artifacts = async () => {
    const saved = await (await request.get('/api/projects/' + project.id)).json();
    return (Object.values(saved.nodes) as any[]).find((node) => node.stage === 'ideation')?.artifacts ?? {};
  };
  // The animated background makes every action take seconds in software rendering.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/?projectId=${project.id}&workspace=linear`);
  const cover = page.getByTestId('idea-cover');
  const premise = page.getByLabel('Premise', { exact: true });
  await expect(premise).toBeVisible();
  await expect(cover).toHaveCount(0);

  // The whole empty box opens the menu, not only its words.
  const empty = page.getByRole('button', { name: 'Add cover', exact: true });
  const emptyBox = await empty.boundingBox();
  await empty.click({ position: { x: 20, y: 20 } });
  await page.getByRole('button', { name: 'Dusk', exact: true }).click();
  await expect(cover).toBeVisible();
  await expect.poll(async () => (await artifacts()).coverColor).toBe('dusk');

  // The title straddles the cover's lower edge, and the edit action shows on hover.
  const title = page.getByLabel('Project title', { exact: true });
  const [coverBox, titleBox] = [await cover.boundingBox(), await title.boundingBox()];
  expect(Math.abs(coverBox!.y + coverBox!.height - (titleBox!.y + titleBox!.height / 2))).toBeLessThan(2);
  expect(coverBox!.height / emptyBox!.height).toBeCloseTo(2, 1);
  expect(coverBox!.width).toBeGreaterThan(titleBox!.width);
  const edit = cover.getByRole('button', { name: 'Edit cover' });
  await page.mouse.move(0, 0);
  await expect(edit).toHaveCSS('opacity', '0');
  await cover.hover();
  await expect(edit).toHaveCSS('opacity', '1');

  await edit.click({ position: { x: 20, y: 20 } });
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Upload image…' }).click();
  await (await chooser).setFiles({ name: 'cover.png', mimeType: 'image/png', buffer: png });
  await expect(cover.getByRole('img')).toBeVisible();
  expect((await artifacts()).coverColor).toBeUndefined();

  // Autosaving the idea keeps the cover, and removing it lasts past a reload.
  await premise.fill('A lighthouse keeper hears the sea answer back.');
  await expect.poll(async () => (await artifacts()).pitch).toBe('A lighthouse keeper hears the sea answer back.');
  expect((await artifacts()).coverImageUrl).toBeTruthy();
  await edit.click();
  await page.getByRole('button', { name: 'Remove cover' }).click();
  await expect(cover).toHaveCount(0);
  await page.reload();
  await expect(premise).toBeVisible();
  await expect(cover).toHaveCount(0);
  expect((await artifacts()).coverImageUrl).toBeUndefined();
});

test('the project menu carries the save state', async ({ page, project }) => {
  await page.goto(`/?projectId=${project.id}&workspace=linear`);
  await expect(page.getByRole('contentinfo', { name: 'Project status' })).toBeVisible();
  await page.getByRole('button', { name: project.name, exact: true }).click();
  await expect(page.getByTestId('project-save-status')).toContainText('All changes saved');
  await page.keyboard.press('Escape');

  await page.route('**/api/projects/' + project.id + '/nodes/**', (route) => route.request().method() === 'PATCH'
    ? route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Project folder unavailable' }) })
    : route.continue());
  await page.getByLabel('Premise', { exact: true }).fill('This one will not reach the disk.');
  await expect(page.getByRole('status').filter({ hasText: 'Couldn’t save' })).toBeAttached();
  await page.getByRole('button', { name: project.name, exact: true }).click();
  await expect(page.getByTestId('project-save-status')).toContainText('Couldn’t save');
});
