import { createServer } from 'node:http';
import { test as base, expect } from './fixtures';

const test = base.extend<{ mockVoice: void }>({
  mockVoice: [async ({}, use) => {
    const mock = createServer((_request, response) => {
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify({
        candidates: [{ finishReason: 'STOP', content: { parts: [{
          inlineData: { mimeType: 'audio/L16;codec=pcm;rate=24000', data: Buffer.alloc(24000).toString('base64') },
        }] } }],
      }));
    });
    await new Promise<void>((resolve, reject) => {
      mock.once('error', reject);
      mock.listen(3199, '127.0.0.1', resolve);
    });
    try {
      await use();
    } finally {
      await new Promise<void>((resolve) => mock.close(() => resolve()));
    }
  }, { auto: true }],
});

test('Script has a Draft Read and scene audio opens separate Voice and Sound editors', async ({ page, request, project }) => {
  const script = Object.values(project.nodes).find((node: any) => node.stage === 'script') as any;
  const scene = Object.values(project.nodes).find((node: any) => node.stage === 'scene') as any;
  const scriptPatch = await request.patch(`/api/projects/${project.id}/nodes/${script.id}`, {
    headers: { 'x-project-revision': String(project.revision) },
    data: { artifacts: { ...script.artifacts, scenes: [{
      id: 'hall', slugline: 'INT. HALL - NIGHT', objective: '',
      elements: [{ id: 'hall-line', kind: 'dialogue', speaker: 'Mara', line: 'Who is there?', channel: 'on_screen' }],
    }, {
      id: 'room', slugline: 'INT. ROOM - DAY', objective: 'Keep Mara in the room.',
      elements: [
        { id: 'action', kind: 'action', description: 'Mara pauses at the door.' },
        { id: 'line', kind: 'dialogue', speaker: 'Mara', line: 'Wait here.', channel: 'on_screen' },
        { id: 'door', kind: 'cue', cueType: 'sound', description: 'Door slam' },
        { id: 'title', kind: 'cue', cueType: 'title', description: 'Opening title' },
      ],
    }] } },
  });
  expect(scriptPatch.ok(), await scriptPatch.text()).toBeTruthy();
  const { project: withScript } = await scriptPatch.json();
  const binding = await request.patch(`/api/projects/${project.id}/nodes/${scene.id}`, {
    headers: { 'x-project-revision': String(withScript.revision) },
    data: { artifacts: { ...scene.artifacts, scriptSceneId: 'room' } },
  });
  expect(binding.ok(), await binding.text()).toBeTruthy();

  await page.addInitScript(() => {
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: class {
      constructor(readonly text: string) {}
    } });
    Object.defineProperty(window, 'speechSynthesis', { value: {
      getVoices: () => [{ name: 'Test voice' }],
      speak: (utterance: SpeechSynthesisUtterance) => setTimeout(() => utterance.onend?.({} as SpeechSynthesisEvent), 0),
      cancel: () => {},
    } });
  });
  await page.goto(`/?projectId=${project.id}`);
  await expect(page.getByRole('toolbar', { name: 'Canvas tools' })).toBeVisible();

  const open = async (node: { id: string; title: string }) => {
    await page.getByRole('button', { name: 'Find node', exact: true }).click();
    const finder = page.getByRole('textbox', { name: 'Find node' });
    await finder.fill(node.title);
    await finder.press('Enter');
    await finder.press('Escape');
    const button = page.locator(`.react-flow__node[data-id="${node.id}"]`).getByRole('button', { name: 'Open HUD', exact: true });
    await button.focus();
    await button.press('Enter');
  };

  await open(script);
  await page.getByRole('button', { name: 'Draft Read', exact: true }).click();
  await expect(page.getByText('Read complete')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cast Read', exact: true })).toBeDisabled();
  await page.getByRole('region', { name: 'Selected node inspector' }).getByTitle('Close HUD').click();

  await open(scene);
  const inspector = page.getByRole('region', { name: 'Selected node inspector' });
  await inspector.getByRole('button', { name: 'Open in Script', exact: true }).click();
  await expect(inspector.getByText('Keep Mara in the room.')).toBeVisible();
  await inspector.getByRole('button', { name: 'Back to Scene', exact: true }).click();
  await expect(inspector.getByRole('button', { name: 'Open in Script', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Audio', exact: true }).click();
  await page.getByRole('button', { name: 'Create Voice' }).click();
  const voice = page.getByTestId('voice-floating-hud');
  await expect(voice.getByText('Wait here.', { exact: true }).filter({ visible: true })).toBeVisible();
  await voice.getByRole('button', { name: 'Generate missing or outdated' }).click();
  await expect(voice.getByText('Scene Dialogue · 1/1 lines ready')).toBeVisible();
  await voice.getByRole('button', { name: 'Cast Read', exact: true }).click();
  await expect(voice.getByText('Read complete')).toBeVisible();
  await voice.getByRole('button', { name: 'Close voice HUD' }).click();

  await open(script);
  await page.getByRole('button', { name: 'Cast Read', exact: true }).click();
  await expect(page.getByText('INT. HALL - NIGHT · Voice unprepared')).toBeVisible();
  await expect(page.getByText('Read complete')).toBeVisible();
  await page.getByRole('region', { name: 'Selected node inspector' }).getByTitle('Close HUD').click();

  await open(scene);
  await inspector.getByRole('button', { name: 'Audio', exact: true }).click();
  await inspector.getByRole('button', { name: 'Open Voice', exact: true }).click();
  const context = voice.getByRole('region', { name: 'Scene context' });
  await expect(context.getByText('Keep Mara in the room.')).toBeVisible();
  await context.getByText('Screenplay', { exact: true }).click();
  await expect(context.getByText('Mara pauses at the door.')).toBeVisible();
  const editInScript = voice.getByRole('button', { name: 'Edit in Script', exact: true });
  await editInScript.scrollIntoViewIfNeeded();
  const voiceScroll = voice.locator('[data-inspector-scroll]');
  const scrollBefore = await voiceScroll.evaluate((body) => body.scrollTop);
  await editInScript.click();
  const dialogue = inspector.getByTitle('Spoken dialogue line');
  await expect(dialogue).toHaveValue('Wait here.');
  await dialogue.fill('Wait outside.');
  await inspector.getByRole('button', { name: 'Back to Voice', exact: true }).click();
  await expect(voice.getByText('Wait outside.')).toHaveCount(2);
  expect(await voiceScroll.evaluate((body) => body.scrollTop)).toBeCloseTo(scrollBefore, 0);
  await expect(context.getByText('Mara pauses at the door.')).toBeVisible();
  await expect(voice.getByText('Out of date', { exact: true })).toBeVisible();
  await voice.getByRole('button', { name: 'Close voice HUD' }).click();

  await open(scene);
  await page.getByRole('button', { name: 'Audio', exact: true }).click();
  await page.getByRole('button', { name: 'Create Sound' }).click();
  const sound = page.getByTestId('sound-floating-hud');
  await expect(sound.getByText('Door slam', { exact: true })).toBeVisible();
  await expect(sound.getByText('Opening title')).toHaveCount(0);
  await sound.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(sound.getByRole('button', { name: 'Door slam' })).toBeVisible();
  await sound.getByRole('textbox', { name: 'Sound item name' }).fill('Rain');
  await sound.getByRole('button', { name: 'Add sound' }).click();
  await expect(sound.getByRole('button', { name: 'Rain', exact: true })).toBeVisible();
  await sound.getByPlaceholder('Describe sound cue', { exact: false }).fill('Rain on the window');
  await sound.getByRole('button', { name: 'Generate Foley' }).click();
  await expect(sound.getByText('Takes (1)')).toBeVisible();
  await sound.getByRole('button', { name: 'Loop', exact: true }).click();
  const auditionMedia = page.waitForResponse((response) => response.url().includes('/media/assets/sound/takes/'));
  await sound.getByRole('button', { name: 'Audition sound' }).click();
  expect((await auditionMedia).ok()).toBeTruthy();
  await expect(sound.getByRole('button', { name: 'Stop audition' })).toBeVisible();
  await sound.getByRole('button', { name: 'Stop audition' }).click();
  await sound.getByRole('button', { name: 'Apply', exact: true }).click();
  await sound.getByRole('button', { name: 'Door slam', exact: true }).click();
  await sound.getByRole('button', { name: 'View cue in Script', exact: true }).first().click();
  const cue = inspector.locator('[data-screenplay-beat="door"]');
  await expect(cue).toBeFocused();
  await cue.getByTitle('Click to edit').click();
  await cue.getByTitle('Delete block').click();
  await inspector.getByRole('button', { name: 'Back to Sound', exact: true }).click();
  await expect(sound.getByRole('button', { name: 'Door slam · Cue removed', exact: true })).toBeVisible();
  await expect(sound.getByRole('button', { name: 'View source scene in Script', exact: true })).toBeVisible();

  const latest = await (await request.get(`/api/projects/${project.id}`)).json();
  const unbind = await request.patch(`/api/projects/${project.id}/nodes/${scene.id}`, {
    headers: { 'x-project-revision': String(latest.revision) },
    data: { artifacts: { ...latest.nodes[scene.id].artifacts, scriptSceneId: 'missing' } },
  });
  expect(unbind.ok(), await unbind.text()).toBeTruthy();
  await page.reload();
  const voiceNode = Object.values(latest.nodes).find((node: any) => node.voiceController?.source.sceneNodeId === scene.id) as any;
  await open(voiceNode);
  await expect(voice.getByText('The linked screenplay scene is unavailable.')).toBeVisible();
  await expect(voice.getByRole('button', { name: 'Open Scene', exact: true })).toBeEnabled();

});
