import { test, expect } from './fixtures';
import fs from 'node:fs/promises';
import path from 'node:path';

async function openHud(page: any, id: string, title: string) {
  await page.getByRole('button', { name: 'Find node', exact: true }).click();
  const find = page.getByRole('textbox', { name: 'Find node' });
  await find.fill(title); await find.press('Enter'); await find.press('Escape');
  const button = page.locator(`.react-flow__node[data-id="${id}"]`).getByRole('button', { name: 'Open HUD', exact: true });
  await button.focus(); await button.press('Enter');
}

test('Story failure preserves the selected draft and retry uses the dedicated arc contract', async ({ page, request, project }) => {
  const base = `/api/projects/${project.id}`, story = project.nodes.node_story_01;
  await request.patch(`${base}/nodes/${story.id}`, { data: { prompt: 'Selected red-hat kid and dog story.', artifacts: { ...story.artifacts, textContent: 'Preserve this authored synopsis.' } } });
  let retry = false, captured: any;
  await page.route('**/api/skills/execute', async route => {
    captured = route.request().postDataJSON();
    await route.fulfill(retry ? { json: { success: true, result: { synopsis: 'The kid and dog escape the curfew together.' } } } : { status: 504, json: { success: false, error: 'Story request exceeded its budget. Retry.', diagnostics: { requestId: 'story-failure', code: 'TIMEOUT' } } });
  });
  await page.goto('/?projectId=' + project.id); await openHud(page, story.id, story.title);
  const fields = page.getByRole('region', { name: 'Selected node inspector' }).locator('textarea');
  await fields.nth(0).fill('Keep the selected sci-fi red hat and dog premise.');
  await page.getByRole('button', { name: 'Generate Arc', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Story request exceeded' })).toBeVisible();
  await expect(fields.nth(1)).toHaveValue('Preserve this authored synopsis.');
  expect(captured).toMatchObject({ skillId: 'skill-story-arc', input: { premise: 'Keep the selected sci-fi red hat and dog premise.', synopsis: 'Preserve this authored synopsis.' } });
  expect((await (await request.get(base)).json()).nodes[story.id].artifacts.textContent).toBe('Preserve this authored synopsis.');
  retry = true; await page.getByRole('button', { name: 'Retry Arc', exact: true }).click();
  await expect(fields.nth(1)).toHaveValue('The kid and dog escape the curfew together.');
  await expect.poll(async () => (await (await request.get(base)).json()).nodes[story.id].artifacts.textContent).toBe('The kid and dog escape the curfew together.');
});

test('Script failure preserves text and displays configured budget diagnostics', async ({ page, request, project }) => {
  await request.patch(`/api/projects/${project.id}/nodes/node_story_01`, { data: { prompt: 'A kid and his dog run down a sci-fi street.' } });
  await request.patch(`/api/projects/${project.id}/nodes/node_scene_01_v1`, { data: { modelEngine: 'antigravity-cli' } });
  await page.route('**/api/skills/execute', route => route.fulfill({ status: 504, json: { success: false, error: 'Script exceeded its configured budget.', diagnostics: { code: 'TIMEOUT', requestId: 'script-timeout', timeoutMs: 300000 } } }));
  await page.goto('/?projectId=' + project.id);
  const script = project.nodes.node_scene_01_v1; await openHud(page, script.id, script.title);
  const hud = page.getByRole('region', { name: 'Selected node inspector' });
  const before = await hud.locator('textarea').evaluateAll(es => es.map(e => (e as HTMLTextAreaElement).value));
  await page.getByRole('button', { name: 'Draft with AI', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Script exceeded' })).toBeVisible();
  expect(await hud.locator('textarea').evaluateAll(es => es.map(e => (e as HTMLTextAreaElement).value))).toEqual(before);
  await hud.getByText('Failure details', { exact: true }).click();
  await expect(hud).toContainText('script-timeout'); await expect(hud).toContainText('300000');
  await expect(page.getByRole('button', { name: 'Retry script', exact: true })).toBeEnabled();
});

test('Scene creation saves the Script, dismisses its inspector and keeps canonical duration and assigned Shots', async ({ page, request, project }) => {
  const base = `/api/projects/${project.id}`, script = project.nodes.node_scene_01_v1;
  await request.patch(`${base}/nodes/${script.id}`, { data: { plannedDurationSec: 30, artifacts: { ...script.artifacts, textContent: 'A child in a red hat runs with his dog through a sci-fi street.' } } });
  await page.goto('/?projectId=' + project.id); await openHud(page, script.id, script.title);
  const visual = page.getByPlaceholder('e.g. Anya walks across concrete atrium in morning light...');
  await visual.fill('A small kid in a red hat and his dog run through a futuristic street.');
  const created = page.waitForResponse(r => r.url().endsWith('/nodes') && r.request().method() === 'POST');
  await page.getByRole('button', { name: '+ Scene', exact: true }).click();
  const data = await (await created).json(), scene = data.node;
  expect(scene.plannedDurationSec).toBe(30); expect(data.project.scenes.find((s: any) => s.id === scene.sceneId).targetDurationSec).toBe(30);
  await expect(page.getByRole('region', { name: 'Selected node inspector' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Find node', exact: true }).click(); const find = page.getByRole('textbox', { name: 'Find node' }); await find.fill(scene.title); await find.press('Enter'); await find.press('Escape');
  const createdShot = page.waitForResponse(r => r.url().endsWith('/nodes') && r.request().method() === 'POST');
  await page.locator(`.react-flow__node[data-id="${scene.id}"]`).getByRole('button', { name: 'Add Shot', exact: true }).click();
  const shot = (await (await createdShot).json()).node; expect(shot.plannedDurationSec).toBe(30);
  await expect(page.locator(`.react-flow__node[data-id="${scene.id}"]`)).toContainText('1 assigned');
  await expect(page.locator(`.react-flow__node[data-id="${scene.id}"]`)).toContainText('0 placed');
  await openHud(page, shot.id, shot.title); await page.getByRole('button', { name: 'Prompt & Skills', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Selected node inspector' })).toContainText('A small kid in a red hat and his dog');
  const changed = await request.patch(`${base}/nodes/${scene.id}`, { data: { plannedDurationSec: 12 } });
  const saved = (await changed.json()).project; expect(saved.scenes.find((s: any) => s.id === scene.sceneId).targetDurationSec).toBe(12);
  expect(saved.nodes[shot.id].plannedDurationSec).toBe(30); // explicit Shot plans are retained.
});

test('Add real rendered Motion updates Video immediately and retains undo without reload', async ({ page, request, project, scratch }, info) => {
  test.setTimeout(120000);
  const base = `/api/projects/${project.id}`, state = async () => (await (await request.get(base)).json());
  const created = await request.post(base + '/nodes', { data: { stage: 'motion_take', parentId: 'node_shot_01', title: 'Sci-fi rendered Motion' } });
  const node = (await created.json()).node, source = path.join(scratch, 'native-source'); await fs.mkdir(source);
  await fs.writeFile(path.join(source, 'index.html'), '<html><body style="margin:0;background:red"><script>window.render=t=>document.body.dataset.time=t</script></body></html>');
  await request.post(`${base}/nodes/${node.id}/motion/import`, { data: { revision: (await state()).revision, sourcePath: source, composition: { runtime: 'web', entry: 'index.html', durationSec: 1, fps: 10, width: 160, height: 90, parameters: {} } } });
  await request.post(`${base}/nodes/${node.id}/motion/render`, { data: { revision: (await state()).revision } });
  await expect.poll(async () => (await (await request.get(`${base}/nodes/${node.id}/motion`)).json()).job.status, { timeout: 60000 }).toBe('complete');
  const current = await state(), videoId = current.activeWorkingCutId;
  await request.patch(`${base}/timelines/${videoId}`, { data: { revision: current.revision, document: { ...current.timelines[videoId], sequence: [], layers: [] } } });
  await page.goto('/?projectId=' + project.id);
  await page.getByRole('button', { name: 'DaVinci handoff', exact: true }).click(); await expect(page.getByRole('dialog')).toContainText('0.0s');
  await page.getByRole('dialog').getByRole('button', { name: 'Close export', exact: true }).first().click();
  await page.getByRole('button', { name: 'Add', exact: true }).click(); await page.getByRole('menuitem', { name: 'Add Video Take: Sci-fi rendered Motion', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled();
  await expect(page.getByTestId('timeline-editor-workspace')).toContainText('1.00s · Sci-fi rendered Motion');
  const decoded = page.frameLocator('iframe[title="Timeline composition preview"]').locator('video');
  await expect.poll(async () => decoded.evaluate((video: HTMLVideoElement) => video.videoWidth)).toBe(160);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(async () => decoded.evaluate((video: HTMLVideoElement) => video.currentTime)).toBeGreaterThan(0.05);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect.poll(async () => (await state()).timelines[videoId].sequence.length).toBe(1);
  await page.getByRole('button', { name: 'Undo timeline edit', exact: true }).click(); await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Redo timeline edit', exact: true }).click(); await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled();
  await expect.poll(async () => (await state()).timelines[videoId].sequence.length).toBe(1);
  await expect(page.locator('[data-sonner-toast][data-type=error]')).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('scifi-fixed-dark.png') }); await page.getByTestId('theme-toggle').click(); await page.screenshot({ path: info.outputPath('scifi-fixed-light.png') });
});

test('Motion actions wait for the generation completion revision refresh', async ({ page, request, project }) => {
  const base = `/api/projects/${project.id}`;
  const created = await request.post(base + '/nodes', { data: { stage: 'motion_take', parentId: 'node_shot_01', title: 'Revision-gated Motion' } });
  const { node, project: saved } = await created.json();
  let generating = false, completed = false, release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route(`**${base}/nodes/${node.id}/motion`, route => route.fulfill({ json: {
    composition: saved.nodes[node.id].artifacts.metadata.motion, files: completed ? [{ path: 'index.html', size: 1 }] : [], beats: [],
    ...(generating ? { job: { id: 'generation-refresh', nodeId: node.id, action: 'generate', status: completed ? 'complete' : 'running', progress: completed ? 1 : 0, message: completed ? 'Generated' : 'Generating' } } : {}),
  } }));
  await page.route(`**${base}/nodes/${node.id}/motion/generate`, async route => {
    generating = true;
    await route.fulfill({ json: { job: { id: 'generation-refresh', nodeId: node.id, action: 'generate', status: 'running', progress: 0, message: 'Generating' } } }); completed = true;
  });
  await page.route(`**${base}`, async route => {
    if (route.request().method() === 'GET' && completed) { await gate; await route.fulfill({ json: saved }); }
    else await route.continue();
  });
  await page.goto('/?projectId=' + project.id);
  await page.getByRole('button', { name: 'Find node', exact: true }).click(); const find = page.getByRole('textbox', { name: 'Find node' }); await find.fill(node.title); await find.press('Enter'); await find.press('Escape');
  await page.locator(`.react-flow__node[data-id="${node.id}"]`).click();
  await page.getByRole('button', { name: 'Generate from Shot', exact: true }).click();
  await expect.poll(() => completed).toBe(true);
  await expect(page.getByRole('button', { name: 'Generate from Shot', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Prepare preview', exact: true })).toBeDisabled();
  release(); await expect(page.getByRole('button', { name: 'Generate from Shot', exact: true })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Prepare preview', exact: true })).toBeEnabled();
});
