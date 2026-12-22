import { test, expect } from './fixtures';

test("a Story follows the Idea's brief until it changes a field", async ({ page, request }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });

  await page.route('**/api/monitoring', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, services: [] }),
    });
  });

  await page.goto('/projects/new');
  await page.getByLabel('Idea', { exact: true }).fill('A watchmaker discovers a clock that runs backward.');
  await page.getByLabel('Project name', { exact: true }).fill(`Brief Inheritance ${Date.now()}`);

  const createResponsePromise = page.waitForResponse(
    (res) => res.url().endsWith('/api/projects/create') && res.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Start Writing', exact: true }).click();
  const createResponse = await createResponsePromise;
  expect(createResponse.ok()).toBeTruthy();
  const { project } = await createResponse.json();
  const projectId = project.id as string;
  expect(projectId).toBeTruthy();

  await expect(page.getByRole('button', { name: 'Linear', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );

  await page.getByRole('button', { name: 'Start story', exact: true }).click();

  const ideaBrief = page.getByRole('button', { name: 'Edit creative brief', exact: true });
  const storyBrief = page.getByRole('button', { name: 'Edit story brief', exact: true });
  const ideaDialog = page.getByRole('dialog', { name: 'Creative brief', exact: true });
  const storyDialog = page.getByRole('dialog', { name: 'Story brief', exact: true });

  await ideaBrief.click();
  await ideaDialog.getByLabel('Runtime (seconds)', { exact: true }).fill('45');
  await ideaDialog.getByRole('button', { name: 'Save brief', exact: true }).click();
  await expect(ideaDialog).toBeHidden();
  await expect(storyBrief).toContainText('45s');

  await storyBrief.click();
  await storyDialog.getByLabel('Runtime (seconds)', { exact: true }).fill('60');
  await storyDialog.getByRole('button', { name: 'Save brief', exact: true }).click();
  await expect(storyDialog).toBeHidden();
  await expect(storyBrief).toContainText('60s');

  await ideaBrief.click();
  await ideaDialog.getByLabel('Runtime (seconds)', { exact: true }).fill('90');
  await ideaDialog.getByRole('button', { name: 'Save brief', exact: true }).click();
  await expect(ideaDialog).toBeHidden();
  await expect(ideaBrief).toContainText('90s');
  await expect(storyBrief).toContainText('60s');

  await storyBrief.click();
  await storyDialog.getByLabel('Runtime (seconds)', { exact: true }).fill('');
  await storyDialog.getByRole('button', { name: 'Save brief', exact: true }).click();
  await expect(storyDialog).toBeHidden();
  await expect(storyBrief).toContainText('90s');

  await page.reload();
  await expect(page.getByRole('button', { name: 'Linear', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(storyBrief).toContainText('90s');

  const persistedRes = await request.get(`/api/projects/${encodeURIComponent(projectId)}`);
  expect(persistedRes.ok()).toBeTruthy();
  const persisted = await persistedRes.json();
  const storyNode = (
    Object.values(persisted.nodes) as Array<{ stage: string; creativeBrief?: Record<string, unknown> }>
  ).find((node) => node.stage === 'story');
  expect(storyNode).toBeTruthy();
  expect(storyNode?.creativeBrief ?? {}).not.toHaveProperty('durationSec');
});

test('Treatment grain and palette are kept, and grain can be unset again', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/projects/new');
  await page.getByLabel('Idea', { exact: true }).fill('A watchmaker discovers a clock that runs backward.');
  await page.getByLabel('Project name', { exact: true }).fill(`Treatment fields ${Date.now()}`);
  await page.getByRole('button', { name: 'Start Writing', exact: true }).click();
  await page.getByRole('button', { name: 'Start story', exact: true }).click();
  await page.getByRole('button', { name: 'Add Treatment', exact: true }).click();

  const grain = page.getByRole('combobox', { name: 'Grain', exact: true });
  const blackAndWhite = page.getByRole('button', { name: 'Black and white', exact: true });
  const pickGrain = async (level: string) => {
    const saved = page.waitForResponse((res) => res.request().method() === 'PATCH' && /\/nodes\//.test(res.url()) && res.ok());
    await grain.click();
    await page.getByRole('option', { name: level, exact: true }).click();
    await saved;
  };
  const reopen = async () => {
    await page.reload();
    await page.getByRole('button', { name: 'Edit Treatment', exact: true }).click();
  };

  await expect(grain).toHaveText('Not set');
  await pickGrain('Heavy');
  const paletteSaved = page.waitForResponse((res) => res.request().method() === 'PATCH' && /\/nodes\//.test(res.url()) && res.ok());
  await blackAndWhite.click();
  await paletteSaved;
  await reopen();
  await expect(grain).toHaveText('Heavy');
  await expect(blackAndWhite).toHaveAttribute('aria-pressed', 'true');

  await pickGrain('Not set');
  // Closing right after typing still saves.
  await page.getByLabel('Feel', { exact: true }).fill('Quiet dread');
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click();
  await expect(page.getByLabel('Feel', { exact: true })).toHaveCount(0);
  await reopen();
  await expect(page.getByLabel('Feel', { exact: true })).toHaveValue('Quiet dread');
  await expect(grain).toHaveText('Not set');
  await expect(blackAndWhite).toHaveAttribute('aria-pressed', 'true');
});

test('Treatment edits made around a slow save are kept, and Generate uses the latest fields', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/projects/new');
  await page.getByLabel('Idea', { exact: true }).fill('A watchmaker discovers a clock that runs backward.');
  await page.getByLabel('Project name', { exact: true }).fill(`Slow saves ${Date.now()}`);
  await page.getByRole('button', { name: 'Start Writing', exact: true }).click();
  await page.getByRole('button', { name: 'Start story', exact: true }).click();
  await page.getByRole('button', { name: 'Add Treatment', exact: true }).click();

  const feel = page.getByLabel('Feel', { exact: true });
  const close = page.getByRole('button', { name: 'Close dialog', exact: true });
  const isTreatmentSave = (request: import('@playwright/test').Request) =>
    request.method() === 'PATCH' && Boolean(request.postDataJSON()?.treatment);
  const saved = () => page.waitForResponse((res) => isTreatmentSave(res.request()) && res.ok());
  const saving = () => page.waitForRequest(isTreatmentSave);
  const reopen = async () => {
    await expect(feel).toHaveCount(0);
    await page.reload();
    await page.getByRole('button', { name: 'Edit Treatment', exact: true }).click();
  };

  const first = saved();
  await feel.fill('Calm');
  await first;
  await page.route('**/nodes/*', async (route) => {
    if (isTreatmentSave(route.request())) await new Promise((resolve) => setTimeout(resolve, 1200));
    await route.continue();
  });

  // Changed back while the first change is still being saved.
  const tense = saving();
  await feel.fill('Tense');
  await tense;
  await feel.fill('Calm');
  await close.click();
  await reopen();
  await expect(feel).toHaveValue('Calm');

  // Edited again while the form is closing.
  const closingSave = saving();
  await feel.fill('Uneasy');
  await close.click();
  await closingSave;
  await page.getByLabel('Pace', { exact: true }).fill('Unhurried');
  await reopen();
  await expect(feel).toHaveValue('Uneasy');
  await expect(page.getByLabel('Pace', { exact: true })).toHaveValue('Unhurried');

  // Generate waits for the save, and sends the revision that includes it.
  const order: string[] = [];
  let savedRevision: number | undefined;
  let sentRevision: number | undefined;
  page.on('response', async (res) => {
    if (!isTreatmentSave(res.request())) return;
    savedRevision = (await res.json()).project.revision;
    order.push('saved');
  });
  await page.route('**/images/generate', async (route) => {
    order.push('generate');
    sentRevision = route.request().postDataJSON().revision;
    await route.fulfill({ status: 202, json: { success: true } });
  });
  const generate = page.waitForRequest('**/images/generate');
  await page.getByRole('button', { name: 'Black and white', exact: true }).click();
  await page.getByRole('button', { name: 'Generate', exact: true }).click();
  await generate;
  await expect.poll(() => sentRevision).toBeDefined();
  expect(order).toEqual(['saved', 'generate']);
  expect(sentRevision).toBe(savedRevision);
});
