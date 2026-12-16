import { createServer } from 'node:http';
import { test, expect } from './fixtures';

function pcmSineBase64(freqHz: number, durationSec = 0.5, sampleRate = 24000): string {
  const samples = Math.floor(sampleRate * durationSec);
  const pcm = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++) {
    pcm.writeInt16LE(Math.round(Math.sin((2 * Math.PI * freqHz * i) / sampleRate) * 14000), i * 2);
  }
  return pcm.toString('base64');
}

test('scene Voice: two takes per line, a concurrent edit mid-generation survives, and the chosen take persists', async ({
  page,
  project,
  request,
}) => {
  test.setTimeout(90000);
  let synthCount = 0;
  const mockGemini = createServer(async (req, res) => {
    for await (const _chunk of req) { /* drain */ }
    synthCount += 1;
    // Delay the second take so an unrelated edit lands while it is generating.
    if (synthCount >= 2) await new Promise((r) => setTimeout(r, 600));
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{
      inlineData: { mimeType: 'audio/L16;codec=pcm;rate=24000', data: pcmSineBase64(synthCount === 1 ? 330 : 520) },
    }] } }] }));
  });
  await new Promise<void>((resolve) => mockGemini.listen(3199, '127.0.0.1', resolve));
  try {
    const base = `/api/projects/${project.id}`;
    const script = Object.values(project.nodes).find((node: any) => node.stage === 'script') as any;
    const scene = Object.values(project.nodes).find((node: any) => node.stage === 'scene') as any;
    const maraId = (await (await request.post(`${base}/assets`, { data: { name: 'Mara', category: 'character' } })).json()).asset.id;
    const roomRes = await (await request.post(`${base}/assets`, { data: { name: 'ROOM', category: 'environment' } })).json();
    const scriptPatch = await request.patch(`${base}/nodes/${script.id}`, {
      headers: { 'x-project-revision': String(roomRes.project.revision) },
      data: { artifacts: { ...script.artifacts, scenes: [{
        id: 'room', setting: 'INT', locationId: roomRes.asset.id, timeOfDay: 'DAY', slugline: 'INT. ROOM - DAY', objective: '',
        elements: [{ id: 'line', kind: 'dialogue', speakerId: maraId, speaker: 'Mara', line: 'First complete sentence.', channel: 'on_screen' }],
      }] } },
    });
    expect(scriptPatch.ok(), await scriptPatch.text()).toBeTruthy();
    const binding = await request.patch(`${base}/nodes/${scene.id}`, {
      headers: { 'x-project-revision': String((await scriptPatch.json()).project.revision) },
      data: { artifacts: { ...scene.artifacts, scriptSceneId: 'room' } },
    });
    expect(binding.ok(), await binding.text()).toBeTruthy();

    await page.goto(`/?projectId=${project.id}`);
    await expect(page.getByRole('toolbar', { name: 'Canvas tools' })).toBeVisible({ timeout: 15000 });
    await page.getByRole('button', { name: 'Find node', exact: true }).click();
    const finder = page.getByRole('textbox', { name: 'Find node' });
    await finder.fill(script.title);
    await finder.press('Enter');
    await finder.press('Escape');
    await page.locator(`.react-flow__node[data-id="${script.id}"]`).getByRole('button', { name: 'Open in panel', exact: true }).press('Enter');

    const row = page.locator('[data-dialogue-voice-row="line"]');
    await expect(row).toBeVisible();
    await row.getByRole('button', { name: 'Generate', exact: true }).click();
    await expect(row.getByRole('button', { name: '1 take', exact: true })).toBeVisible({ timeout: 10000 });

    // Second take, with an unrelated project edit landing while it generates.
    const generating = page.waitForRequest((r) => r.url().includes('/lines/') && r.url().endsWith('/voice'));
    await row.getByRole('button', { name: 'Regenerate', exact: true }).click();
    await generating;
    await expect.poll(() => synthCount).toBe(2);
    const latest = await (await request.get(base)).json();
    const rename = await request.patch(base, { data: { revision: latest.revision, name: 'Concurrent Voice Edit Film' } });
    expect(rename.ok(), await rename.text()).toBeTruthy();
    await expect(row.getByRole('button', { name: '2 takes', exact: true })).toBeVisible({ timeout: 10000 });
    expect((await (await request.get(base)).json()).name).toBe('Concurrent Voice Edit Film');

    // A new take never replaces the preferred one; preferring Take 2 is explicit.
    await row.getByRole('button', { name: '2 takes', exact: true }).click();
    const takes = row.getByRole('list', { name: 'Voice takes' }).getByRole('listitem');
    await expect(takes).toHaveCount(2);
    await expect(takes.first().getByRole('button', { name: 'Prefer Take 1', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await takes.nth(1).getByRole('button', { name: 'Prefer Take 2', exact: true }).click();
    await expect(takes.nth(1).getByRole('button', { name: 'Prefer Take 2', exact: true })).toHaveAttribute('aria-pressed', 'true');
    const saved = await (await request.get(base)).json();
    const line = saved.nodes[script.id].artifacts.scenes[0].elements.find((entry: any) => entry.id === 'line');
    expect(line.voice.takes).toHaveLength(2);
    expect(line.voice.takes.find((take: any) => take.id === line.voice.preferredTakeId)?.label).toBe('Take 2');
    expect(saved.name).toBe('Concurrent Voice Edit Film');
  } finally {
    await new Promise<void>((resolve) => mockGemini.close(() => resolve()));
  }
});
