import { test, expect, createBoundAsset, openCodeTake } from './fixtures';
import type { APIRequestContext, Page } from '@playwright/test';
import fs from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

async function add(request: APIRequestContext, projectId: string, stage: string, parentId: string, title: string, extra: Record<string, unknown> = {}) {
  const response = await request.post(`/api/projects/${projectId}/nodes`, { data: { stage, parentId, title, ...extra } });
  expect(response.ok(), await response.text()).toBeTruthy();
  return response.json();
}
async function inspect(page: Page, title: string, id: string) {
  await page.getByRole('button', { name: 'Find node', exact: true }).click();
  const find = page.getByRole('textbox', { name: 'Find node' });
  await find.fill(title); await find.press('Enter'); await find.press('Escape');
  const card = page.locator(`.react-flow__node[data-id="${id}"]`);
  await card.hover();
  await card.getByRole('button', { name: 'Open in panel', exact: true }).click();
  return page.getByRole('region', { name: 'Selected node inspector' });
}

test('asset library edits save consecutively and reach a bound Shot prompt', async ({ request, project }) => {
  const base = `/api/projects/${project.id}`;
  const { asset } = await createBoundAsset(request, base, 'node_shot_01', { name: 'Lead presenter', coreDescription: 'Lead presenter' });
  for (const coreDescription of ['Lead presenter in a blue jacket', 'Lead presenter in a green jacket']) {
    const current = await (await request.get(base)).json();
    const saved = await request.patch(`${base}/assets/${asset.id}`, { data: { revision: current.revision, coreDescription } });
    expect(saved.ok(), await saved.text()).toBeTruthy();
    const data = await saved.json();
    expect(data.project.revision).toBeGreaterThan(current.revision);
    expect(data.project.assets[asset.id].coreDescription).toBe(coreDescription);
  }
  const current = await (await request.get(base)).json();
  expect(current.assets[asset.id].coreDescription).toBe('Lead presenter in a green jacket');
  expect(current).not.toHaveProperty('subjectAnchors');
  const synthesis = await request.post(`${base}/nodes/node_shot_01/synthesize-prompt`, { data: { targetPlatform: 'runway' } });
  expect(synthesis.ok(), await synthesis.text()).toBeTruthy();
  expect(JSON.stringify(await synthesis.json())).toContain('Lead presenter in a green jacket');
});

test('Video and Motion exports survive saving and reloading with declared ports', async ({ request, project }) => {
  const motionTake = (await add(request, project.id, 'footage', 'node_shot_01', 'Code take', { source: 'code' })).node;
  const motion = (await add(request, project.id, 'motion', motionTake.id, 'Motion')).node;
  for (const parent of [motion, project.nodes[project.activeWorkingCutId]]) {
    const result = await add(request, project.id, 'export', parent.id, 'Delivery');
    const edge = Object.values(result.project.edges).find((e: any) => e.targetNodeId === result.node.id) as any;
    expect(result.node.inputPorts[edge.targetPortId].type).toBe(result.project.nodes[parent.id].outputPorts[edge.sourcePortId].type);
    const reloaded = await request.get(`/api/projects/${project.id}`);
    expect(reloaded.ok(), await reloaded.text()).toBeTruthy();
    expect((await reloaded.json()).nodes[result.node.id].stage).toBe('export');
  }
});

test('Shot HUD imports a Video Take owned by its Shot', async ({ page, project }) => {
  await page.goto('/?projectId=' + project.id);
  const hud = await inspect(page, project.nodes.node_shot_01.title, 'node_shot_01');
  await hud.getByRole('radiogroup', { name: 'Take source' }).getByRole('radio', { name: 'Import' }).click();
  const created = page.waitForResponse(r => r.url().endsWith(`/api/projects/${project.id}/nodes`) && r.request().method() === 'POST');
  await hud.getByRole('button', { name: 'Import take', exact: true }).click();
  const response = await created;
  expect(response.ok(), await response.text()).toBeTruthy();
  const { node } = await response.json();
  expect(node.stage).toBe('footage'); expect(node.parentId).toBe('node_shot_01'); expect(node.shotId).toBe('node_shot_01');
});

