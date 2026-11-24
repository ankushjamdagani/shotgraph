import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import path from 'node:path';
import { emptyTimeline } from '../server/src/domain/timeline';
import { test, expect } from './fixtures';

function pcmSineBase64(freqHz: number, durationSec = 0.5, sampleRate = 24000): string {
  const samples = Math.floor(sampleRate * durationSec);
  const pcm = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++) {
    pcm.writeInt16LE(Math.round(Math.sin((2 * Math.PI * freqHz * i) / sampleRate) * 14000), i * 2);
  }
  return pcm.toString('base64');
}

test('Script -> Voice -> preview -> two takes -> select -> place -> export, preserving concurrent edits', async ({
  page,
  project,
  request,
  scratch,
}) => {
  test.setTimeout(90000);
  let synthCount = 0;
  const mockGemini = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    synthCount += 1;
    // Slight delay on later calls so we can issue an overlapping unrelated edit mid-generation
    if (synthCount >= 3) {
      await new Promise((r) => setTimeout(r, 350));
    }
    const freq = synthCount <= 2 ? 330 : 520;
    res.setHeader('Content-Type', 'application/json');
    res.end(
      JSON.stringify({
        candidates: [
          {
            finishReason: 'STOP',
            content: {
              parts: [
                {
                  inlineData: {
                    mimeType: 'audio/L16;codec=pcm;rate=24000',
                    data: pcmSineBase64(freq, 0.5),
                  },
                },
              ],
            },
          },
        ],
      }),
    );
  });

  await new Promise<void>((resolve) => mockGemini.listen(3199, '127.0.0.1', resolve));
  try {
    const cutId = project.activeWorkingCutId;
    const clearPlaceholders = await request.patch(`/api/projects/${project.id}/timelines/${cutId}`, {
      data: { revision: project.revision, document: emptyTimeline('video', 10, 16, 16) },
    });
    expect(clearPlaceholders.ok(), await clearPlaceholders.text()).toBeTruthy();

    await page.goto(`/?projectId=${project.id}`);
    await expect(page.getByRole('toolbar', { name: 'Canvas tools' })).toBeVisible({ timeout: 15000 });

    // Open Script HUD and enter spoken dialogue
    const scriptNode = Object.values(project.nodes).find((n: any) => n.stage === 'script') as any;
    await page.getByRole('button', { name: 'Find node', exact: true }).click();
    const findBox = page.getByRole('textbox', { name: 'Find node' });
    await findBox.fill(scriptNode.title);
    await findBox.press('Enter');
    await findBox.press('Escape');
    const scriptCard = page.locator(`.react-flow__node[data-id="${scriptNode.id}"]`);
    const openHudBtn = scriptCard.getByRole('button', { name: 'Open HUD', exact: true });
    await openHudBtn.focus();
    await openHudBtn.press('Enter');
    const dialogueBox = page.getByPlaceholder("e.g. 'Style isn't what is added. It's what cannot be stripped away.'");
    await expect(dialogueBox).toBeVisible();
    await dialogueBox.fill('First complete sentence. Second sentence adds emphasis.');

    // Script -> Voice shortcut saves Script and opens VoiceFloatingHud
    await page.getByRole('button', { name: 'Generate voice' }).click();
    const voiceHud = page.getByTestId('voice-floating-hud');
    await expect(voiceHud).toBeVisible({ timeout: 10000 });
    await expect(voiceHud.getByText('First complete sentence.', { exact: true })).toBeVisible();

    // Preview bounded first sentence (must not create a take)
    await voiceHud.getByRole('button', { name: 'Preview' }).click();
    await expect(voiceHud.getByText('Preview audio (not saved as a take)')).toBeVisible({ timeout: 10000 });
    await expect(voiceHud.getByText('Takes (0)')).toBeVisible();

    // Generate first take
    await voiceHud.getByRole('button', { name: 'Generate take' }).click();
    await expect(voiceHud.getByText('Takes (1)')).toBeVisible({ timeout: 10000 });
    await expect(voiceHud.getByText('Selected')).toBeVisible();

    // Generate second fresh take while performing an unrelated concurrent project edit mid-generation
    const gen2Started = page.waitForResponse(
      (res) => res.url().endsWith('/generations') && res.request().method() === 'POST',
    );
    await voiceHud.getByRole('button', { name: 'Generate another take' }).click();
    const gen2Res = await gen2Started;
    expect(gen2Res.ok(), await gen2Res.text()).toBeTruthy();

    const latestProject = await (await request.get(`/api/projects/${project.id}`)).json();
    const concurrentRename = await request.patch(`/api/projects/${project.id}`, {
      data: { revision: latestProject.revision, name: 'Concurrent Voice Edit Film' },
    });
    expect(concurrentRename.ok(), await concurrentRename.text()).toBeTruthy();

    await expect(voiceHud.getByText('Takes (2)')).toBeVisible({ timeout: 10000 });
    const afterTwo = await (await request.get(`/api/projects/${project.id}`)).json();
    expect(afterTwo.name).toBe('Concurrent Voice Edit Film');

    // Select the second take explicitly and place it on the active Video timeline
    const selectButtons = voiceHud.getByRole('button', { name: 'Select' });
    await expect(selectButtons).toHaveCount(1);
    await selectButtons.first().click();
    await expect(voiceHud.getByRole('listitem').filter({ hasText: 'Take 2' }).getByText('Selected')).toBeVisible();

    await voiceHud.getByRole('button', { name: 'Add to timeline' }).click();

    // Export MP4 on the active Video timeline and verify real audio is present
    await expect
      .poll(async () => (await (await request.get(`/api/projects/${project.id}`)).json()).timelines[cutId].layers.length)
      .toBe(1);

    const beforeExport = await (await request.get(`/api/projects/${project.id}`)).json();
    const placedLayer = beforeExport.timelines[cutId].layers[0];
    expect(beforeExport.nodes[placedLayer.nodeId].type).toBe('source.voice');

    const exportRes = await request.post(`/api/projects/${project.id}/timelines/${cutId}/export`, {
      data: { revision: beforeExport.revision },
    });
    expect(exportRes.ok(), await exportRes.text()).toBeTruthy();
    await expect
      .poll(
        async () => (await (await request.get(`/api/projects/${project.id}/timelines/${cutId}/status`)).json()).job?.status,
        { timeout: 60000 },
      )
      .not.toBe('running');

    const status = await (await request.get(`/api/projects/${project.id}/timelines/${cutId}/status`)).json();
    expect(status.job.status, JSON.stringify(status.job)).toBe('complete');

    const exportedState = await (await request.get(`/api/projects/${project.id}`)).json();
    const mp4Abs = path.join(scratch, exportedState.nodes[cutId].artifacts.mediaUrl);
    const samples = execFileSync('ffmpeg', ['-v', 'error', '-i', mp4Abs, '-vn', '-ac', '1', '-ar', '48000', '-f', 'f32le', 'pipe:1']);
    let sumSq = 0;
    const count = Math.floor(samples.length / 4);
    for (let i = 0; i < count; i++) sumSq += samples.readFloatLE(i * 4) ** 2;
    const rms = Math.sqrt(sumSq / Math.max(1, count));
    expect(rms).toBeGreaterThan(0.03);
  } finally {
    await new Promise<void>((resolve) => mockGemini.close(() => resolve()));
  }
});
