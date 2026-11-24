import { test, expect } from './fixtures';
import fs from 'node:fs/promises';
import path from 'node:path';

test('source loading protects drafts, ignores superseded reads and recovers missing files', async ({ page, request, project, scratch }) => {
  test.setTimeout(90000);
  const base = `/api/projects/${project.id}`;
  const created = await request.post(base + '/nodes', { data: { stage: 'motion_take', parentId: 'node_shot_01', title: 'Slow source editor' } });
  const { node, project: initial } = await created.json();
  const input = path.join(scratch, 'source-input'); await fs.mkdir(input);
  await fs.writeFile(path.join(input, 'index.html'), '<html><body>Original scene</body></html>');
  await fs.writeFile(path.join(input, 'styles.css'), 'body { background: red; }');
  const imported = await request.post(`${base}/nodes/${node.id}/motion/import`, { data: {
    revision: initial.revision, sourcePath: input,
    composition: { runtime: 'web', entry: 'index.html', durationSec: 1, fps: 10, width: 160, height: 90, parameters: {} },
  } });
  expect(imported.ok(), await imported.text()).toBeTruthy();
  const { project: saved } = await imported.json();
  let sourceRoot = path.join(scratch, saved.nodes[node.id].artifacts.metadata.motionSourceRoot);
  await page.goto('/?projectId=' + project.id);
  await page.getByRole('button', { name: 'Find node', exact: true }).click();
  const find = page.getByRole('textbox', { name: 'Find node' }); await find.fill(node.title); await find.press('Enter'); await find.press('Escape');
  await page.locator(`.react-flow__node[data-id="${node.id}"]`).click();
  await page.getByText('Source project', { exact: true }).click();
  const connection = await page.context().newCDPSession(page);
  await connection.send('Network.enable');
  await connection.send('Network.emulateNetworkConditions', { offline: false, latency: 1000, downloadThroughput: 1000000, uploadThroughput: 1000000 });
  const choose = async (name: string) => { await page.getByRole('combobox', { name: 'Source file', exact: true }).click(); await page.getByRole('option', { name, exact: true }).click(); };
  const code = page.getByRole('textbox', { name: 'Source code', exact: true });
  await choose('index.html');
  await expect(code).toBeDisabled(); await expect(page.getByRole('status').filter({ hasText: 'Loading source file' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save source', exact: true })).toBeDisabled();
  await choose('styles.css');
  await expect(code).toHaveValue('body { background: red; }'); await expect(code).toBeEnabled();
  const edited = 'body { background: green; }'; await code.fill(edited);
  await page.getByRole('button', { name: 'Save source', exact: true }).click();
  await expect.poll(async () => (await (await request.get(`${base}/nodes/${node.id}/motion/file?file=styles.css`)).json()).content).toBe(edited);
  await expect(page.getByRole('button', { name: 'Save source', exact: true })).toBeDisabled();
  await choose('index.html'); await expect(code).toHaveValue('<html><body>Original scene</body></html>');
  const latest = await (await request.get(base)).json();
  sourceRoot = path.join(scratch, latest.nodes[node.id].artifacts.metadata.motionSourceRoot);
  await fs.rm(path.join(sourceRoot, 'styles.css'));
  await choose('styles.css'); await expect(page.getByRole('button', { name: 'Retry loading source', exact: true })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('source file is unavailable');
  await expect(code).toBeDisabled(); await expect(page.getByRole('button', { name: 'Save source', exact: true })).toBeDisabled();
  await fs.writeFile(path.join(sourceRoot, 'styles.css'), edited);
  await page.getByRole('button', { name: 'Retry loading source', exact: true }).click();
  await expect(code).toHaveValue(edited); await expect(code).toBeEnabled();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await connection.detach();
});

test('cold reload waits for the real timeline preview before enabling playback', async ({ page, request, project, scratch }) => {
  test.setTimeout(90000);
  const { execFileSync } = await import('node:child_process');
  const file = path.join(scratch, 'ready-preview.mp4');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=blue:s=160x90:r=10:d=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', file]);
  const base = `/api/projects/${project.id}`, videoId = project.activeWorkingCutId;
  const cleared = await request.patch(`${base}/timelines/${videoId}`, { data: { revision: project.revision, document: { ...project.timelines[videoId], sequence: [], layers: [] } } });
  expect(cleared.ok(), await cleared.text()).toBeTruthy();
  const imported = await request.post(`${base}/timelines/${videoId}/import?filename=ready-preview.mp4&duration=2&as=clip`, { data: await fs.readFile(file), headers: { 'Content-Type': 'application/octet-stream' } });
  expect(imported.ok(), await imported.text()).toBeTruthy();
  const connection = await page.context().newCDPSession(page);
  await connection.send('Network.enable');
  await connection.send('Network.emulateNetworkConditions', { offline: false, latency: 700, downloadThroughput: 1000000, uploadThroughput: 1000000 });
  await page.goto('/?projectId=' + project.id);
  const play = page.getByRole('button', { name: 'Play', exact: true });
  await expect(play).toBeDisabled();
  await expect(play).toBeEnabled({ timeout: 30000 });
  await play.click();
  const media = page.frameLocator('iframe[title="Timeline composition preview"]').locator('video');
  await expect.poll(async () => media.evaluate((video: HTMLVideoElement) => video.currentTime)).toBeGreaterThan(0.05);
  await expect(media).toHaveJSProperty('videoWidth', 160);
  await expect(page.locator('[data-sonner-toast][data-type=error]')).toHaveCount(0);
  await connection.detach();
});
