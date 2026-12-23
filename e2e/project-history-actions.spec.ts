import type { APIRequestContext } from '@playwright/test';
import { test, expect } from './fixtures';

// Opening a project creates its film Timeline. Create it up front so save points include it and
// restoring one does not make the next open write a new revision.
async function openedProject(request: APIRequestContext, id: string) {
  return (await (await request.post('/api/projects/' + id + '/film-timeline')).json()).project as { revision: number };
}

test('selecting history moves backward and forward, persists the current marker, and hides revision labels', async ({ page, project, request }, info) => {
  const base = '/api/projects/' + project.id;
  const opened = await openedProject(request, project.id);
  const first = await (await request.post(base + '/save', { data: { revision: opened.revision } })).json();
  const updated = await (await request.patch(base, { data: { name: 'A later direction', revision: opened.revision } })).json();
  const saved = await (await request.get(base + '/history')).json();
  const later = saved.entries.find((entry: { revision: number }) => entry.revision === updated.project.revision);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?projectId=' + project.id + '&workspace=nodes');
  const footer = page.getByRole('contentinfo', { name: 'Project status' });
  await page.locator('header').getByRole('button', { name: 'History', exact: true }).click();
  const history = page.getByRole('dialog', { name: 'Project history' });
  await expect(history.getByText(/Revision \d/i)).toHaveCount(0);
  const listed = saved.entries.length;
  await expect(history.getByRole('listitem')).toHaveCount(listed);
  await expect(history.locator('time').first()).toHaveText('Just now');
  const older = history.locator(`[data-history-id="${first.savePoint.id}"]`);
  await older.focus(); await older.press('Enter');
  await expect(page.locator('header').getByRole('button', { name: project.name, exact: true })).toBeVisible();
  await expect(history).toBeVisible();
  await expect(older).toHaveAttribute('aria-current', 'step');
  await expect(history.getByRole('listitem')).toHaveCount(listed);
  await page.screenshot({ path: info.outputPath('history-position.png') });
  await page.reload();
  await page.locator('header').getByRole('button', { name: 'History', exact: true }).click();
  await expect(older).toHaveAttribute('aria-current', 'step');
  const newer = history.locator(`[data-history-id="${later.id}"]`);
  await newer.click();
  await expect(page.locator('header').getByRole('button', { name: 'A later direction', exact: true })).toBeVisible();
  await expect(newer).toHaveAttribute('aria-current', 'step');
  const latest = await (await request.get(base)).json();
  expect(latest.revision).toBeGreaterThan(updated.project.revision);
  await expect(history.getByRole('listitem')).toHaveCount(listed);
});

test('a historical version opens as a separate project from its secondary action', async ({ page, project, request }) => {
  const base = '/api/projects/' + project.id;
  const opened = await openedProject(request, project.id);
  const first = await (await request.post(base + '/save', { data: { revision: opened.revision } })).json();
  await request.patch(base, { data: { name: 'Keep current direction', revision: opened.revision } });
  let copy: { id: string; projectRoot: string } | undefined;
  try {
    await page.goto('/?projectId=' + project.id + '&workspace=nodes');
    await page.locator('header').getByRole('button', { name: 'History', exact: true }).click();
    const history = page.getByRole('dialog', { name: 'Project history' });
    const row = history.locator('li').filter({ has: page.locator(`[data-history-id="${first.savePoint.id}"]`) });
    await row.getByRole('button', { name: /^More actions for / }).click();
    const response = page.waitForResponse(response => response.url().includes('/history/') && response.url().endsWith('/copy'));
    await page.getByRole('menuitem', { name: 'Open as new project', exact: true }).click();
    const result = await response;
    expect(result.ok()).toBeTruthy();
    copy = (await result.json()).project;
    expect(copy!.id).not.toBe(project.id);
    await expect(page).toHaveURL(url => url.searchParams.get('projectId') === copy!.id);
    await expect(page.locator('header').getByRole('button', { name: project.name + ' copy', exact: true })).toBeVisible();
    expect((await (await request.get(base)).json()).name).toBe('Keep current direction');
  } finally {
    if (copy) {
      await request.post('/api/projects/' + copy.id + '/remove', { data: { moveToTrash: false } });
      const fs = await import('node:fs/promises');
      await fs.rm(copy.projectRoot, { recursive: true, force: true });
    }
  }
});

