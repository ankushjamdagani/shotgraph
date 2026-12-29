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

  // The whole empty box opens the menu, not only its words, and sits to the right of the title.
  const empty = page.getByRole('button', { name: 'Add cover', exact: true });
  const title = page.getByLabel('Project title', { exact: true });
  const [emptyBox, titleBefore] = await Promise.all([empty.boundingBox(), title.boundingBox()]);
  expect(titleBefore!.x + titleBefore!.width).toBeLessThanOrEqual(emptyBox!.x + 1);
  expect(emptyBox!.height / emptyBox!.width).toBeCloseTo(1.5, 1);

  await premise.fill('A lighthouse keeper');
  await empty.click({ position: { x: 20, y: 20 } });
  await page.getByRole('button', { name: 'Dusk', exact: true }).click();
  await expect(cover).toBeVisible();
  await expect.poll(async () => (await artifacts()).coverColor).toBe('dusk');
  await expect(premise).toHaveText('A lighthouse keeper');

  const [coverBox, titleAfter, premiseBox] = await Promise.all([
    cover.boundingBox(),
    title.boundingBox(),
    premise.boundingBox(),
  ]);
  expect(coverBox!.width).toBeGreaterThan(emptyBox!.width);
  expect(titleAfter!.y).toBeGreaterThan(coverBox!.y);
  expect(titleAfter!.y + titleAfter!.height).toBeLessThan(coverBox!.y + coverBox!.height);
  expect(premiseBox!.y).toBeGreaterThan(coverBox!.y + coverBox!.height);
  const edit = cover.getByRole('button', { name: 'Edit cover' });
  await expect(edit).toBeVisible();
  await edit.click();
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
  await expect(page.locator('header').getByRole('status')).toHaveText(/All changes saved/);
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
