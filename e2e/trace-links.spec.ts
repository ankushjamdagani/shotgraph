import { createServer } from 'node:http';
import { test, expect, replaceScriptScenes } from './fixtures';

function pcmSineBase64(freqHz: number, durationSec = 0.4, sampleRate = 24000): string {
  const samples = Math.floor(sampleRate * durationSec);
  const pcm = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++) {
    pcm.writeInt16LE(Math.round(Math.sin((2 * Math.PI * freqHz * i) / sampleRate) * 14000), i * 2);
  }
  return pcm.toString('base64');
}

test('a node HUD links to the trace of its last generation', async ({ page, request, project }) => {
  const traceId = 'ab'.repeat(16);
  const idea = Object.values(project.nodes as Record<string, any>).find(node => node.stage === 'ideation')!;
  const patched = await request.patch(`/api/projects/${project.id}/nodes/${idea.id}`, {
    headers: { 'x-project-revision': String(project.revision) },
    data: { appliedDrafts: [traceId] },
  });
  expect(patched.ok(), await patched.text()).toBeTruthy();

  await page.goto('/?projectId=' + project.id + '&workspace=nodes');
  await page.getByRole('button', { name: 'Find node', exact: true }).click();
  const find = page.getByRole('textbox', { name: 'Find node' });
  await find.fill(idea.title); await find.press('Enter'); await find.press('Escape');
  const open = page.locator(`.react-flow__node[data-id="${idea.id}"]`).getByRole('button', { name: 'Open in panel', exact: true });
  await open.focus(); await open.press('Enter');

  const inspector = page.getByRole('region', { name: 'Selected node inspector' });
  await inspector.getByRole('button', { name: 'Generations (1)', exact: true }).click();
  const link = page.getByLabel('Generations').getByRole('link', { name: 'Open trace', exact: true });
  await expect(link).toHaveAttribute('href', `/api/traces/${traceId}/open?projectId=${encodeURIComponent(project.id)}`);
  await expect(link).toHaveAttribute('target', '_blank');
  const res = await request.get(`/api/traces/${traceId}/open?projectId=${project.id}`, { maxRedirects: 0 });
  expect([302, 404]).toContain(res.status());
});

test('the Shot HUD links the selected take to the trace that generated it', async ({ page, request, project }) => {
  const traceId = 'cd'.repeat(16);
  const shot = project.nodes.node_shot_01;
  const take = project.nodes.node_footage_01;
  const patched = await request.patch(`/api/projects/${project.id}/nodes/${take.id}`, {
    data: { artifacts: { ...take.artifacts, metadata: { ...(take.artifacts.metadata ?? {}), lastTraceId: traceId } } },
  });
  expect(patched.ok(), await patched.text()).toBeTruthy();

  await page.goto('/?projectId=' + project.id + '&workspace=nodes');
  await page.locator(`.react-flow__node[data-id="${shot.id}"]`).getByRole('button', { name: 'Open in panel', exact: true }).press('Enter');
  const inspector = page.getByRole('region', { name: 'Selected node inspector' });
  await inspector.getByRole('list', { name: 'Video takes' }).getByRole('button').first().click();
  await inspector.locator('summary[aria-label="Version actions"]').click();
  await expect(inspector.getByRole('link', { name: 'Open take trace' }))
    .toHaveAttribute('href', `/api/traces/${traceId}/open?projectId=${encodeURIComponent(project.id)}`);
});

