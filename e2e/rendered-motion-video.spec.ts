import { test, expect } from './fixtures';
import fs from 'node:fs/promises';
import path from 'node:path';

async function waitJob(request: any, url: string) {
  await expect.poll(async () => (await (await request.get(url)).json()).job?.status, { timeout: 90000 }).not.toBe('running');
  const result = await (await request.get(url)).json();
  expect(result.job?.status, JSON.stringify(result.job)).toBe('complete');
  return result;
}

test('a code take plays natively in the timeline without a render, reloads, previews and exports', async ({ page, request, project, scratch }) => {
  test.setTimeout(180000);
  const base = `/api/projects/${project.id}`, state = async () => (await (await request.get(base)).json());
  const created = await request.post(base + '/nodes', { data: { stage: 'footage', source: 'code', parentId: 'node_shot_01', title: 'Birthday code take' } });
  const { node } = await created.json();
  const videoId = project.activeWorkingCutId;
  // Without a composition source there is nothing to play.
  expect((await request.post(`${base}/nodes/${node.id}/use-in-video`, { data: { revision: (await state()).revision, videoId } })).status()).toBe(422);
  const source = path.join(scratch, 'birthday-source'); await fs.mkdir(source);
  await fs.writeFile(path.join(source, 'index.html'), '<html><body style="margin:0;background:red"><script>window.render=t=>document.body.dataset.time=String(t)</script></body></html>');
  const imported = await request.post(`${base}/nodes/${node.id}/motion/import`, { data: { revision: (await state()).revision, sourcePath: source, composition: { runtime: 'web', entry: 'index.html', durationSec: .5, fps: 4, width: 160, height: 90, parameters: {} } } });
  expect(imported.ok(), await imported.text()).toBeTruthy();
  let current = await state();
  expect(current.nodes[node.id].artifacts.mediaUrl).toBeUndefined();
  await request.patch(`${base}/timelines/${videoId}`, { data: { revision: current.revision, document: { ...current.timelines[videoId], sequence: [], layers: [] } } });
  await page.goto('/?projectId=' + project.id + '&workspace=nodes');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: 'Add Take: Birthday code take', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  const connected = await request.post(`${base}/nodes/${node.id}/use-in-video`, { data: { revision: (await state()).revision, videoId } });
  expect(connected.ok(), await connected.text()).toBeTruthy();
  current = await state();
  expect(current.timelines[videoId].sequence.filter((clip: any) => clip.sourceId === node.id)).toHaveLength(1);
  expect(Object.keys(current.edges ?? {}).filter((id) => id.includes('usage:'))).toEqual([]);
  await page.reload();
  for (const action of ['prepare', 'export']) {
    const response = await request.post(`${base}/timelines/${videoId}/${action}`, { data: { revision: (await state()).revision } }); expect(response.ok(), await response.text()).toBeTruthy();
    await waitJob(request, `${base}/timelines/${videoId}/status`);
  }
  current = await state();
  expect((await fs.stat(path.join(scratch, current.nodes[videoId].artifacts.mediaUrl))).size).toBeGreaterThan(500);
  // The code take itself was never rendered: the timeline rendered its composition.
  expect(current.nodes[node.id].artifacts.mediaUrl).toBeUndefined();
});
