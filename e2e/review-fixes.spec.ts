import { test, expect } from './fixtures';
import type { APIRequestContext, Page } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';

async function add(request: APIRequestContext, projectId: string, stage: string, parentId: string, title: string) {
  const response = await request.post(`/api/projects/${projectId}/nodes`, { data: { stage, parentId, title } });
  expect(response.ok(), await response.text()).toBeTruthy();
  return response.json();
}
async function inspect(page: Page, title: string, id: string) {
  await page.getByRole('button', { name: 'Find node', exact: true }).click();
  const find = page.getByRole('textbox', { name: 'Find node' });
  await find.fill(title); await find.press('Enter'); await find.press('Escape');
  const card = page.locator(`.react-flow__node[data-id="${id}"]`);
  await card.hover();
  await card.getByRole('button', { name: 'Open HUD', exact: true }).click();
  return page.getByRole('region', { name: 'Selected node inspector' });
}

test('Asset Studio saves directly to asset nodes consecutively', async ({ page, request, project }) => {
  const asset = Object.values(project.nodes).find((node: any) => node.stage === 'assets') as any;
  await page.goto('/?projectId=' + project.id);
  await page.getByRole('button', { name: 'Find node', exact: true }).click();
  const search = page.getByRole('textbox', { name: 'Find node' });
  await search.fill(asset.title); await search.press('Enter'); await search.press('Escape');
  const openHud = page.locator(`.react-flow__node[data-id="${asset.id}"]`).getByRole('button', { name: 'Open HUD', exact: true });
  await openHud.focus();
  await openHud.press('Enter');
  const hud = page.getByRole('region', { name: 'Selected node inspector' });
  const description = hud.getByPlaceholder('e.g. Female tech founder, early 30s, sharp features, short dark hair, natural studio makeup, minimalist professional demeanor');
  for (const prompt of ['Lead presenter in a blue jacket', 'Lead presenter in a green jacket']) {
    await description.fill(prompt);
    const saved = page.waitForResponse(r => r.url().endsWith(`/api/projects/${project.id}/nodes/${asset.id}`) && r.request().method() === 'PATCH');
    await description.press('Tab');
    const response = await saved;
    expect(response.ok(), await response.text()).toBeTruthy();
    const data = await response.json();
    expect(data.project.revision).toBeGreaterThan(project.revision);
    expect(data.project.nodes[asset.id]).toMatchObject({ id: asset.id, prompt });
    expect(data.project).not.toHaveProperty('subjectAnchors');
  }
  const current = await (await request.get(`/api/projects/${project.id}`)).json();
  expect(current.nodes[asset.id].prompt).toBe('Lead presenter in a green jacket');
  expect(current).not.toHaveProperty('subjectAnchors');
  const binding = await request.patch(`/api/projects/${project.id}/nodes/node_shot_01`, {
    data: { boundAssetIds: [asset.id] },
  });
  expect(binding.ok(), await binding.text()).toBeTruthy();
  const synthesis = await request.post(`/api/projects/${project.id}/nodes/node_shot_01/synthesize-prompt`, {
    data: { targetPlatform: 'runway' },
  });
  expect(synthesis.ok(), await synthesis.text()).toBeTruthy();
  expect(JSON.stringify(await synthesis.json())).toContain('Lead presenter in a green jacket');
});

