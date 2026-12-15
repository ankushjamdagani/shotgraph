import { test, expect } from './fixtures';
import fs from 'node:fs/promises';
import path from 'node:path';

async function hud(page: any, id: string, title: string) {
  await page.getByRole('button', { name: 'Find node', exact: true }).click();
  const find = page.getByRole('textbox', { name: 'Find node' }); await find.fill(title); await find.press('Enter'); await find.press('Escape');
  const button = page.locator(`.react-flow__node[data-id="${id}"]`).getByRole('button', { name: 'Open in panel', exact: true }); await button.focus(); await button.press('Enter');
  return page.getByRole('region', { name: 'Selected node inspector' });
}

test('DaVinci export without a Video names the problem, and opening the project creates the Timeline without duplicating Scenes', async ({ page, request, scratch }) => {
  const response = await request.post('/api/projects/create', { data: { basePresetId: 'naturalist_doc', name: 'Delivery recovery', path: path.join(scratch, 'delivery'), emptyDAG: false } });
  const { project } = await response.json();
  try {
    const result = await request.post('/api/export/davinci', { data: { projectId: project.id } });
    expect(result.status()).toBe(422); expect(await result.json()).toMatchObject({ code: 'NO_VIDEO' });
    // Opening the project creates its single film Timeline, so export now asks for content instead.
    await page.goto('/?projectId=' + project.id);
    await expect.poll(async () => Object.keys((await (await request.get(`/api/projects/${project.id}`)).json()).timelines).length).toBe(1);
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    await page.getByRole('button', { name: 'Export DaVinci Bundle', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('Add Shots or rendered media to the Video timeline before exporting.');
    const current = await (await request.get(`/api/projects/${project.id}`)).json();
    expect(current.scenes).toHaveLength(project.scenes.length);
  } finally { await request.post(`/api/projects/${project.id}/remove`, { data: { moveToTrash: false } }); }
});
