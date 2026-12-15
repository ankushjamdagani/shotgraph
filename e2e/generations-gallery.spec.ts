import { createServer } from 'node:http';
import { test, expect } from './fixtures';

function pcmSineBase64(freqHz: number, durationSec = 0.5, sampleRate = 24000): string {
  const samples = Math.floor(sampleRate * durationSec);
  const pcm = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++) pcm.writeInt16LE(Math.round(Math.sin((2 * Math.PI * freqHz * i) / sampleRate) * 14000), i * 2);
  return pcm.toString('base64');
}

test('generations gallery: voice takes grouped under their scene, status-bar size, Use this and in-use delete guard', async ({ page, project, request }) => {
  test.setTimeout(90000);
  let synthCount = 0;
  const mockGemini = createServer(async (req, res) => {
    for await (const _chunk of req) { /* drain */ }
    synthCount += 1;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{
      inlineData: { mimeType: 'audio/L16;codec=pcm;rate=24000', data: pcmSineBase64(300 + synthCount * 100) },
    }] } }] }));
  });
  await new Promise<void>((resolve) => mockGemini.listen(3199, '127.0.0.1', resolve));
  try {
    const base = `/api/projects/${project.id}`;
    const script = Object.values(project.nodes).find((node: any) => node.stage === 'script') as any;
    const scene = Object.values(project.nodes).find((node: any) => node.stage === 'scene') as any;
    const sceneName = project.scenes.find((item: any) => item.id === scene.sceneId)?.name;
    const maraId = (await (await request.post(`${base}/assets`, { data: { name: 'Mara', category: 'character' } })).json()).asset.id;
    const roomRes = await (await request.post(`${base}/assets`, { data: { name: 'ROOM', category: 'environment' } })).json();
    const scriptPatch = await request.patch(`${base}/nodes/${script.id}`, {
      headers: { 'x-project-revision': String(roomRes.project.revision) },
      data: { artifacts: { ...script.artifacts, scenes: [{
        id: 'room', setting: 'INT', locationId: roomRes.asset.id, timeOfDay: 'DAY', slugline: 'INT. ROOM - DAY', objective: '',
        elements: [{ id: 'line', kind: 'dialogue', speakerId: maraId, speaker: 'Mara', line: 'Keep every take.', channel: 'on_screen' }],
      }] } },
    });
    expect(scriptPatch.ok(), await scriptPatch.text()).toBeTruthy();
    const binding = await request.patch(`${base}/nodes/${scene.id}`, {
      headers: { 'x-project-revision': String((await scriptPatch.json()).project.revision) },
      data: { artifacts: { ...scene.artifacts, scriptSceneId: 'room' } },
    });
    expect(binding.ok(), await binding.text()).toBeTruthy();
    const opened = await request.post(`${base}/voice-nodes/scene`, { data: { sceneNodeId: scene.id } });
    expect(opened.ok(), await opened.text()).toBeTruthy();
    const voice = (await opened.json()).node;
    const lineId = voice.voiceController.lines[0].id;

    // Generate before the page loads: API writes behind an open page put it in "changed elsewhere", which blocks writes by design.
    const sizeBefore = (await (await request.get(`${base}/storage`)).json()).storage.total;
    for (let i = 0; i < 2; i += 1) {
      const generated = await request.post(`${base}/voice-nodes/${voice.id}/lines/${lineId}/generate`, { data: {} });
      expect(generated.ok(), await generated.text()).toBeTruthy();
    }
    const sizeAfter = (await (await request.get(`${base}/storage`)).json()).storage.total;
    expect(sizeAfter).toBeGreaterThan(sizeBefore);

    await page.goto(`/?projectId=${project.id}`);
    const sizeChip = page.getByRole('button', { name: /^Project size \d/ });
    await expect(sizeChip).toBeVisible({ timeout: 15000 });

    await sizeChip.click();
    const breakdown = page.getByRole('dialog', { name: 'Project size' });
    await expect(breakdown.getByText('Voice takes')).toBeVisible();
    await breakdown.getByRole('button', { name: 'Open gallery' }).click();

    const gallery = page.getByRole('dialog', { name: 'Generations' });
    const sceneSection = gallery.getByRole('region', { name: sceneName });
    const cards = sceneSection.getByTestId('generation-card');
    await expect(cards).toHaveCount(2);
    // Newest first: the second take is unused, the first is the line's selected take.
    await expect(cards.first()).not.toContainText('Current');
    await expect(cards.nth(1)).toContainText('Current');
    await expect(cards.nth(1).getByRole('button', { name: /In use/ })).toBeDisabled();

    const usedResponse = page.waitForResponse((response) => response.url().endsWith('/generations/use'));
    await cards.first().getByRole('button', { name: 'Use this' }).click();
    const used = await usedResponse;
    expect(used.status(), await used.text()).toBe(200);
    await expect(cards.first()).toContainText('Current');
    const saved = await (await request.get(base)).json();
    const line = saved.nodes[voice.id].voiceController.lines[0];
    expect(line.selectedTakeId).toBe(line.takes[1].id);

    await page.keyboard.press('Escape');
    await expect(gallery).toBeHidden();
  } finally {
    await new Promise<void>((resolve) => mockGemini.close(() => resolve()));
  }
});
