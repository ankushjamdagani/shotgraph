import { test, expect } from './fixtures';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

test('Take labels show the processed video format and keep plan changes separate', async ({ page, request, project, scratch }) => {
  const take = project.nodes.node_footage_01;
  const base = `/api/projects/${project.id}`;
  const card = page.locator(`.react-flow__node[data-id="${take.id}"]`);
  async function open() {
    await page.getByRole('button', { name: 'Find node', exact: true }).click();
    const find = page.getByRole('textbox', { name: 'Find node' });
    await find.fill(take.title); await find.press('Enter'); await find.press('Escape');
    const button = card.getByRole('button', { name: 'Open HUD', exact: true });
    await button.focus(); await button.press('Enter');
  }
  await page.goto('/?projectId=' + project.id); await open();
  const hud = page.getByRole('region', { name: 'Selected node inspector' });
  await expect(card).toContainText('No source');
  await expect(card).not.toContainText('4K PRORES');
  await expect(card).not.toContainText('24 FPS');
  await expect(hud).toContainText('No source');
  await expect(hud).toContainText(`Planned: 120 frames @ ${project.fps} FPS`);
  const source = path.join(scratch, 'prores.mov');
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=320x240:r=25:d=2', '-c:v', 'prores_ks', '-profile:v', '2', '-pix_fmt', 'yuv422p10le', '-threads', '1', source]);
  const imported = await request.post(`${base}/nodes/${take.id}/media?filename=prores.mov&start=0&duration=1.2`, { headers: { 'Content-Type': 'application/octet-stream' }, data: await fs.readFile(source) });
  expect(imported.ok(), await imported.text()).toBeTruthy();
  const { node } = await imported.json();
  expect(node.artifacts.metadata.video).toMatchObject({ codec: 'h264', width: 320, height: 240, fps: 25 });
  await page.reload(); await open();
  await expect(card).toContainText('H.264 · 320 × 240');
  await expect(card).toContainText('25 FPS');
  await expect(card).toContainText('4:3');
  await expect(hud).toContainText('H.264 · 320 × 240');
  await expect(hud).toContainText('25 FPS');
  await expect(hud).not.toContainText('ProRes 4444');
  await hud.getByRole('spinbutton').fill('8');
  await expect.poll(async () => (await (await request.get(base)).json()).nodes[take.id].plannedDurationSec).toBe(8);
  const saved = (await (await request.get(base)).json()).nodes[take.id];
  expect(saved.artifacts.metadata.durationSec).toBeCloseTo(1.2, 1);
  expect(saved.artifacts.metadata.video.durationSec).toBeCloseTo(1.2, 1);
  await page.reload(); await open();
  await expect(card).toContainText('H.264 · 320 × 240');
  await expect(hud).toContainText(`Planned: ${8 * project.fps} frames @ ${project.fps} FPS`);
});
