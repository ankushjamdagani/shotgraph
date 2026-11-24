import { test, expect } from './fixtures';
import fs from 'node:fs/promises';
import path from 'node:path';

for (const runtime of ['web', 'remotion']) {
  test(`Motion Take reports ${runtime} settings and separates rendered output`, async ({ page, request, project, scratch }) => {
    test.setTimeout(120000);
    const base = `/api/projects/${project.id}`;
    const state = async () => (await (await request.get(base)).json());
    const created = await request.post(base + '/nodes', { data: { stage: 'motion_take', parentId: 'node_shot_01', title: `${runtime} format test` } });
    expect(created.ok(), await created.text()).toBeTruthy();
    const { node } = await created.json();
    const card = page.locator(`.react-flow__node[data-id="${node.id}"]`);
    const focus = async () => {
      await page.goto('/?projectId=' + project.id);
      await page.getByRole('button', { name: 'Find node', exact: true }).click();
      const find = page.getByRole('textbox', { name: 'Find node' });
      await find.fill(node.title); await find.press('Enter'); await find.press('Escape');
    };
    await focus();
    await expect(card).toContainText('Configured: Web');
    await expect(card).toContainText('No source imported');
    await expect(card).toContainText('Placeholder preview');
    await expect(card).toContainText('Not rendered');
    await expect(card).not.toContainText('60 FPS');
    const source = path.join(scratch, runtime); await fs.mkdir(source);
    await fs.writeFile(path.join(source, runtime === 'web' ? 'index.html' : 'Scene.tsx'), runtime === 'web'
      ? '<html><body style="margin:0;background:red"><script>window.render=t=>document.body.dataset.time=String(t)</script></body></html>'
      : 'import React from "react";export const Scene=()=> <div>Birthday</div>;');
    const composition = { runtime, entry: runtime === 'web' ? 'index.html' : 'Scene.tsx', exportName: runtime === 'web' ? 'default' : 'Scene', durationSec: 1, fps: 8, width: 160, height: 90, parameters: {} };
    const imported = await request.post(`${base}/nodes/${node.id}/motion/import`, { data: { revision: (await state()).revision, sourcePath: source, composition } });
    expect(imported.ok(), await imported.text()).toBeTruthy();
    await focus();
    await expect(card).toContainText(`Configured: ${runtime === 'web' ? 'Web' : 'Remotion'}`);
    await expect(card).toContainText('Configured: 1s · 8 FPS');
    await expect(card).toContainText('160 × 90');
    await expect(card).toContainText('Source linked');
    await expect(card).not.toContainText('PHYSICS: BOUNCY');
    if (runtime === 'web') {
      const render = await request.post(`${base}/nodes/${node.id}/motion/render`, { data: { revision: (await state()).revision } });
      expect(render.ok(), await render.text()).toBeTruthy();
      await expect.poll(async () => (await (await request.get(`${base}/nodes/${node.id}/motion`)).json()).job?.status, { timeout: 90000 }).toBe('complete');
      const rendered = (await state()).nodes[node.id];
      expect(rendered.artifacts.metadata.video).toMatchObject({ codec: 'h264', width: 160, height: 90, fps: 8, mediaUrl: rendered.artifacts.mediaUrl });
      const edited = await request.patch(`${base}/nodes/${node.id}/motion`, { data: { revision: (await state()).revision, composition: { ...composition, fps: 24, width: 320, height: 240 } } });
      expect(edited.ok(), await edited.text()).toBeTruthy();
      await focus();
      await expect(card).toContainText('Configured: 1s · 24 FPS');
      await expect(card).toContainText('320 × 240');
      await expect(card).toContainText('Previous render: H.264 · 160 × 90 · 8 FPS');
    }
  });
}
