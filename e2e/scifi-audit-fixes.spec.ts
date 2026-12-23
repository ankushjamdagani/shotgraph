import { expectProse } from './prose';
import { targetRuntimeSec } from '../server/src/domain/creativeBrief';
import { test, expect, replaceScriptScenes, openCodeTake } from './fixtures';
import fs from 'node:fs/promises';
import path from 'node:path';

async function openHud(page: any, id: string, title: string) {
  await page.getByRole('button', { name: 'Find node', exact: true }).click();
  const find = page.getByRole('textbox', { name: 'Find node' });
  await find.fill(title); await find.press('Enter'); await find.press('Escape');
  const button = page.locator(`.react-flow__node[data-id="${id}"]`).getByRole('button', { name: 'Open in panel', exact: true });
  await button.focus(); await button.press('Enter');
}

test('Story failure preserves the selected draft and retry uses the dedicated arc contract', async ({ page, request, project }) => {
  const base = `/api/projects/${project.id}`, story = project.nodes.node_story_01;
  await request.patch(`${base}/nodes/${story.id}`, { data: { artifacts: { ...story.artifacts, synopsis: 'Preserve this authored synopsis.' } } });
  let retry = false, captured: any;
  await page.route('**/api/skills/execute', async route => {
    captured = route.request().postDataJSON();
    await route.fulfill(retry ? { json: { success: true, result: { synopsis: 'The kid and dog escape the curfew together.' } } } : { status: 504, json: { success: false, error: 'Story request exceeded its budget. Retry.', diagnostics: { requestId: 'story-failure', code: 'TIMEOUT' } } });
  });
  await page.goto('/?projectId=' + project.id + '&workspace=nodes'); await openHud(page, story.id, story.title);
  const hud = page.getByRole('region', { name: 'Selected node inspector' });
  const angleField = hud.getByLabel('Angle');
  const synopsisField = hud.getByLabel('Synopsis');
  await angleField.fill('Sci-fi red hat and dog escape.');
  await hud.getByRole('button', { name: 'Refine', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Story request exceeded' })).toBeVisible();
  await expectProse(synopsisField, 'Preserve this authored synopsis.');
  expect(captured).toMatchObject({ skillId: 'skill-story-arc', input: { angle: 'Sci-fi red hat and dog escape.', synopsis: 'Preserve this authored synopsis.' } });
  expect((await (await request.get(base)).json()).nodes[story.id].artifacts.synopsis).toBe('Preserve this authored synopsis.');
  retry = true; await hud.getByRole('button', { name: 'Retry', exact: true }).click();
  await expectProse(synopsisField, 'The kid and dog escape the curfew together.');
  // Generated text is a draft until applied.
  expect((await (await request.get(base)).json()).nodes[story.id].artifacts.synopsis).toBe('Preserve this authored synopsis.');
  await hud.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect.poll(async () => (await (await request.get(base)).json()).nodes[story.id].artifacts.synopsis).toBe('The kid and dog escape the curfew together.');
});

test('Script failure preserves text and displays configured budget diagnostics', async ({ page, request, project }) => {
  await request.patch(`/api/projects/${project.id}/nodes/node_story_01`, { data: { prompt: 'A kid and his dog run down a sci-fi street.', artifacts: { synopsis: 'A kid and his dog run down a sci-fi street.' } } });
  await request.patch(`/api/projects/${project.id}/nodes/node_scene_01_v1`, { data: { modelEngine: 'antigravity-cli' } });
  expect((await replaceScriptScenes(request, project, project.nodes.node_scene_01_v1, [])).ok()).toBeTruthy();
  await page.route('**/api/skills/execute', route => route.fulfill({ status: 504, json: { success: false, error: 'Script exceeded its configured budget.', diagnostics: { code: 'TIMEOUT', requestId: 'script-timeout', timeoutMs: 300000 } } }));
  await page.goto('/?projectId=' + project.id + '&workspace=nodes');
  const script = project.nodes.node_scene_01_v1; await openHud(page, script.id, script.title);
  const hud = page.getByRole('region', { name: 'Selected node inspector' });
  const before = await hud.locator('textarea').evaluateAll(es => es.map(e => (e as HTMLTextAreaElement).value));
  await hud.getByRole('button', { name: 'Draft from Story', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Script exceeded' })).toBeVisible();
  expect(await hud.locator('textarea').evaluateAll(es => es.map(e => (e as HTMLTextAreaElement).value))).toEqual(before);
  await hud.getByText('Failure details', { exact: true }).click();
  await expect(hud).toContainText('script-timeout'); await expect(hud).toContainText('300000');
  await expect(hud.getByRole('button', { name: 'Retry Draft from Story', exact: true })).toBeEnabled();
});

test('A scene added in the Script creates its Scene node with canonical duration and keeps explicit Shot plans', async ({ page, request, project }) => {
  const base = `/api/projects/${project.id}`, script = project.nodes.node_scene_01_v1;
  const scenes = [...script.artifacts.scenes, {
    ...script.artifacts.scenes[0], id: 'sc_run', objective: 'Outrun the patrol drone.',
    elements: [{ id: 'act_run', kind: 'action', description: 'A kid and his dog run down a sci-fi street.' }],
  }];
  const added = await request.patch(`${base}/nodes/${script.id}`, { data: { artifacts: { ...script.artifacts, scenes } } });
  expect(added.ok(), await added.text()).toBeTruthy();
  const data = (await added.json()).project;
  const scene = Object.values(data.nodes).find((n: any) => n.stage === 'scene' && n.artifacts.scriptSceneId === 'sc_run') as any;
  expect(scene?.parentId).toBe(script.id);
  // The canonical estimate splits the film runtime across Script scenes; the scene record agrees with the node.
  expect(scene.plannedDurationSec).toBeCloseTo(targetRuntimeSec(data) / scenes.length);
  expect(scene.plannedDurationSec).toBe(data.scenes.find((s: any) => s.id === scene.sceneId).targetDurationSec);

  await page.goto('/?projectId=' + project.id + '&workspace=nodes');
  await expect(page.locator(`.react-flow__node[data-id="${scene.id}"]`)).toBeAttached();
  await expect(page.locator(`.react-flow__node[data-id="${script.id}"]`).getByRole('button', { name: 'Add scene', exact: true })).toHaveCount(0);

  const planned = await request.patch(`${base}/nodes/${scene.id}`, { data: { shotList: [{ id: 'plan_run', label: 'Kid and dog run', action: '', notes: '', duration: 4 }] } });
  expect(planned.ok(), await planned.text()).toBeTruthy();
  const shotResponse = await request.post(`${base}/nodes`, { data: { stage: 'shot', parentId: scene.id, planId: 'plan_run' } });
  expect(shotResponse.ok(), await shotResponse.text()).toBeTruthy();
  const shot = (await shotResponse.json()).node;
  expect(shot.sceneId).toBe(scene.sceneId); expect(shot.plannedDurationSec).toBe(4);
  const changed = await request.patch(`${base}/nodes/${scene.id}`, { data: { plannedDurationSec: 12 } });
  const saved = (await changed.json()).project; expect(saved.scenes.find((s: any) => s.id === scene.sceneId).targetDurationSec).toBe(12);
  expect(saved.nodes[scene.id].plannedDurationSec).toBe(12);
  expect(saved.nodes[shot.id].plannedDurationSec).toBe(4); // explicit Shot plans are retained.
});

test('Add real rendered Motion updates Video immediately and retains undo without reload', async ({ page, request, project, scratch }, info) => {
  test.setTimeout(120000);
  const base = `/api/projects/${project.id}`, state = async () => (await (await request.get(base)).json());
  const created = await request.post(base + '/nodes', { data: { stage: 'footage', source: 'code', parentId: 'node_shot_01', title: 'Sci-fi rendered Motion' } });
  const node = (await created.json()).node, source = path.join(scratch, 'native-source'); await fs.mkdir(source);
  await fs.writeFile(path.join(source, 'index.html'), '<html><body style="margin:0;background:red"><script>window.render=t=>document.body.dataset.time=t</script></body></html>');
  await request.post(`${base}/nodes/${node.id}/motion/import`, { data: { revision: (await state()).revision, sourcePath: source, composition: { runtime: 'web', entry: 'index.html', durationSec: 1, fps: 10, width: 160, height: 90, parameters: {} } } });
  await request.post(`${base}/nodes/${node.id}/motion/render`, { data: { revision: (await state()).revision } });
  await expect.poll(async () => (await (await request.get(`${base}/nodes/${node.id}/motion`)).json()).job.status, { timeout: 60000 }).toBe('complete');
  // Assemble the sample film first, so clearing the timeline leaves tombstones instead of an unassembled film.
  expect((await request.post(`${base}/film-timeline`)).ok()).toBeTruthy();
  const current = await state(), videoId = current.activeWorkingCutId;
  const cleared = await request.patch(`${base}/timelines/${videoId}`, { data: { revision: current.revision, document: { ...current.timelines[videoId], sequence: [], layers: [] } } });
  expect(cleared.ok(), await cleared.text()).toBeTruthy();
  await page.goto('/?projectId=' + project.id + '&workspace=nodes');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Export' }).getByRole('list', { name: 'Export readiness' })).toContainText('Add Shots or rendered media to the timeline before exporting.');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Add', exact: true }).click(); await page.getByRole('menuitem', { name: 'Add Take: Sci-fi rendered Motion', exact: true }).click();
  await expect.poll(async () => (await state()).timelines[videoId].sequence.length).toBe(1);
  await expect(page.getByTestId('timeline-editor-workspace')).toContainText('1.00s · Sci-fi rendered Motion');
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
  const created = await request.post(base + '/nodes', { data: { stage: 'footage', source: 'code', parentId: 'node_shot_01', title: 'Revision-gated Motion' } });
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
  await page.goto('/?projectId=' + project.id + '&workspace=nodes');
  await openCodeTake(page, 'node_shot_01', node.title);
  await page.getByRole('button', { name: 'Generate from Shot', exact: true }).click();
  await expect.poll(() => completed).toBe(true);
  await expect(page.getByRole('button', { name: 'Generate from Shot', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Prepare preview', exact: true })).toBeDisabled();
  release(); await expect(page.getByRole('button', { name: 'Generate from Shot', exact: true })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Prepare preview', exact: true })).toBeEnabled();
});
