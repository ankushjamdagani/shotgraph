import { test, expect } from './fixtures';
import fs from 'node:fs/promises';
import path from 'node:path';

async function waitJob(request: any, url: string) {
  await expect.poll(async () => (await (await request.get(url)).json()).job?.status, { timeout: 90000 }).not.toBe('running');
  const result = await (await request.get(url)).json();
  expect(result.job?.status, JSON.stringify(result.job)).toBe('complete');
  return result;
}

test('rendered Motion Takes and masters place into Video, reload, preview and export', async ({ page, request, project, scratch }) => {
  test.setTimeout(180000);
  const base = `/api/projects/${project.id}`, state = async () => (await (await request.get(base)).json());
  const created = await request.post(base + '/nodes', { data: { stage: 'footage', source: 'code', parentId: 'node_shot_01', title: 'Birthday rendered source' } });
  const { node } = await created.json();
  const source = path.join(scratch, 'birthday-source'); await fs.mkdir(source);
  await fs.writeFile(path.join(source, 'index.html'), '<html><body style="margin:0;background:red"><script>window.render=t=>document.body.dataset.time=String(t)</script></body></html>');
  await request.post(`${base}/nodes/${node.id}/motion/import`, { data: { revision: (await state()).revision, sourcePath: source, composition: { runtime: 'web', entry: 'index.html', durationSec: .5, fps: 4, width: 160, height: 90, parameters: {} } } });
  await request.post(`${base}/nodes/${node.id}/motion/render`, { data: { revision: (await state()).revision } }); await waitJob(request, `${base}/nodes/${node.id}/motion`);
  let current = await state();
  const videoId = project.activeWorkingCutId;
  await request.patch(`${base}/timelines/${videoId}`, { data: { revision: current.revision, document: { ...current.timelines[videoId], sequence: [], layers: [] } } });
  await page.goto('/?projectId=' + project.id);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: 'Add Video Take: Birthday rendered source', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  const connected = await request.post(`${base}/nodes/${node.id}/use-in-video`, { data: { revision: (await state()).revision, videoId } });
  expect(connected.ok(), await connected.text()).toBeTruthy();
  current = await state();
  expect(current.timelines[videoId].sequence[0].sourceId).toBe(node.id);
  expect(current.edges[`assembly_usage:${node.id}:${videoId}`]).toMatchObject({ sourcePortId: 'out_media', targetPortId: 'in_media' });
  // A rendered Motion master is also reusable as Video media.
  const masterResponse = await request.post(base + '/nodes', { data: { stage: 'motion', parentId: node.id, title: 'Birthday Motion master' } });
  expect(masterResponse.ok(), await masterResponse.text()).toBeTruthy();
  const master = (await masterResponse.json()).node;
  await request.post(`${base}/timelines/${master.id}/export`, { data: { revision: (await state()).revision } }); await waitJob(request, `${base}/timelines/${master.id}/status`);
  const placedMaster = await request.post(`${base}/timelines/${videoId}/place-source`, { data: { revision: (await state()).revision, sourceId: master.id, kind: 'main' } });
  expect(placedMaster.ok(), await placedMaster.text()).toBeTruthy();
  await page.reload();
  expect((await state()).timelines[videoId].sequence.map((clip: any) => clip.sourceId)).toEqual([node.id, master.id]);
  for (const action of ['prepare', 'export']) {
    const response = await request.post(`${base}/timelines/${videoId}/${action}`, { data: { revision: (await state()).revision } }); expect(response.ok(), await response.text()).toBeTruthy();
    await waitJob(request, `${base}/timelines/${videoId}/status`);
  }
  current = await state();
  expect((await fs.stat(path.join(scratch, current.nodes[videoId].artifacts.mediaUrl))).size).toBeGreaterThan(500);
  const output = path.join(scratch, current.nodes[node.id].artifacts.mediaUrl), bytes = await fs.readFile(output);
  await fs.rm(output);
  expect((await request.post(`${base}/nodes/${node.id}/use-in-video`, { data: { revision: current.revision, videoId } })).status()).toBe(422);
  await fs.writeFile(output, bytes);
  const description = await (await request.get(`${base}/nodes/${node.id}/motion`)).json();
  const edited = await request.put(`${base}/nodes/${node.id}/motion/file`, { data: { revision: current.revision, file: description.files.find((file: any) => file.path === 'index.html').path, content: '<html>Changed source</html>' } }); expect(edited.ok()).toBeTruthy();
  expect((await request.post(`${base}/nodes/${node.id}/use-in-video`, { data: { revision: (await state()).revision, videoId } })).status()).toBe(422);
});