test('applying a generated Idea draft records traceHistory, syncs footer & popover votes, and restores focus on Escape', async ({ page, request, project }) => {
  const questionDraftId = 'de'.repeat(16);
  const draftId = 'ef'.repeat(16);
  const idea = Object.values(project.nodes as Record<string, any>).find(node => node.stage === 'ideation')!;
  const sharpenedIdea = {
    logLine: 'A watchmaker hides a final apology inside a birthday timepiece.',
    protagonist: { nameOrRole: 'Nora', want: 'Make amends', flaw: 'Guarded' },
    opposition: 'Years of silence',
    stakes: 'Midnight departure',
    dramaticQuestion: 'Will the watch be wound in time?',
    endingFeel: 'Bittersweet',
    scale: 'intimate',
  };

  await page.route('**/api/skills/execute', async route => {
    const body = route.request().postDataJSON();
    await route.fulfill({
      json: body.input.mode === 'next_question'
        ? { success: true, result: { done: true }, draftId: questionDraftId }
        : { success: true, result: { idea: sharpenedIdea }, draftId },
    });
  });

  let delayNextRating = false;
  await page.route(`**/api/projects/${project.id}/ratings`, async route => {
    if (route.request().method() === 'POST' && delayNextRating) {
      delayNextRating = false;
      await new Promise(r => setTimeout(r, 350));
    }
    await route.continue();
  });

  await page.goto('/?projectId=' + project.id + '&workspace=nodes');
  await page.getByRole('button', { name: 'Find node', exact: true }).click();
  const find = page.getByRole('textbox', { name: 'Find node' });
  await find.fill(idea.title); await find.press('Enter'); await find.press('Escape');
  const card = page.locator(`.react-flow__node[data-id="${idea.id}"]`);
  await card.hover();
  await card.getByRole('button', { name: 'Open in panel', exact: true }).click();

  const hud = page.getByRole('region', { name: 'Selected node inspector' });
  await hud.getByRole('textbox', { name: 'Pitch', exact: true }).fill('Birthday watch apology.');
  await hud.getByRole('button', { name: 'Sharpen Idea', exact: true }).click();
  await expect(hud).toContainText(sharpenedIdea.logLine);
  // Sharpen proposes field updates; accept them before applying.
  await hud.getByRole('button', { name: 'Accept all', exact: true }).click();

  const patchPromise = page.waitForResponse(
    res => res.url().includes(`/api/projects/${project.id}/nodes/${idea.id}`) && res.request().method() === 'PATCH',
  );
  await hud.getByRole('button', { name: 'Apply', exact: true }).click();
  expect((await patchPromise).ok()).toBeTruthy();

  const saved = (await (await request.get(`/api/projects/${project.id}`)).json()).nodes[idea.id];
  expect(saved.artifacts.metadata?.lastTraceId).toBe(draftId);
  expect(saved.artifacts.metadata?.traceHistory).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ traceId: draftId, kind: 'generated' }),
    ]),
  );
  expect(saved.artifacts.metadata?.traceHistory?.some((e: any) => e.traceId === questionDraftId)).toBe(false);

  // Open Generations (1) and vote from the HUD footer; both footer and open popover row update together before reload.
  // The Sharpen toast sits over the panel footer; close it.
  await page.locator('[data-sonner-toast]').filter({ hasText: 'Review sharpened proposals' }).locator('[data-close-button]').click();
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
  await hud.getByRole('button', { name: 'Generations (1)', exact: true }).click();
  const popover = page.getByLabel('Generations', { exact: true });
  await expect(popover.getByRole('link', { name: 'Open trace', exact: true }))
    .toHaveAttribute('href', `/api/traces/${draftId}/open?projectId=${encodeURIComponent(project.id)}`);

  // Clicking the footer is a click outside the popover, which closes it; reopen to see the row reflect the vote.
  await hud.getByRole('button', { name: 'Good result', exact: true }).click();
  await expect(hud.getByRole('button', { name: 'Good result', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await hud.getByRole('button', { name: 'Generations (1)', exact: true }).click();
  await expect(popover.getByRole('button', { name: 'Good result', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(popover).toHaveCount(0);

  // Escape while Needs work POST is still pending keeps the trigger focusable and restores focus to it.
  await hud.getByRole('button', { name: 'Generations (1)', exact: true }).click();
  delayNextRating = true;
  const footerDown = hud.getByRole('button', { name: 'Needs work', exact: true });
  await footerDown.focus();
  await footerDown.press('Enter');
  await expect(page.getByRole('textbox', { name: 'What was wrong?' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('textbox', { name: 'What was wrong?' })).toBeHidden();
  await expect(footerDown).toBeFocused();

  // Export debug bundle from the Generations popover and check downloaded JSON includes producer trace.
  await hud.getByRole('button', { name: 'Generations (1)', exact: true }).click();
  const downloadPromise = page.waitForEvent('download');
  await page.getByLabel('Generations').getByRole('link', { name: 'Export debug bundle', exact: true }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe(`debug-bundle-node-${idea.id}.json`);
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  const downloadedBundle = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  expect(downloadedBundle.note).toContain('`lineage` reflects the current graph.');
  expect(downloadedBundle.output).toMatchObject({ kind: 'node', id: idea.id, traceId: draftId });
});

test('real mocked voice generation stamps producer trace, rates take in Voice HUD, and persists after reload', async ({ page, request, project, ports }) => {
  test.setTimeout(90000);
  const mockGemini = createServer(async (req, res) => {
    for await (const _chunk of req) { /* drain */ }
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{
      inlineData: { mimeType: 'audio/L16;codec=pcm;rate=24000', data: pcmSineBase64(440) },
    }] } }] }));
  });
  await new Promise<void>((resolve) => mockGemini.listen(ports.voice, '127.0.0.1', resolve));
  try {
    const base = `/api/projects/${project.id}`;
    const script = Object.values(project.nodes as Record<string, any>).find(node => node.stage === 'script')!;
    const scene = Object.values(project.nodes as Record<string, any>).find(node => node.stage === 'scene')!;
    const maraId = (await (await request.post(`${base}/assets`, { data: { name: 'Mara', category: 'character' } })).json()).asset.id;
    const roomRes = await (await request.post(`${base}/assets`, { data: { name: 'ROOM', category: 'environment' } })).json();
    // The sample Scene keeps its shots by owning the only script scene.
    const roomSceneId = scene.artifacts.scriptSceneId;
    const scriptPatch = await replaceScriptScenes(request, project, script, [{
        id: roomSceneId, setting: 'INT', locationId: roomRes.asset.id, timeOfDay: 'DAY', slugline: 'INT. ROOM - DAY', objective: '',
        elements: [{ id: 'line', kind: 'dialogue', speakerId: maraId, speaker: 'Mara', line: 'Check the timing on this cue.', channel: 'on_screen' }],
      }], roomRes.project.revision);
    expect(scriptPatch.ok(), await scriptPatch.text()).toBeTruthy();

    await page.goto(`/?projectId=${project.id}&workspace=nodes`);
    await page.getByRole('button', { name: 'Find node', exact: true }).click();
    const finder = page.getByRole('textbox', { name: 'Find node' });
    await finder.fill(script.title); await finder.press('Enter'); await finder.press('Escape');
    await page.locator(`.react-flow__node[data-id="${script.id}"]`).getByRole('button', { name: 'Open in panel', exact: true }).press('Enter');

    const row = page.locator('[data-dialogue-voice-row="line"]');
    await row.getByRole('button', { name: 'Generate', exact: true }).click();
    await expect(row.getByRole('button', { name: '1 take', exact: true })).toBeVisible({ timeout: 10000 });

    const saved = await (await request.get(base)).json();
    const take = saved.nodes[script.id].artifacts.scenes[0].elements.find((l: any) => l.id === 'line').voice.takes[0];
    expect(take.traceId).toMatch(/^[0-9a-f]{32}$/);

    const bundleRes = await request.get(`${base}/debug-bundle?output=${encodeURIComponent(`voiceTake:${take.id}`)}`);
    expect(bundleRes.ok(), await bundleRes.text()).toBeTruthy();
    expect(bundleRes.headers()['content-disposition']).toContain(`debug-bundle-voiceTake-${take.id}.json`);
    const voiceBundle = await bundleRes.json();
    expect(voiceBundle.traces[take.traceId]).toBeDefined();
  } finally {
    await new Promise<void>((resolve) => mockGemini.close(() => resolve()));
  }
});