test('Motion source editor persists settings and source code', async ({ page, request, project, scratch }) => {
  const { node } = await add(request, project.id, 'footage', 'node_shot_01', 'Editable Motion', { source: 'code' });
  const source = path.join(scratch, 'input'); await fs.mkdir(source);
  await fs.writeFile(path.join(source, 'index.html'), '<html>Original motion</html>');
  const base = `/api/projects/${project.id}`;
  const current = await (await request.get(base)).json();
  const imported = await request.post(`${base}/nodes/${node.id}/motion/import`, { data: { revision: current.revision, sourcePath: source, composition: { runtime: 'web', entry: 'index.html', exportName: 'default', compositionId: 'Main', durationSec: 3, fps: 30, width: 160, height: 90, parameters: {} } } });
  expect(imported.ok(), await imported.text()).toBeTruthy();
  await page.goto('/?projectId=' + project.id);
  await openCodeTake(page, 'node_shot_01', node.title);
  const workspace = page.getByTestId('motion-workspace');
  await workspace.getByLabel('Duration (seconds)', { exact: true }).fill('4');
  await workspace.getByRole('textbox', { name: 'Composition parameters' }).fill('{"mass":0.8,"stiffness":240,"damping":20}');
  await workspace.getByRole('button', { name: 'Save settings', exact: true }).click();
  await expect.poll(async () => (await (await request.get(base)).json()).nodes[node.id].artifacts.metadata.motion.durationSec).toBe(4);
  await workspace.getByText('Source project', { exact: true }).click();
  await workspace.getByRole('combobox', { name: 'Source file' }).click();
  await page.getByRole('option', { name: 'index.html', exact: true }).click();
  await expect(workspace.getByRole('textbox', { name: 'Source code' })).toHaveValue('<html>Original motion</html>');
  await workspace.getByRole('textbox', { name: 'Source code' }).fill('<html>Saved motion</html>');
  await workspace.getByRole('button', { name: 'Save source', exact: true }).click();
  await expect.poll(async () => (await (await request.get(`${base}/nodes/${node.id}/motion/file?file=index.html`)).json()).content).toBe('<html>Saved motion</html>');
  const saved = await (await request.get(base)).json();
  expect(saved.nodes[node.id].artifacts.metadata.motion.parameters).toEqual({ mass: 0.8, stiffness: 240, damping: 20 });
  await page.reload();
  await openCodeTake(page, 'node_shot_01', node.title);
  await expect(page.getByTestId('motion-workspace').getByLabel('Duration (seconds)', { exact: true })).toHaveValue('4');
});

test('montage uses selected BPM and Export writes an actual source folder', async ({ page, request, project }) => {
  const video = project.nodes[project.activeWorkingCutId];
  const { node: delivery } = await add(request, project.id, 'export', video.id, 'Review Delivery');
  await page.goto('/?projectId=' + project.id);
  let hud = await inspect(page, video.title, video.id);
  await hud.getByRole('button', { name: 'Montage Rhythm' }).click();
  await hud.getByRole('slider').fill('90');
  const cooking = page.waitForResponse(r => r.url().endsWith('/api/skills/cook/montage-recipe'));
  await hud.getByRole('button', { name: 'Generate Rhythm Recipe' }).click();
  const response = await cooking;
  expect(response.request().postDataJSON()).toMatchObject({ bpm: 90, projectName: project.name });
  await expect(hud.getByRole('region', { name: 'Montage recipe' })).toContainText('90 BPM');
  await hud.getByRole('button', { name: 'Close panel', exact: true }).click();
  hud = await inspect(page, delivery.title, delivery.id);
  const exporting = page.waitForResponse(r => r.url().endsWith(`/timelines/${video.id}/source-export`));
  await hud.getByRole('button', { name: 'Export source folder' }).click();
  const exported = await exporting;
  expect(exported.ok(), await exported.text()).toBeTruthy();
  const { folder } = await exported.json();
  await expect(hud).toContainText(folder);
  expect((await fs.readdir(folder)).length).toBeGreaterThan(0);
  await expect(hud.getByRole('button', { name: 'Copy Cloud Review Link' })).toHaveCount(0);
});

test('a Take cannot silently replace the first of repeated Shot placements', async ({ page, request, project, scratch }) => {
  const { node: take } = await add(request, project.id, 'footage', 'node_shot_01', 'Repeated Shot Take');
  const base = `/api/projects/${project.id}`;
  const video = path.join(scratch, 'take.mp4');
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=320x240:r=30:d=2', '-pix_fmt', 'yuv420p', '-threads', '1', video]);
  const imported = await request.post(`${base}/nodes/${take.id}/media?filename=take.mp4&start=0&duration=2`, { headers: { 'Content-Type': 'application/octet-stream' }, data: await fs.readFile(video) });
  expect(imported.ok(), await imported.text()).toBeTruthy();
  const current = await (await request.get(base)).json();
  const cutId = current.activeWorkingCutId, doc = structuredClone(current.timelines[cutId]);
  doc.sequence = [
    { id: 'first', shotId: 'node_shot_01', sceneId: current.nodes.node_shot_01.sceneId, sourceStartSec: 0, frames: 30, volume: 1 },
    { id: 'second', shotId: 'node_shot_01', sceneId: current.nodes.node_shot_01.sceneId, sourceStartSec: 0, frames: 30, volume: 1 },
  ];
  const update = await request.patch(`${base}/timelines/${cutId}`, { data: { revision: current.revision, document: doc } });
  expect(update.ok(), await update.text()).toBeTruthy();
  await page.goto('/?projectId=' + project.id);
  const hud = await inspect(page, project.nodes.node_shot_01.title, 'node_shot_01');
  await hud.getByRole('button', { name: new RegExp(`^${take.title}`) }).click();
  const use = hud.getByRole('button', { name: 'Use in timeline', exact: true });
  await expect(use).toBeDisabled();
  await hud.getByRole('combobox', { name: 'Timeline placement' }).selectOption({ label: 'Clip 2' });
  await use.click();
  // Only this shot's two clips matter here; the film timeline may also hold placeholder clips for other scenes.
  await expect.poll(async () => (await (await request.get(base)).json()).timelines[cutId].sequence
    .filter((clip: { shotId?: string }) => clip.shotId === 'node_shot_01').map((clip: { sourceId?: string }) => clip.sourceId))
    .toEqual([undefined, take.id]);
});
