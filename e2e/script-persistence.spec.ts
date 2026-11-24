import { test, expect } from './fixtures';
import { SCRIPT_TEXT_FORMAT } from '../server/src/domain/scriptText';

test('generated script survives reopen, edits, voice synthesis and scene creation', async ({ page, request, project }) => {
  const script = project.nodes.node_scene_01_v1;
  const base = `/api/projects/${project.id}`;
  const spoken = 'Ten years as friends. Two years married. Happy birthday.';
  const visual = 'A candle glows.\n\nA handwritten birthday wish.';
  const beats = [
    { spokenVoiceover: 'Ten years as friends.', visualDescription: 'A candle glows.' },
    { spokenVoiceover: 'Two years married. Happy birthday.', visualDescription: 'A handwritten birthday wish.' },
  ];
  await request.patch(`${base}/nodes/node_story_01`, { data: { prompt: "Wife's birthday. Friends of ten years and wife of two years." } });
  // Model output is controlled; persistence, reloading and native voice synthesis are real.
  await page.route('**/api/skills/execute', async route => {
    const response = await request.patch(`${base}/nodes/${script.id}`, { data: {
      prompt: spoken, artifacts: { textContent: visual, scriptBeats: beats, metadata: { scriptTextFormat: SCRIPT_TEXT_FORMAT } },
    } });
    expect(response.ok(), await response.text()).toBeTruthy();
    const { project: saved } = await response.json();
    await route.fulfill({ json: { success: true, project: saved, result: { fullSpokenScript: spoken, beats } } });
  });
  async function open() {
    await page.getByRole('button', { name: 'Find node', exact: true }).click();
    const find = page.getByRole('textbox', { name: 'Find node' });
    await find.fill(script.title); await find.press('Enter'); await find.press('Escape');
    const card = page.locator(`.react-flow__node[data-id="${script.id}"]`);
    const button = card.getByRole('button', { name: 'Open HUD', exact: true });
    await button.focus();
    await button.press('Enter');
  }
  await page.goto('/?projectId=' + project.id);
  await open();
  await page.getByRole('button', { name: 'Draft with AI', exact: true }).click();
  const dialogue = page.getByPlaceholder("e.g. 'Style isn't what is added. It's what cannot be stripped away.'");
  const action = page.getByPlaceholder('e.g. Anya walks across concrete atrium in morning light...');
  await expect(dialogue).toHaveValue(spoken);
  await expect(action).toHaveValue(visual);
  await page.reload(); await open();
  await expect(dialogue).toHaveValue(spoken);
  await expect(action).toHaveValue(visual);
  const edited = 'Happy birthday to my wife and friend.';
  await dialogue.fill(edited);
  await action.fill('A birthday card rests beside the candle.');
  const voiceResponse = page.waitForResponse(response => response.url().endsWith('/voice-nodes') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Generate voice', exact: true }).click();
  const voice = await voiceResponse;
  expect(voice.ok(), await voice.text()).toBeTruthy();
  const voiced = await voice.json();
  expect(voiced.node.type).toBe('gen.voice');
  expect(voiced.node.voiceController.source).toEqual({ mode: 'linked-script', scriptNodeId: script.id });
  expect(voiced.project.nodes[script.id].prompt).toBe(edited);
  expect(voiced.project.nodes[script.id].artifacts.textContent).toBe('A birthday card rests beside the candle.');
  expect(voiced.project.nodes[script.id].artifacts.audioUrl).toBeUndefined();
  expect(voiced.project.nodes[script.id].artifacts.scriptBeats).toEqual(beats);
  await expect(page.getByTestId('voice-floating-hud')).toBeVisible();
  await page.getByRole('button', { name: 'Close Voice HUD', exact: true }).click();
  await page.reload(); await open();
  await expect(dialogue).toHaveValue(edited);
  await expect(action).toHaveValue('A birthday card rests beside the candle.');
  const scriptCard = page.locator(`.react-flow__node[data-id="${script.id}"]`);
  await expect(scriptCard).toContainText(edited);
  await expect(scriptCard).not.toContainText('A birthday card rests beside the candle.');
  const created = page.waitForResponse(response => response.url().endsWith('/nodes') && response.request().method() === 'POST');
  await page.getByRole('button', { name: '+ Scene', exact: true }).click();
  const scene = await created;
  expect(scene.ok(), await scene.text()).toBeTruthy();
  expect((await scene.json()).node.parentId).toBe(script.id);
  const saved = await (await request.get(base)).json();
  expect(saved.nodes[script.id].prompt).toBe(edited);
  expect(saved.nodes[script.id].artifacts.textContent).toBe('A birthday card rests beside the candle.');
});