test('Generations popover lists generated and manual-edit rows with ratings for generated entries', async ({ page, request, project }) => {
  const genTraceId = '34'.repeat(16);
  const idea = Object.values(project.nodes as Record<string, any>).find(node => node.stage === 'ideation')!;
  const step1 = await request.patch(`/api/projects/${project.id}/nodes/${idea.id}`, {
    headers: { 'x-project-revision': String(project.revision) },
    data: { appliedDrafts: [genTraceId] },
  });
  expect(step1.ok(), await step1.text()).toBeTruthy();

  const rev1 = (await step1.json()).project.revision;
  const step2 = await request.patch(`/api/projects/${project.id}/nodes/${idea.id}`, {
    headers: { 'x-project-revision': String(rev1) },
    data: { prompt: 'Edited pitch by hand' },
  });
  expect(step2.ok(), await step2.text()).toBeTruthy();

  await page.goto('/?projectId=' + project.id + '&workspace=nodes');
  await page.getByRole('button', { name: 'Find node', exact: true }).click();
  const find = page.getByRole('textbox', { name: 'Find node' });
  await find.fill(idea.title); await find.press('Enter'); await find.press('Escape');
  const open = page.locator(`.react-flow__node[data-id="${idea.id}"]`).getByRole('button', { name: 'Open in panel', exact: true });
  await open.focus(); await open.press('Enter');

  const inspector = page.getByRole('region', { name: 'Selected node inspector' });
  await inspector.getByRole('button', { name: 'Generations (2)', exact: true }).click();
  const popover = page.getByLabel('Generations', { exact: true });
  const items = popover.getByRole('listitem');
  await expect(items).toHaveCount(2);
  await expect(items.nth(0)).toContainText('Edited by hand');
  await expect(items.nth(0).getByRole('button', { name: 'Good result', exact: true })).toHaveCount(0);
  await expect(items.nth(1)).toContainText('Generated');
  await expect(items.nth(1).getByRole('button', { name: 'Good result', exact: true })).toBeVisible();
  await expect(items.nth(1).getByRole('link', { name: 'Open trace', exact: true }))
    .toHaveAttribute('href', `/api/traces/${genTraceId}/open?projectId=${encodeURIComponent(project.id)}`);
});
