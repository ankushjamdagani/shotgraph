import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from './fixtures';

test('quick create opens Write, autosaves Idea/Story/Script, and persists across Canvas round-trip', async ({
  page,
  request,
  ports,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });

  // Stub monitoring & AI endpoints so the test never depends on external services or LLMs.
  await page.route('**/api/monitoring', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, services: [] }),
    });
  });

  const captureDir = process.env.WRITE_CAPTURE;
  const captureStage = async (name: string) => {
    if (!captureDir) return;
    fs.mkdirSync(captureDir, { recursive: true });
    await page.screenshot({ path: path.join(captureDir, `${name}.png`), fullPage: true });
  };

  await page.route('**/api/skills/execute', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, result: {} }),
    });
  });

  await page.route('**/api/projects/*/ai/writing-partner', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        reply: 'Try raising the personal stakes in the opening scene.',
        suggestion: {
          title: 'Opening beat',
          targetField: 'notes',
          previewText: 'She checks the locked drawer before leaving.',
        },
      }),
    });
  });

  const uniqueTitle = `Write Workspace ${Date.now()}`;

  // 1. Real quick create from NewProjectWizard -> opens Write directly
  await page.goto('/projects/new');
  await page.getByLabel('Idea', { exact: true }).fill('A watchmaker discovers a clock that runs backward.');
  await page.getByLabel('Project name', { exact: true }).fill(uniqueTitle);

  const createResponsePromise = page.waitForResponse(
    (res) => res.url().endsWith('/api/projects/create') && res.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Start Writing', exact: true }).click();
  const createResponse = await createResponsePromise;
  expect(createResponse.ok()).toBeTruthy();
  const createdBody = await createResponse.json();
  const projectId = createdBody.project.id as string;
  expect(projectId).toBeTruthy();

  // Verify Write workspace is open with active underline tab
  await expect(page.getByRole('button', { name: 'Write', exact: true })).toHaveAttribute('aria-current', 'page');

  // 2. Manual editing in Idea + autosave
  await page.getByLabel('Logline', { exact: true }).fill('A horologist races to stop a timepiece from erasing her memory.');
  await page.getByLabel('Notes', { exact: true }).fill('Ticking motif; warm tungsten workshop.');

  // Wait for 750ms debounce autosave to complete
  await page.waitForTimeout(1200);
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();

  // Exercise mocked Writing Partner Insert + Dismiss on Idea
  await page.getByLabel('Ask anything', { exact: true }).fill('Suggest an opening beat for notes.');
  await page.getByRole('button', { name: 'Send to writing partner', exact: true }).click();
  await expect(page.getByText('She checks the locked drawer before leaving.')).toBeVisible();
  await page.getByRole('button', { name: 'Insert', exact: true }).click();
  await expect(page.getByText('Inserted', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Notes', { exact: true })).toHaveValue(
    /She checks the locked drawer before leaving\./,
  );

  await page.getByLabel('Ask anything', { exact: true }).fill('Give another note option.');
  await page.getByRole('button', { name: 'Send to writing partner', exact: true }).click();
  await page.getByRole('button', { name: 'Dismiss', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Dismiss', exact: true })).toHaveCount(0);

  await captureStage('01-idea');

  // 3. Switch to Story, add a beat, and autosave
  await page.getByRole('navigation', { name: 'Writing stages' }).getByRole('button', { name: 'Story', exact: true }).click();
  await page.getByRole('button', { name: 'Add beat', exact: true }).first().click();
  await page.getByLabel('Beat title', { exact: true }).first().fill('The Reversed Chime');
  await page.getByLabel('Beat summary', { exact: true }).first().fill('Midnight strikes twice in reverse.');

  await page.waitForTimeout(1200);
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
  await captureStage('02-story');

  // 4. Switch to Script, add first scene, edit slugline & action, and autosave
  await page.getByRole('navigation', { name: 'Writing stages' }).getByRole('button', { name: 'Script', exact: true }).click();
  await page.getByRole('button', { name: 'Add first scene', exact: true }).click();
  await page.getByLabel('Scene heading', { exact: true }).fill('INT. WATCH WORKSHOP - NIGHT');
  await page.getByLabel('Action line 1', { exact: true }).fill('Brass gears spin counter-clockwise under a single desk lamp.');

  await page.waitForTimeout(1200);
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
  await captureStage('03-script');

  // 5. Return to Canvas and reopen Write
  await page.getByRole('button', { name: 'Canvas', exact: true }).click();
  await expect(page.locator('header.studio-header')).toBeVisible();

  await page.locator('header.studio-header').getByRole('button', { name: 'Write', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Write', exact: true })).toHaveAttribute('aria-current', 'page');

  // 6. Assert persistence via server API after delay (catches late autosave overwrites)
  await page.waitForTimeout(1200);
  const persistedRes = await request.get(`http://127.0.0.1:${ports.api}/api/projects/${encodeURIComponent(projectId)}`);
  expect(persistedRes.ok()).toBeTruthy();
  const persisted = await persistedRes.json();

  expect(persisted.name).toBe(uniqueTitle);
  const nodes = Object.values(persisted.nodes) as Array<any>;
  const ideaNode = nodes.find((n) => n.stage === 'ideation');
  const storyNode = nodes.find((n) => n.stage === 'story');
  const scriptNode = nodes.find((n) => n.stage === 'script');

  expect(ideaNode?.artifacts?.logLine).toBe('A horologist races to stop a timepiece from erasing her memory.');
  expect(ideaNode?.artifacts?.notes).toContain('Ticking motif; warm tungsten workshop.');
  expect(ideaNode?.artifacts?.notes).toContain('She checks the locked drawer before leaving.');
  expect(storyNode?.artifacts?.beats?.[0]?.title).toBe('The Reversed Chime');
  expect(scriptNode?.artifacts?.scenes?.[0]?.slugline).toContain('WATCH WORKSHOP');
  expect(scriptNode?.artifacts?.scenes?.[0]?.elements?.[0]?.description).toContain('Brass gears');
});
