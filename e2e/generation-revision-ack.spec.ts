import { test, expect } from './fixtures';
import fs from 'node:fs/promises';
import path from 'node:path';

async function hud(page: any, id: string, title: string) {
  await page.getByRole('button', { name: 'Find node', exact: true }).click();
  const find = page.getByRole('textbox', { name: 'Find node' }); await find.fill(title); await find.press('Enter'); await find.press('Escape');
  const button = page.locator(`.react-flow__node[data-id="${id}"]`).getByRole('button', { name: 'Open HUD', exact: true }); await button.focus(); await button.press('Enter');
  return page.getByRole('region', { name: 'Selected node inspector' });
}

test('Idea generation acknowledges its saved revision before adding Story without reload', async ({ page, request, project }) => {
  const idea = project.nodes.node_idea_01, base = `/api/projects/${project.id}`;
  let committedRevision = 0;
  await page.route('**/api/skills/execute', async route => {
    const saved = await request.patch(`${base}/nodes/${idea.id}`, { data: { metadata: { ...idea.metadata, status: 'ready' } } });
    const { project: committed } = await saved.json(); committedRevision = committed.revision;
    await route.fulfill({ json: { success: true, project: committed, result: { candidates: [{ id: 'one', spokenWords: 'Happy birthday, my friend and wife.', visualAction: 'A candle.', onScreenText: 'Happy birthday', sfxCue: '', retentionAngle: 'Shared history' }] } } });
  });
  await page.goto('/?projectId=' + project.id);
  const inspector = await hud(page, idea.id, idea.title);
  await inspector.getByRole('button', { name: 'Generate Hooks', exact: true }).click();
  await expect(inspector.getByText('"Happy birthday, my friend and wife."', { exact: true })).toBeVisible();
  await inspector.getByRole('button', { name: '+ Story', exact: true }).click();
  const created = page.waitForResponse((response: any) => response.url().endsWith('/nodes') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Write story', exact: true }).click();
  const response = await created;
  expect(response.ok(), await response.text()).toBeTruthy();
  expect(Number(response.request().headers()['x-project-revision'])).toBe(committedRevision);
});