test('a failed move leaves the current item selected and allows retry', async ({ page, project, request }) => {
  const base = '/api/projects/' + project.id;
  const opened = await openedProject(request, project.id);
  const first = await (await request.post(base + '/save', { data: { revision: opened.revision } })).json();
  await request.patch(base, { data: { name: 'Retain this project', revision: opened.revision } });
  await page.goto('/?projectId=' + project.id + '&workspace=nodes');
  await page.locator('header').getByRole('button', { name: 'History', exact: true }).click();
  const history = page.getByRole('dialog', { name: 'Project history' });
  const { currentEntryId } = await (await request.get(base + '/history')).json();
  const current = { id: currentEntryId as string };
  await expect(history.locator(`[data-history-id="${current.id}"]`)).toHaveAttribute('aria-current', 'step');
  await page.route('**/history/*/restore', route => route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'Project changed. Review the latest version.' }) }));
  const target = history.locator(`[data-history-id="${first.savePoint.id}"]`);
  await target.click();
  await expect(history.getByRole('alert')).toContainText('Project changed');
  expect((await (await request.get(base)).json()).name).toBe('Retain this project');
  await expect(history.locator(`[data-history-id="${current.id}"]`)).toHaveAttribute('aria-current', 'step');
  await expect(target).toBeEnabled();
});

test('moving back preserves the latest open editor draft before applying the selected item', async ({ page, project, request, scratch }) => {
  const base = '/api/projects/' + project.id;
  const opened = await openedProject(request, project.id);
  const first = await (await request.post(base + '/save', { data: { revision: opened.revision } })).json();
  await request.patch(base, { data: { name: 'A later direction', revision: opened.revision } });
  const idea = Object.values(project.nodes as Record<string, { id: string; title: string; stage: string; artifacts: { pitch?: string } }>).find(node => node.stage === 'ideation')!;
  await page.goto('/?projectId=' + project.id + '&workspace=nodes');
  await page.getByRole('button', { name: 'Find node', exact: true }).click();
  const find = page.getByRole('textbox', { name: 'Find node' });
  await find.fill(idea.title); await find.press('Enter');
  const card = page.locator('.react-flow__node[data-id="' + idea.id + '"]');
  await card.hover(); await card.getByRole('button', { name: 'Open in panel', exact: true }).click();
  // An unapplied draft: the history move must flush it into the safety snapshot before restoring.
  await page.getByRole('region', { name: 'Selected node inspector' }).getByRole('textbox', { name: 'Pitch', exact: true }).fill('Preserve this draft before restoring.');
  expect((await (await request.get(base)).json()).nodes[idea.id].artifacts.pitch).toBe(idea.artifacts.pitch);
  await page.locator('header').getByRole('button', { name: 'History', exact: true }).click();
  const history = page.getByRole('dialog', { name: 'Project history' });
  const original = history.locator(`[data-history-id="${first.savePoint.id}"]`);
  await original.click();
  await expect(original).toHaveAttribute('aria-current', 'step');
  const restored = await (await request.get(base)).json();
  expect(restored.nodes[idea.id].artifacts.pitch).toBe(idea.artifacts.pitch);
  const { entries } = await (await request.get(base + '/history')).json();
  // The flushed draft is the revision just before the restore; the safety save marks it manual.
  const safety = entries.find((entry: { revision: number; kind: string }) => entry.revision === restored.revision - 1 && entry.kind === 'manual');
  expect(safety).toBeTruthy();
  const fs = await import('node:fs/promises');
  const path = await import('node:path');
  const snapshot = JSON.parse(await fs.readFile(path.join(scratch, '.studio/history', safety.id + '.json'), 'utf8'));
  expect(snapshot.nodes[idea.id].artifacts.pitch).toBe('Preserve this draft before restoring.');
});
