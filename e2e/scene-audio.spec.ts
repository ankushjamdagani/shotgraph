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
  test.setTimeout(75000);
  const script = Object.values(project.nodes).find((node: any) => node.stage === 'script') as any;
  const scene = Object.values(project.nodes).find((node: any) => node.stage === 'scene') as any;
  const maraId = (await (await request.post(`/api/projects/${project.id}/assets`, { data: { name: 'Mara', category: 'character' } })).json()).asset.id;
  const hallId = (await (await request.post(`/api/projects/${project.id}/assets`, { data: { name: 'HALL', category: 'environment' } })).json()).asset.id;
  const roomRes = await (await request.post(`/api/projects/${project.id}/assets`, { data: { name: 'ROOM', category: 'environment' } })).json();
  const roomId = roomRes.asset.id;
  const scriptPatch = await request.patch(`/api/projects/${project.id}/nodes/${script.id}`, {
    headers: { 'x-project-revision': String(roomRes.project.revision) },
    data: { artifacts: { ...script.artifacts, scenes: [{
      id: 'hall', setting: 'INT', locationId: hallId, timeOfDay: 'NIGHT', slugline: 'INT. HALL - NIGHT', objective: '',
      elements: [{ id: 'hall-line', kind: 'dialogue', speakerId: maraId, speaker: 'Mara', line: 'Who is there?', channel: 'on_screen' }],
    }, {
      id: 'room', setting: 'INT', locationId: roomId, timeOfDay: 'DAY', slugline: 'INT. ROOM - DAY', objective: 'Keep Mara in the room.',
      elements: [
        { id: 'action', kind: 'action', description: 'Mara pauses at the door.' },
        { id: 'line', kind: 'dialogue', speakerId: maraId, speaker: 'Mara', line: 'Wait here.', channel: 'on_screen' },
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

  const open = async (node: { id: string; title: string; stage?: string }) => {
    await page.getByRole('button', { name: 'Find node', exact: true }).click();
    const finder = page.getByRole('textbox', { name: 'Find node' });
    await finder.fill(node.title);
    await finder.press('Enter');
    await finder.press('Escape');
    const button = page.locator(`.react-flow__node[data-id="${node.id}"]`).getByRole('button', { name: 'Open in panel', exact: true });
    await button.focus();
    await button.press('Enter');
  };

  await open(script);
  await page.getByRole('button', { name: 'Draft Read', exact: true }).click();
  await expect(page.getByText('Read complete')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cast Read', exact: true })).toBeDisabled();
  await page.getByRole('region', { name: 'Selected node inspector' }).getByRole('button', { name: 'Close panel' }).click();

  await open(scene);
  const inspector = page.getByRole('region', { name: 'Selected node inspector' });
  await inspector.getByRole('button', { name: 'Open in Script', exact: true }).click();
  await expect(inspector.getByText('Keep Mara in the room.')).toBeVisible();
  await inspector.getByRole('button', { name: 'Back to Scene', exact: true }).click();
  await expect(inspector.getByRole('button', { name: 'Open in Script', exact: true })).toBeVisible();
  await expect(inspector.getByRole('button', { name: 'Audio', exact: true })).toHaveCount(0);
  await inspector.getByRole('button', { name: 'Close panel' }).click();
  const addSceneChild = async (name: string) => {
    await page.locator(`.react-flow__node[data-id="${scene.id}"]`).getByRole('button', { name: 'Add child node' }).press('Enter');
    await page.getByRole('menuitem', { name, exact: true }).click();
  };
  await addSceneChild('Add Voice');
  const voice = page.getByTestId('voice-floating-hud');
  await expect(voice.getByText('Wait here.', { exact: true }).filter({ visible: true })).toBeVisible();
  await expect(page.getByTestId('voice-node-preview').getByRole('img', { name: 'Missing take' })).toBeAttached();
  const delivery = voice.getByRole('textbox', { name: 'Delivery override' });
  await delivery.fill('Softly');
  await voice.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(delivery).toHaveValue('');
  await delivery.fill('Firmly');
  await voice.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(voice.getByRole('button', { name: 'Apply', exact: true })).toBeDisabled();
  await expect(delivery).toHaveValue('Firmly');
  await voice.getByRole('button', { name: 'Generate take', exact: true }).click();
  await expect(voice.getByText('Scene Dialogue · 1/1 lines ready')).toBeVisible();
  const playback = voice.locator('footer[aria-label="Voice playback"]');
  await expect(playback.getByRole('checkbox', { name: 'Include action narration' })).toBeVisible();
  await playback.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(voice.getByText('Read complete')).toBeVisible();
  await inspector.getByRole('button', { name: 'Close panel' }).click();

  const voiceCard = page.getByTestId('voice-node-preview');
  await expect(voiceCard.getByRole('img', { name: 'Take ready' })).toBeVisible();
  const voiceCardFooter = page.locator('footer').getByRole('group', { name: 'Voice playback' });
  const progress = voiceCardFooter.getByRole('progressbar', { name: 'Scene playback progress' });
  await expect(progress).toHaveAttribute('aria-valuenow', '0');
  await expect(voiceCardFooter.getByRole('button', { name: 'Play one line', exact: true })).toHaveCount(0);
  await voiceCardFooter.getByRole('button', { name: 'Play scene', exact: true }).press('Enter');
  await expect(voiceCardFooter.getByRole('button', { name: 'Stop playback', exact: true })).toBeVisible();
  await expect(progress).not.toHaveAttribute('aria-valuenow', '0');
  await voiceCardFooter.getByRole('button', { name: 'Stop playback', exact: true }).press('Enter');

  const timeline = page.getByRole('region', { name: 'Assembly timeline' });
  const placedLine = timeline.getByRole('button', { name: 'Mara · Wait here.', exact: true });
  await expect(placedLine).toBeVisible();
  await placedLine.click();
  await timeline.getByRole('button', { name: 'Open source node', exact: true }).click();
  await expect(voice.locator('[data-voice-beat="line"]')).toBeFocused();
  await inspector.getByRole('button', { name: 'Close panel' }).click();

  await open(script);
  await page.getByRole('region', { name: 'Selected node inspector' }).getByRole('button', { name: 'Cast Read', exact: true }).click();
  await expect(page.getByText('INT. HALL - NIGHT · Voice unprepared')).toBeVisible();
  await expect(page.getByText('Read complete')).toBeVisible();
  await page.getByRole('region', { name: 'Selected node inspector' }).getByRole('button', { name: 'Close panel' }).click();

  const withVoice = await (await request.get(`/api/projects/${project.id}`)).json();
  const sceneVoice = Object.values(withVoice.nodes as Record<string, typeof scene>).find((entry) => entry.stage === 'voice');
  expect(sceneVoice).toBeDefined();
  await open(sceneVoice!);
  await expect(voice.getByRole('region', { name: 'Scene context' })).toHaveCount(0);
  const editInScript = voice.getByRole('button', { name: 'Edit in Script', exact: true });
  await editInScript.scrollIntoViewIfNeeded();
  const voiceScroll = voice.locator('[data-inspector-scroll]');
  const scrollBefore = await voiceScroll.evaluate((body) => body.scrollTop);
  await editInScript.click();
  const dialogue = inspector.getByTitle('Spoken dialogue line');
  await expect(dialogue).toHaveValue('Wait here.');
  await dialogue.fill('Wait outside.');
  await inspector.getByRole('button', { name: 'Back to Voice', exact: true }).click();
  await expect(voice.getByText('Wait outside.', { exact: true })).toBeVisible();
  expect(await voiceScroll.evaluate((body) => body.scrollTop)).toBeCloseTo(scrollBefore, 0);
  await expect(voice.getByRole('img', { name: 'Out of date' })).toBeVisible();
  await inspector.getByRole('button', { name: 'Close panel' }).click();
  await expect(voiceCard.getByRole('img', { name: 'Out of date' })).toBeVisible();
  await voiceCard.getByRole('button', { name: 'Open Mara: Wait outside. (outdated)', exact: true }).press('Enter');
  await expect(voice.locator('[data-voice-beat="line"]')).toBeFocused();
  await inspector.getByRole('button', { name: 'Close panel' }).click();
  await expect(placedLine).toBeVisible();

  await open(scene);
  await inspector.getByRole('button', { name: 'Close panel' }).click();
  await addSceneChild('Add Sound');
  const sound = page.getByTestId('sound-floating-hud');
  await expect(sound.getByText('Add from Script', { exact: true })).toBeVisible();
  await expect(sound.getByText('Door slam', { exact: true })).toBeVisible();
  await expect(sound.getByText('Opening title')).toHaveCount(0);
  await sound.getByRole('button', { name: 'Add Door slam', exact: true }).click();
  await expect(sound.getByRole('button', { name: 'Door slam', exact: true })).toBeVisible();
  await expect(sound.getByRole('textbox', { name: 'Rename sound item' })).toHaveCount(0);
  await expect(sound.getByText('Add from Script', { exact: true })).toHaveCount(0);
  await sound.getByRole('region', { name: 'Add a sound' }).getByRole('textbox', { name: 'Sound item name' }).fill('Rain');
  await sound.getByRole('button', { name: 'Add sound' }).click();
  await expect(sound.getByRole('button', { name: 'Rain', exact: true })).toBeVisible();
  await expect(sound.getByRole('combobox', { name: 'Sound type' })).toBeVisible();
  await expect(sound.getByRole('region', { name: 'Add take' }).getByRole('button', { name: /Import audio/ })).toBeVisible();
  await sound.getByPlaceholder('Describe sound cue', { exact: false }).fill(
    'A soft, urgent chime repeats; the crisp hiss of tires vanishes into a hollow hydroplane.',
  );
  await sound.getByRole('button', { name: 'Apply', exact: true }).click();
  const generatedResponse = page.waitForResponse((response) => response.url().includes('/generate?itemId=') && response.ok());
  await sound.getByRole('button', { name: 'Generate Foley' }).click();
  const { project: generatedProject } = await (await generatedResponse).json();
  const soundNode = Object.values(generatedProject.nodes as Record<string, {
    soundItems?: Array<{ title: string; spec: { takes: Array<{ waveform: number[] }> } }>;
  }>).find((entry) => entry.soundItems?.some((item) => item.title === 'Rain'));
  const waveform = soundNode?.soundItems?.find((item) => item.title === 'Rain')?.spec.takes[0]?.waveform ?? [];
  expect(Math.max(...waveform)).toBeGreaterThan(0.02);
  await expect(sound.getByText('Takes (1)')).toBeVisible();
  const takeMedia = page.waitForResponse((response) => response.url().includes('/media/assets/sound/takes/'));
  await sound.getByRole('button', { name: 'Play Take 1', exact: true }).click();
  expect((await takeMedia).ok()).toBeTruthy();
  await sound.getByRole('button', { name: 'Stop Take 1', exact: true }).click();
  await expect(sound.getByRole('button', { name: 'Play Take 1', exact: true })).toBeVisible();
  await sound.getByRole('button', { name: '2s', exact: true }).click();
  await sound.getByRole('button', { name: 'Generate Foley' }).click();
  await expect(sound.getByText('Takes (2)')).toBeVisible();
  const selectSecondTake = sound.getByRole('button', { name: 'Select Take 2', exact: true });
  const rain = sound.getByRole('button', { name: 'Rain', exact: true });
  const rainRow = sound.getByRole('listitem').filter({ has: page.getByRole('button', { name: 'Rain', exact: true }) });
  const gain = rainRow.getByRole('region', { name: 'Audition settings' }).getByRole('slider', { name: /Gain/ });
  await expect(gain).toBeVisible();
  await rain.click();
  await expect(rain).toHaveAttribute('aria-expanded', 'false');
  await expect(gain).toHaveCount(0);
  await rain.click();
  await expect(gain).toBeVisible();
  await gain.press('ArrowLeft');
  await expect(gain).toHaveValue('-1');
  await selectSecondTake.click();
  await expect(selectSecondTake).toHaveAttribute('aria-pressed', 'true');
  await expect(gain).toHaveValue('-1');
  const door = sound.getByRole('button', { name: 'Door slam', exact: true });
  await door.click();
  const doorGain = sound.getByRole('slider', { name: /Gain/ });
  await doorGain.press('ArrowLeft');
  await expect(sound.getByText('2 sounds with unsaved changes')).toBeVisible();
  await rain.click();
  await expect(gain).toHaveValue('-1');
  await sound.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(gain).toHaveValue('0');
  await expect(selectSecondTake).toHaveAttribute('aria-pressed', 'false');
  await selectSecondTake.click();
  await door.click();
  await expect(doorGain).toHaveValue('0');
  await doorGain.press('ArrowLeft');
  await door.click();
  await expect(sound.getByText('2 sounds with unsaved changes')).toBeVisible();
  await sound.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(sound.getByRole('button', { name: 'Apply', exact: true })).toBeDisabled();
  await door.click();
  await expect(doorGain).toHaveValue('-1');
  await rain.click();
  await expect(selectSecondTake).toHaveAttribute('aria-pressed', 'true');
  await sound.getByRole('button', { name: 'Loop', exact: true }).click();
  const auditionMedia = page.waitForResponse((response) => response.url().includes('/media/assets/sound/takes/'));
  await sound.locator('footer[aria-label="Sound actions"]').getByRole('button', { name: 'Audition sound' }).click();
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
  await expect(sound.getByRole('button', { name: 'Door slam', exact: true })).toContainText('Cue removed');
  await expect(sound.getByRole('button', { name: 'View source scene in Script', exact: true })).toBeVisible();

  await sound.getByRole('button', { name: 'Rain', exact: true }).click();
  await sound.getByRole('button', { name: 'Rename', exact: true }).click();
  await sound.getByRole('textbox', { name: 'Rename sound item' }).fill('Window rain');
  await sound.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(sound.getByRole('button', { name: 'Play Window rain' })).toBeEnabled();
  await sound.getByRole('button', { name: 'Place on timeline', exact: true }).click();
  await expect(sound.getByRole('button', { name: 'Window rain', exact: true })).toContainText('On timeline');
  await sound.getByRole('button', { name: 'Delete sound item' }).click();
  await sound.getByRole('button', { name: 'Remove sound', exact: true }).click();
  await expect(sound.getByRole('button', { name: 'Window rain', exact: true })).toHaveCount(0);

  const latest = await (await request.get(`/api/projects/${project.id}`)).json();
  const cut = latest.timelines[latest.activeWorkingCutId];
  const placed = cut.layers.map((layer: { nodeId: string }) => latest.nodes[layer.nodeId]).filter((node: any) => node.artifacts.audioUrl);
  expect(placed.map((node: any) => node.filmTimelineSource?.kind ?? node.editorialAudio?.kind)).toEqual(['dialogue', 'sound']);
  for (const node of placed) expect((await request.get(`/api/projects/${project.id}/media/${node.artifacts.audioUrl}`)).ok()).toBeTruthy();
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
