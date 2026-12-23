import { expectProse } from './prose';
import { test, expect } from './fixtures';

const idea = {
  logLine: 'Two old friends turn a birthday into a promise.', protagonist: 'Meera', opposition: 'Time', stakes: 'Ten years of friendship',
  dramaticQuestion: 'Will the promise hold?', endingFeel: 'Warm', scale: 'intimate',
};

async function openIdea(page: any, project: any) {
  const node = Object.values(project.nodes).find((entry: any) => entry.stage === 'ideation') as any;
  await page.goto('/?projectId=' + project.id + '&workspace=nodes');
  await page.getByRole('button', { name: 'Find node', exact: true }).click();
  const find = page.getByRole('textbox', { name: 'Find node' });
  await find.fill(node.title); await find.press('Enter'); await find.press('Escape');
  const card = page.locator(`.react-flow__node[data-id="${node.id}"]`);
  await card.hover();
  await card.getByRole('button', { name: 'Open in panel', exact: true }).click();
  return { node, hud: page.getByRole('region', { name: 'Selected node inspector' }), pitch: page.getByRole('region', { name: 'Selected node inspector' }).getByRole('textbox', { name: 'Pitch', exact: true }) };
}

test('Sharpen Idea sends the current pitch, returns a reviewable draft and saves only on Apply', async ({ page, request, project }) => {
  const calls: any[] = [];
  await page.route('**/api/skills/execute', async route => {
    const body = route.request().postDataJSON(); calls.push(body);
    await route.fulfill({ json: body.input.mode === 'next_question' ? { success: true, result: { done: true } } : { success: true, result: { idea } } });
  });
  const { node, hud, pitch } = await openIdea(page, project);
  await pitch.fill("Wife's birthday. Friends of 10 years and wife of 2 years");
  await hud.getByRole('button', { name: 'Sharpen Idea', exact: true }).click();
  await expect(hud).toContainText(idea.logLine);
  const synthesis = calls.find(call => call.input.mode === 'synthesize');
  expect(synthesis).toMatchObject({ skillId: 'skill-idea-sharpen', targetNodeId: node.id, autoAttach: false, input: { rawIdea: "Wife's birthday. Friends of 10 years and wife of 2 years" } });
  const read = async () => (await (await request.get(`/api/projects/${project.id}`)).json()).nodes[node.id];
  expect((await read()).artifacts.logLine).not.toBe(idea.logLine);
  // Sharpen proposes field updates; accepting them edits the draft, and Apply saves it.
  await hud.getByRole('button', { name: 'Accept all', exact: true }).click();
  expect((await read()).artifacts.logLine).not.toBe(idea.logLine);
  await hud.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect.poll(async () => (await read()).artifacts.logLine).toBe(idea.logLine);
  expect((await read()).artifacts.pitch).toBe("Wife's birthday. Friends of 10 years and wife of 2 years");
});

test('Cancel discards a pending Sharpen result and keeps the saved Idea', async ({ page, request, project }) => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/skills/execute', async route => {
    const body = route.request().postDataJSON();
    if (body.input.mode === 'next_question') return route.fulfill({ json: { success: true, result: { done: true } } });
    await gate;
    await route.fulfill({ json: { success: true, result: { idea } } });
  });
  const { node, hud, pitch } = await openIdea(page, project);
  const saved = node.prompt;
  await pitch.fill('A draft pitch I will abandon');
  const synthesized = page.waitForRequest(r => r.url().endsWith('/api/skills/execute') && r.postDataJSON()?.input?.mode === 'synthesize');
  await hud.getByRole('button', { name: 'Sharpen Idea', exact: true }).click();
  await synthesized;
  await hud.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expectProse(pitch, saved);
  const settled = page.waitForResponse(r => r.url().endsWith('/api/skills/execute'));
  release();
  await settled;
  await expect(hud).not.toContainText(idea.logLine);
  expect((await (await request.get(`/api/projects/${project.id}`)).json()).nodes[node.id].prompt).toBe(saved);
});
