import { test, expect } from './fixtures';
import fs from 'node:fs/promises';
import path from 'node:path';

async function hud(page: any, id: string, title: string) {
  await page.getByRole('button', { name: 'Find node', exact: true }).click();
  const find = page.getByRole('textbox', { name: 'Find node' }); await find.fill(title); await find.press('Enter'); await find.press('Escape');
  const button = page.locator(`.react-flow__node[data-id="${id}"]`).getByRole('button', { name: 'Open in panel', exact: true }); await button.focus(); await button.press('Enter');
  return page.getByRole('region', { name: 'Selected node inspector' });
}

test('Idea generation acknowledges its saved revision before adding Story without reload', async ({ page, request, project }) => {
  const idea = project.nodes.node_idea_01, base = `/api/projects/${project.id}`;
  let committedRevision = 0;
  await page.route('**/api/skills/execute', async route => {
    const body = route.request().postDataJSON();
    if (body.input.mode === 'next_question') return route.fulfill({ json: { success: true, result: { done: true } } });
    // Another write lands while the engine runs; the response carries that committed project.
    const saved = await request.patch(`${base}/nodes/${idea.id}`, { data: { metadata: { ...idea.metadata, status: 'ready' } } });
    const { project: committed } = await saved.json(); committedRevision = committed.revision;
    await route.fulfill({ json: { success: true, project: committed, result: { idea: { logLine: 'Happy birthday, my friend and wife.', dramaticQuestion: 'Will it land?' } } } });
  });
  await page.goto('/?projectId=' + project.id + '&workspace=nodes');
  const inspector = await hud(page, idea.id, idea.title);
  await inspector.getByRole('button', { name: 'Sharpen Idea', exact: true }).click();
  await expect(inspector).toContainText('Happy birthday, my friend and wife.');
  await inspector.getByRole('button', { name: 'Close panel', exact: true }).click();
  await page.locator(`.react-flow__node[data-id="${idea.id}"]`).getByRole('button', { name: 'Develop story', exact: true }).click();
  const latest = (await (await request.get(base)).json()).revision;
  expect(latest).toBeGreaterThanOrEqual(committedRevision);
  const created = page.waitForResponse((response: any) => response.url().endsWith('/nodes') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Write story', exact: true }).click();
  const response = await created;
  expect(response.ok(), await response.text()).toBeTruthy();
  expect(Number(response.request().headers()['x-project-revision'])).toBe(latest);
});