test('Video and Motion exports survive saving and reloading with declared ports', async ({ request, project }) => {
  const motionTake = (await add(request, project.id, 'motion_take', 'node_shot_01', 'Motion Take')).node;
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

test('Previs creates a Video Take owned by its Shot', async ({ page, request, project }) => {
  const previs = (await add(request, project.id, 'previs', 'node_shot_01', 'Review Previs')).node;
  await page.goto('/?projectId=' + project.id);
  const card = page.locator(`.react-flow__node[data-id="${previs.id}"]`);
  await expect(card).toBeVisible();
  await expect(page.getByText('Studio Exception Caught', { exact: true })).toHaveCount(0);
  await page.reload();
  await expect(card).toBeVisible();
  const hud = await inspect(page, previs.title, previs.id);
  const created = page.waitForResponse(r => r.url().endsWith(`/api/projects/${project.id}/nodes`) && r.request().method() === 'POST');
  await hud.getByRole('button', { name: '+ Video Take', exact: true }).click();
  const response = await created;
  expect(response.ok(), await response.text()).toBeTruthy();
  const { node } = await response.json();
  expect(node.parentId).toBe('node_shot_01'); expect(node.shotId).toBe('node_shot_01');
});

test('Motion source editor persists settings and source code', async ({ page, request, project, scratch }) => {
  const { node } = await add(request, project.id, 'motion_take', 'node_shot_01', 'Editable Motion');
  const source = path.join(scratch, 'input'); await fs.mkdir(source);
  await fs.writeFile(path.join(source, 'index.html'), '<html>Original motion</html>');
  const base = `/api/projects/${project.id}`;
  const current = await (await request.get(base)).json();
  const imported = await request.post(`${base}/nodes/${node.id}/motion/import`, { data: { revision: current.revision, sourcePath: source, composition: { runtime: 'web', entry: 'index.html', exportName: 'default', compositionId: 'Main', durationSec: 3, fps: 30, width: 160, height: 90, parameters: {} } } });
  expect(imported.ok(), await imported.text()).toBeTruthy();
  await page.goto('/?projectId=' + project.id);
  const hud = await inspect(page, node.title, node.id);
  await hud.getByRole('button', { name: 'Open Motion source editor' }).click();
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
  await inspect(page, node.title, node.id);
  await page.getByRole('button', { name: 'Open Motion source editor' }).click();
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
  await hud.getByRole('button', { name: 'Close inspector', exact: true }).click();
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

for (const stage of ['previs', 'shot'] as const) {
  test(`${stage} card adds a Take under the Shot`, async ({ page, request, project }) => {
    const source = stage === 'previs'
      ? (await add(request, project.id, 'previs', 'node_shot_01', 'Card Previs')).node
      : project.nodes.node_shot_01;
    await page.goto('/?projectId=' + project.id);
    await page.getByRole('button', { name: 'Find node', exact: true }).click();
    const search = page.getByRole('textbox', { name: 'Find node' });
    await search.fill(source.title); await search.press('Enter'); await search.press('Escape');
    const card = page.locator(`.react-flow__node[data-id="${source.id}"]`);
    const created = page.waitForResponse(r => r.url().endsWith(`/api/projects/${project.id}/nodes`) && r.request().method() === 'POST');
    const action = card.getByRole('button', { name: 'Add Take', exact: true });
    await action.focus();
    await action.press('Enter');
    const response = await created;
    expect(response.ok(), await response.text()).toBeTruthy();
    expect((await response.json()).node.parentId).toBe('node_shot_01');
  });
}

test('every Take engine option saves and persists', async ({ page, request, project }) => {
  const { node: take } = await add(request, project.id, 'footage', 'node_shot_01', 'Engine Take');
  await page.goto('/?projectId=' + project.id);
  const hud = await inspect(page, take.title, take.id);
  await hud.getByRole('button', { name: 'Prompt & AI', exact: true }).click();
  for (const [label, engine] of [
    ['Codex CLI', 'codex-cli'], ['Claude CLI', 'claude-cli'], ['Ollama', 'ollama'],
    ['HyperFrames', 'hyperframes'], ['External', 'external'], ['Antigravity CLI', 'antigravity-cli'],
  ]) {
    await hud.getByRole('button', { name: label, exact: true }).click();
    await expect.poll(async () => (await (await request.get(`/api/projects/${project.id}`)).json()).nodes[take.id].modelEngine).toBe(engine);
  }
  await page.reload();
  const savedHud = await inspect(page, take.title, take.id);
  await savedHud.getByRole('button', { name: 'Prompt & AI', exact: true }).click();
  await expect(savedHud.getByRole('button', { name: 'Antigravity CLI', exact: true })).toHaveClass(/bg-rose-500\/15/);
});

test('a Take cannot silently replace the first of repeated Shot placements', async ({ page, request, project }) => {
  const { node: take } = await add(request, project.id, 'footage', 'node_shot_01', 'Repeated Shot Take');
  const base = `/api/projects/${project.id}`;
  const current = await (await request.get(base)).json();
  const cutId = current.activeWorkingCutId, doc = structuredClone(current.timelines[cutId]);
  doc.sequence = [
    { id: 'first', shotId: 'node_shot_01', sceneId: current.nodes.node_shot_01.sceneId, sourceStartSec: 0, frames: 30, volume: 1 },
    { id: 'second', shotId: 'node_shot_01', sceneId: current.nodes.node_shot_01.sceneId, sourceStartSec: 0, frames: 30, volume: 1 },
  ];
  const update = await request.patch(`${base}/timelines/${cutId}`, { data: { revision: current.revision, document: doc } });
  expect(update.ok(), await update.text()).toBeTruthy();
  await page.goto('/?projectId=' + project.id);
  const hud = await inspect(page, take.title, take.id);
  await hud.getByRole('button', { name: 'Make Timeline Hero Cut', exact: true }).click();
  await expect(page.getByText('Choose the target shot placement in the timeline.', { exact: true })).toBeVisible();
  const saved = await (await request.get(base)).json();
  expect(saved.timelines[cutId].sequence.map((clip: { sourceId?: string }) => clip.sourceId)).toEqual([undefined, undefined]);
  const single = { ...saved.timelines[cutId], sequence: [saved.timelines[cutId].sequence[0]] };
  const changed = await request.patch(`${base}/timelines/${cutId}`, { data: { revision: saved.revision, document: single } });
  expect(changed.ok(), await changed.text()).toBeTruthy();
  await page.reload();
  const singleHud = await inspect(page, take.title, take.id);
  await singleHud.getByRole('button', { name: 'Make Timeline Hero Cut', exact: true }).click();
  await expect.poll(async () => (await (await request.get(base)).json()).timelines[cutId].sequence[0].sourceId).toBe(take.id);
});
