import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';

/** Trash is answered here: a test must never fill the real Finder Trash. */
async function stubTrash(page: Page, answer: { status: number; json: object }) {
  await page.route('**/api/projects/*/remove', async (route) => {
    if (route.request().postDataJSON().moveToTrash) await route.fulfill(answer);
    else await route.continue();
  });
}
async function openDelete(page: Page, name: string) {
  await page.locator('header.studio-header').getByRole('button', { name, exact: true }).click();
  await page.getByTestId('project-title-menu').getByRole('button', { name: /^Delete Project…/ }).click();
  const dialog = page.getByRole('alertdialog', { name: `Delete “${name}”?` });
  await expect(dialog).toBeVisible();
  return dialog;
}

test('deleting from inside a project explains itself, shows a failure in place and cancels cleanly', async ({ page, project }) => {
  await stubTrash(page, { status: 500, json: { success: false, error: 'Could not move the project to Trash. Its files were kept.' } });
  await page.goto('/?projectId=' + project.id + '&workspace=nodes');
  const dialog = await openDelete(page, project.name);
  await expect(dialog.getByText(project.projectRoot)).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Move to Trash' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Its files were kept.');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.locator('header.studio-header').getByRole('button', { name: project.name, exact: true })).toBeFocused();
});

test('moving to Trash from inside a project returns to Projects and says so', async ({ page, project }) => {
  await stubTrash(page, { status: 200, json: { success: true } });
  await page.goto('/?projectId=' + project.id + '&workspace=nodes');
  await (await openDelete(page, project.name)).getByRole('button', { name: 'Move to Trash' }).click();
  await expect(page.getByText('Moved to Trash', { exact: true })).toBeVisible();
  await expect(page).not.toHaveURL(/projectId=/);
});

test('removing from the list keeps the files, can be undone, and closes other windows on the project', async ({ page, context, project }) => {
  await page.goto('/?projectId=' + project.id + '&workspace=nodes');
  await context.route('**/api/monitoring', (route) => route.fulfill({ json: { services: [] } }));
  const other = await context.newPage();
  await other.goto('/?projectId=' + project.id + '&workspace=nodes');
  // A second window loads the whole canvas again, which takes about 8 seconds beside other workers.
  await expect(other.getByRole('contentinfo', { name: 'Project status' }).getByText('Connected')).toBeVisible({ timeout: 30_000 });
  await (await openDelete(page, project.name)).getByRole('button', { name: 'Remove from list' }).click();
  await expect(page.getByText('Removed from list', { exact: true })).toBeVisible();
  await expect(page.locator(`#project-card-${project.id}`)).toHaveCount(0);
  await expect(other.getByText('Project deleted in another window')).toBeVisible();
  await expect(other).not.toHaveURL(/projectId=/);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator(`#project-card-${project.id}`)).toBeVisible();
});

test('the Projects page deletes a project that changed since it was last opened', async ({ page, project, request }) => {
  await page.goto('/?projectId=' + project.id + '&workspace=nodes');
  await expect(page.locator('header.studio-header')).toBeVisible();
  await page.locator('header.studio-header').getByRole('button', { name: 'Projects', exact: true }).click();
  const card = page.locator(`#project-card-${project.id}`);
  await expect(card).toBeVisible();
  const renamed = await request.patch('/api/projects/' + project.id, { data: { name: 'Renamed elsewhere' } });
  expect(renamed.ok(), await renamed.text()).toBeTruthy();
  await card.hover();
  await card.getByRole('button', { name: `Delete ${project.name}` }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove from list' }).click();
  await expect(card).toHaveCount(0);
});

test('keyboard focus moves to the next project after a delete', async ({ page, project, request }) => {
  const copy = (await (await request.post('/api/projects/' + project.id + '/duplicate')).json()).project;
  try {
    await page.goto('/');
    const card = page.locator(`#project-card-${project.id}`);
    await card.hover();
    await card.getByRole('button', { name: `Delete ${project.name}`, exact: true }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Remove from list' }).click();
    await expect(card).toHaveCount(0);
    await expect(page.locator('[data-project-id] button:focus')).toHaveCount(1);
  } finally {
    await request.post('/api/projects/' + copy.id + '/remove', { data: { moveToTrash: false } });
  }
});
