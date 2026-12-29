import { test, expect } from './fixtures';
import fs from 'node:fs/promises';
import path from 'node:path';

test('DaVinci export without a timeline names the problem; the Export popover then exports stand-ins for review and blocks a master', async ({ page, request, scratch }) => {
  const response = await request.post('/api/projects/create', { data: { basePresetId: 'naturalist_doc', name: 'Delivery recovery', path: path.join(scratch, 'delivery'), emptyDAG: false } });
  const { project } = await response.json();
  try {
    const result = await request.post('/api/export/davinci', { data: { projectId: project.id } });
    expect(result.status()).toBe(422); expect(await result.json()).toMatchObject({ code: 'NO_VIDEO' });
    // Opening the project creates its single film Timeline, so export now has content to work with.
    await page.goto('/?projectId=' + project.id + '&workspace=nodes');
    await expect.poll(async () => Object.keys((await (await request.get(`/api/projects/${project.id}`)).json()).timelines).length).toBe(1);
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    const popover = page.getByRole('dialog', { name: 'Export' });
    await popover.getByRole('button', { name: 'Change', exact: true }).click();
    await popover.getByRole('radio', { name: 'DaVinci Resolve' }).click();
    await expect(popover.getByRole('list', { name: 'Export readiness' })).toContainText('stand-in pictures');
    await popover.getByRole('button', { name: 'Export for DaVinci' }).click();
    await expect(popover.getByRole('list', { name: 'Export history' })).toContainText('FCPXML · offline edit', { timeout: 60_000 });
    await popover.getByRole('switch', { name: 'Allow stand-in pictures' }).click();
    await expect(popover.getByRole('list', { name: 'Export readiness' })).toContainText('Master export requires a real video Take');
    await expect(popover.getByRole('button', { name: 'Export for DaVinci' })).toBeDisabled();
    const current = await (await request.get(`/api/projects/${project.id}`)).json();
    expect(current.scenes).toHaveLength(project.scenes.length);
    expect(current.exportHistory).toHaveLength(1);
    await fs.access(path.join(current.projectRoot ?? path.join(scratch, 'delivery'), current.exportHistory[0].path));
  } finally { await request.post(`/api/projects/${project.id}/remove`, { data: { moveToTrash: false } }); }
});
