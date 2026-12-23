import { test, expect, replaceScriptScenes } from './fixtures';

test('a drafted screenplay is reviewable, saves on Apply and survives reopening', async ({ page, request, project }) => {
  const script = project.nodes.node_scene_01_v1;
  const base = `/api/projects/${project.id}`;
  const charRes = await request.post(`${base}/assets`, { data: { name: 'ARJUN', category: 'character' } });
  const locRes = await request.post(`${base}/assets`, { data: { name: 'KITCHEN', category: 'environment' } });
  const speakerId = (await charRes.json()).asset.id;
  const locationId = (await locRes.json()).asset.id;
  const scenes = [{
    id: 'scene-birthday', setting: 'INT', locationId, timeOfDay: 'NIGHT', slugline: 'INT. KITCHEN - NIGHT', objective: 'Surprise her',
    elements: [
      { id: 'b1', kind: 'action', description: 'A candle glows beside a handwritten card.' },
      { id: 'b2', kind: 'dialogue', speakerId, speaker: 'ARJUN', line: 'Ten years as friends. Two years married. Happy birthday.', channel: 'on_screen' },
    ],
  }];
  // Start from an empty screenplay: the sample Script ships with placeholder scenes.
  expect((await replaceScriptScenes(request, project, script, [])).ok()).toBeTruthy();
  await request.patch(`${base}/nodes/node_story_01`, { data: { artifacts: { ...project.nodes.node_story_01.artifacts, synopsis: 'A husband prepares a surprise.' }, prompt: "Wife's birthday. Friends of ten years and wife of two years." } });
  let captured: any;
  // Model output is controlled; drafting, applying and reloading are real.
  await page.route('**/api/skills/execute', async route => {
    captured = route.request().postDataJSON();
    await route.fulfill({ json: { success: true, result: { scenes } } });
  });
  async function open() {
    await page.getByRole('button', { name: 'Find node', exact: true }).click();
    const find = page.getByRole('textbox', { name: 'Find node' });
    await find.fill(script.title); await find.press('Enter'); await find.press('Escape');
    const button = page.locator(`.react-flow__node[data-id="${script.id}"]`).getByRole('button', { name: 'Open in panel', exact: true });
    await button.focus(); await button.press('Enter');
    return page.getByRole('region', { name: 'Selected node inspector' });
  }
  await page.goto('/?projectId=' + project.id + '&workspace=nodes');
  let hud = await open();
  await hud.getByRole('button', { name: 'Draft from Story', exact: true }).click();
  await expect.poll(() => captured).toMatchObject({ skillId: 'skill-screenplay-writer', targetNodeId: script.id, autoAttach: false });
  expect(captured.input.premise).toContain("Wife's birthday");
  await expect(hud).toContainText('Ten years as friends. Two years married. Happy birthday.');
  const read = async () => (await (await request.get(base)).json()).nodes[script.id];
  expect((await read()).artifacts.scenes ?? []).toHaveLength(0);
  await hud.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect.poll(async () => (await read()).artifacts.scenes?.[0]?.slugline).toBe('INT. KITCHEN - NIGHT');
  expect((await read()).artifacts.scenes[0].elements[1].line).toBe('Ten years as friends. Two years married. Happy birthday.');
  await page.reload(); hud = await open();
  await expect(hud).toContainText('INT. KITCHEN - NIGHT');
  await expect(hud).toContainText('Ten years as friends. Two years married. Happy birthday.');
});
