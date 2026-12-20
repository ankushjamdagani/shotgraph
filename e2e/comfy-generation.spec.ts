import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { test, expect, createShotFromPanel, PNG_1X1 } from './fixtures';

test('creates an image, reuses it for a video take, and recovers a queued job', async ({ request, scratch, page, ports }) => {
  const pngPath = join(scratch, 'reference.png');
  const mp4Path = join(scratch, 'video.mp4');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=blue:s=160x90:d=1', '-frames:v', '1', '-threads', '1', pngPath]);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=blue:s=160x90:r=30:d=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', mp4Path]);
  const [image, video] = await Promise.all([readFile(pngPath), readFile(mp4Path)]);
  const jobs = new Map<string, { kind: 'image' | 'video'; polls: number }>();
  const uploaded = 'shotgraph-reference.png';
  let uploads = 0;
  let usedReference = false;
  let completeVideo = false;
  const provider = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const json = (value: unknown) => {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(value));
    };
    if (url.pathname === '/object_info') return json({ Prompt: {}, SaveImage: {}, SaveVideo: {}, LoadImage: {} });
    if (url.pathname === '/upload/image') {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk);
      if (!Buffer.concat(chunks).includes(image)) {
        res.statusCode = 400;
        return json({ error: 'Expected the saved image bytes' });
      }
      uploads += 1;
      return json({ name: uploaded, subfolder: '', type: 'input' });
    }
    if (url.pathname === '/prompt') {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = JSON.parse(Buffer.concat(chunks).toString());
      const kind = body.prompt.save.class_type === 'SaveVideo' ? 'video' : 'image';
      if (kind === 'video' && body.prompt.load) usedReference = body.prompt.load.inputs.image === uploaded;
      const id = randomUUID();
      jobs.set(id, { kind, polls: 0 });
      return json({ prompt_id: id });
    }
    if (url.pathname === '/queue') {
      return json({ queue_running: [], queue_pending: [...jobs.keys()].map(id => [0, id]) });
    }
    if (url.pathname.startsWith('/history/')) {
      const id = url.pathname.split('/').at(-1)!;
      const job = jobs.get(id);
      if (!job || (job.kind === 'video' && !completeVideo)) return json({});
      const file = job.kind === 'image' ? 'reference.png' : 'take.mp4';
      return json({ [id]: { status: { status_str: 'success', completed: true },
        outputs: { save: { [job.kind === 'image' ? 'images' : 'gifs']: [{ filename: file, subfolder: '', type: 'output' }] } } } });
    }
    if (url.pathname === '/view') return res.end(url.searchParams.get('filename') === 'reference.png' ? image : video);
    res.statusCode = 404;
    return json({ error: 'Unexpected provider request' });
  });

  await new Promise<void>((resolve, reject) => {
    provider.once('error', reject);
    provider.listen(ports.comfy, '127.0.0.1', resolve);
  });
  let projectId: string | undefined;
  try {
    await page.goto('/');
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('menuitem', { name: 'AI Providers' }).click();
    const providers = page.getByRole('dialog', { name: 'AI Providers' });
    await expect(providers.getByLabel('Local server URL')).toHaveValue(`http://127.0.0.1:${ports.comfy}`);
    await providers.getByRole('button', { name: 'Check connection' }).click();
    await expect(providers.getByRole('list', { name: 'ComfyUI setup progress' }).locator('[aria-current=step]')).toContainText('Workflows');
    await providers.getByRole('button', { name: 'Close dialog' }).click();

    const created = await request.post('/api/projects/create', { data: { basePresetId: 'naturalist_doc', name: 'Comfy generation QA', path: scratch, emptyDAG: true } });
    expect(created.ok(), await created.text()).toBeTruthy();
    projectId = (await created.json()).project.id;
    const api = `/api/projects/${projectId}`;
    const add = async (stage: string, title: string, parentId?: string) => {
      const response = await request.post(api + '/nodes', { data: { stage, title, parentId, prompt: title } });
      expect(response.ok(), await response.text()).toBeTruthy();
      return (await response.json()).node;
    };
    const idea = await add('ideation', 'A bridge crossing');
    const story = await add('story', 'The crossing', idea.id);
    const script = await add('script', 'Screenplay', story.id);
    const eliId = (await (await request.post(`${api}/assets`, { data: { name: 'Eli', category: 'character' } })).json()).asset.id;
    const bridgeId = (await (await request.post(`${api}/assets`, { data: { name: 'BRIDGE', category: 'environment' } })).json()).asset.id;
    const screenplay = await request.patch(`${api}/nodes/${script.id}`, { data: { artifacts: {
      ...script.artifacts,
      scenes: [{
        id: 'bridge', setting: 'EXT', locationId: bridgeId, timeOfDay: 'DAY', slugline: 'EXT. BRIDGE - DAY', objective: 'Reach the far side.',
        elements: [
          { id: 'wait', kind: 'silence', beatNote: 'Hold for a breath.' },
          { id: 'line', kind: 'dialogue', speakerId: eliId, speaker: 'Eli', line: 'We made it.' },
        ],
      }],
    } } });
    expect(screenplay.ok(), await screenplay.text()).toBeTruthy();
    const sceneNode = Object.values((await screenplay.json()).project.nodes).find((node: any) =>
      node.stage === 'scene' && node.artifacts.scriptSceneId === 'bridge') as any;
    expect(sceneNode).toBeTruthy();
    const shot = await createShotFromPanel(request, api, sceneNode.id, 'Cross the bridge');
    const configure = async (kind: 'image' | 'video', useReference = kind === 'video') => {
      const configuration = {
        name: kind === 'image' ? 'Image fixture' : useReference ? 'Video fixture' : 'Text video fixture', kind,
        workflow: {
          text: { class_type: 'Prompt', inputs: { text: '', seed: 0 } },
          save: { class_type: kind === 'image' ? 'SaveImage' : 'SaveVideo', inputs: {} },
          ...(useReference ? { load: { class_type: 'LoadImage', inputs: { image: '' } } } : {}),
        },
        prompt: { nodeId: 'text', input: 'text' },
        seed: { nodeId: 'text', input: 'seed' },
        reference: useReference ? { nodeId: 'load', input: 'image' } : undefined,
        outputNodeId: 'save',
      };
      if (kind === 'video' && useReference) {
        await page.goto(`/?projectId=${projectId}`);
        await page.getByRole('button', { name: 'Settings', exact: true }).click();
        const settings = page.getByRole('dialog', { name: 'Project Settings' });
        await settings.getByRole('button', { name: 'AI Providers', exact: true }).click();
        const connect = settings.getByRole('button', { name: 'Check connection' });
        const importInput = settings.getByLabel('Import workflow');
        await expect(connect.or(importInput).first()).toBeVisible();
        if (await connect.isVisible()) await connect.click();
        const saved = page.waitForResponse(response => response.url().endsWith('/comfy/workflows') && response.request().method() === 'POST');
        await importInput.setInputFiles({
          name: 'workflow.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(configuration)),
        });
        const response = await saved;
        expect(response.ok(), await response.text()).toBeTruthy();
        await expect(settings.getByText('Video fixture is ready', { exact: false })).toBeVisible();
        return (await response.json()).workflow.id as string;
      }
      const response = await request.post(api + '/comfy/workflows', { data: configuration });
      expect(response.ok(), await response.text()).toBeTruthy();
      return (await response.json()).workflow.id as string;
    };
    const start = async (data: object) => {
      const response = await request.post(api + '/comfy/jobs', { data });
      expect(response.ok(), await response.text()).toBeTruthy();
      return (await response.json()).job;
    };
    const attach = async (id: string, provider = 'comfy') => {
      const response = await request.post(`${api}/${provider}/jobs/${id}/attach`, { data: {} });
      expect(response.ok(), await response.text()).toBeTruthy();
      return (await response.json()).node;
    };
    const imageJob = await start({ nodeId: sceneNode.id, workflowId: await configure('image'), prompt: 'Blue bridge' });
    const reference = await attach(imageJob.id);
    expect(reference.artifacts.mediaUrl).toMatch(/\.png$/);
    const videoWorkflow = await configure('video');
    await page.goto(`/?projectId=${projectId}`);
    const shotCard = page.locator(`.react-flow__node[data-id="${shot.id}"]`);
    await shotCard.getByRole('button', { name: 'Open in panel', exact: true }).press('Enter');
    const hud = page.getByRole('region', { name: 'Selected node inspector' });
    // One unified Shot workspace, no tabs: Takes, Direction, Visual inputs, Generation settings.
    await expect(hud.getByRole('tablist')).toHaveCount(0);
    for (const section of ['Takes', 'Direction', 'Visual inputs', 'Generation settings']) await expect(hud.getByRole('region', { name: section, exact: true })).toBeVisible();
    await expect(hud.getByRole('link', { name: 'Camera' })).toHaveCount(0);
    await expect(hud.getByRole('link', { name: 'Lighting' })).toHaveCount(0);
    await expect(hud.getByRole('button', { name: 'Camera' })).toHaveCount(0);
    await expect(hud.getByRole('button', { name: 'Lighting' })).toHaveCount(0);
    await expect(shotCard.getByRole('button', { name: 'Next: Generate keyframe' })).toBeVisible();
    await expect(hud.getByRole('status', { name: 'Rehearsal' })).toContainText('Rehearsal approved');
    await expect(hud.getByRole('combobox', { name: 'Creation method', exact: true })).toHaveValue('ai');
    const visualInputsToggle = hud.getByRole('button', { name: 'Visual inputs', exact: true });
    await expect(visualInputsToggle).toHaveAttribute('aria-expanded', 'false');
    await expect(hud.getByRole('button', { name: 'Start frame', exact: true })).toBeHidden();
    await visualInputsToggle.click();
    await expect(visualInputsToggle).toHaveAttribute('aria-expanded', 'true');
    await expect(hud.getByRole('button', { name: 'Start frame', exact: true })).toBeVisible();
    await expect(hud.getByRole('button', { name: 'Create start frame', exact: true })).toBeVisible();

    // Video generation needs approved keyframes: import a start frame and approve it so Generate video is active.
    const imported = await request.post(`${api}/nodes/${shot.id}/keyframes/import`, {
      multipart: { which: 'start', file: { name: 'start.png', mimeType: 'image/png', buffer: Buffer.from(PNG_1X1, 'base64') } },
    });
    expect(imported.ok(), await imported.text()).toBeTruthy();
    const approvedKeys = await request.post(`${api}/nodes/${shot.id}/keyframe-approval`, {
      data: { approved: true, startFrameId: (await imported.json()).frame.id, acknowledgeStyleConflict: true },
    });
    expect(approvedKeys.ok(), await approvedKeys.text()).toBeTruthy();
    await page.goto(`/?projectId=${projectId}`);
    await shotCard.getByRole('button', { name: 'Open in panel', exact: true }).press('Enter');

    const newVariation = hud.getByRole('button', { name: 'New variation', exact: true });
    if (await newVariation.count()) await newVariation.click();
    await expect(hud.getByRole('combobox', { name: 'Creation method', exact: true })).toHaveValue('ai');
    await hud.getByRole('button', { name: 'Choose model for Generate video' }).click();
    await page.getByRole('menuitem', { name: /Video fixture/ }).click();
    await expect.poll(async () => (await (await request.get(api)).json()).aiActionModels?.['take.generate']).toBe(`workflow:${videoWorkflow}`);
    const settings = hud.getByRole('region', { name: 'Generation settings', exact: true });
    await settings.getByText('Generation settings', { exact: true }).click();
    await expect(settings.getByLabel('Reference image')).toBeVisible();

    const brief = hud.getByRole('group', { name: 'Shot prompt' });
    await expect(brief.getByTestId('prompt-source')).toHaveText('Auto · from shot plan');
    await brief.getByRole('textbox', { name: 'What happens in this shot' }).fill('Camera follows the lead across the bridge.');
    await expect(brief.getByTestId('prompt-source')).toHaveText('Edited');
    await expect(hud.getByRole('button', { name: 'Generate video', exact: true })).toBeDisabled();
    await brief.getByText(/Dialogue and cues timed into this shot/).click();
    await brief.getByRole('checkbox', { name: /We made it/ }).check();
    await brief.getByRole('checkbox', { name: /Hold for a breath/ }).check();
    await brief.getByRole('button', { name: 'Save prompt' }).click();
    await expect(brief.getByRole('button', { name: 'Save prompt' })).toHaveCount(0);
    expect((await (await request.get(api)).json()).nodes[shot.id].prompt).toBe('Camera follows the lead across the bridge.');
    const input = { nodeId: shot.id, workflowId: videoWorkflow, prompt: 'Camera moves forward', reference: reference.artifacts.mediaUrl };
    const videoRequest = { nodeId: shot.id, modelId: videoWorkflow, prompt: input.prompt, reference: input.reference };
    const review = await request.post(`${api}/shot-video/comfyui/review`, { data: videoRequest });
    expect(review.ok(), await review.text()).toBeTruthy();
    const { review: reviewed } = await review.json();
    expect(reviewed.prompt).toContain('Reach the far side.');
    expect(reviewed.prompt).toContain('We made it.');
    expect(reviewed.prompt.indexOf('Hold for a breath.')).toBeLessThan(reviewed.prompt.indexOf('We made it.'));
    const reviewId = reviewed.reviewId;
    const changed = await request.post(`${api}/shot-video/comfyui/generate`, { data: { ...videoRequest, reviewId, prompt: 'Changed after review' } });
    expect(changed.status()).toBe(409);
    const generated = await request.post(`${api}/shot-video/comfyui/generate`, { data: { ...videoRequest, reviewId } });
    expect(generated.ok(), await generated.text()).toBeTruthy();
    const take = (await generated.json()).job;
    const queued = await (await request.get(`${api}/shot-video/comfyui/jobs/${take.id}`)).json();
    expect(queued.job.phase).toBe('queued');
    const recovered = await (await request.get(`${api}/shot-video/comfyui/nodes/${shot.id}/latest`)).json();
    expect(recovered.job.id).toBe(take.id);
    completeVideo = true;
    const saved = await attach(take.id, 'shot-video/comfyui');
    expect((await attach(take.id, 'shot-video/comfyui')).id).toBe(saved.id);
    expect(saved.shotId).toBe(shot.id);
    expect(saved.artifacts.metadata.durationSec).toBe(2);
    expect(saved.artifacts.metadata.reference).toBe(reference.artifacts.mediaUrl);
    expect(saved.artifacts.metadata.generationProvider).toBe('comfyui');
    expect(saved.artifacts.metadata.shotBrief.rehearsal.id).toBe(shot.sourceRehearsal.id);
    const retry = await request.post(`${api}/shot-video/comfyui/generate`, { data: { ...videoRequest, reviewId } });
    expect(retry.ok(), await retry.text()).toBeTruthy();
    expect((await retry.json()).job.id).toBe(take.id);
    expect(jobs.size).toBe(2);
    expect(uploads).toBe(1);
    expect(usedReference).toBeTruthy();

    const textModelId = await configure('video', false);
    const textReview = await request.post(`${api}/shot-video/comfyui/review`, {
      data: { ...videoRequest, modelId: textModelId },
    });
    expect(textReview.ok(), await textReview.text()).toBeTruthy();
    expect((await textReview.json()).review.reference).toBeUndefined();
    expect(uploads).toBe(1);

    const current = await (await request.get(api)).json();
    const select = await request.post(`${api}/nodes/${saved.id}/use-in-video`, {
      data: { revision: current.revision, videoId: current.activeWorkingCutId },
    });
    expect(select.ok(), await select.text()).toBeTruthy();
    const { project: placed } = await select.json();
    const placements = placed.timelines[placed.activeWorkingCutId].sequence.filter((clip: { shotId?: string }) => clip.shotId === shot.id);
    expect(placements).toHaveLength(1);
    expect(placements[0].sourceId).toBe(saved.id);
    await page.goto(`/?projectId=${projectId}`);
    await expect.poll(() => page.frameLocator('iframe[title="Timeline composition preview"]').locator('video').evaluate((element: HTMLVideoElement) => element.videoWidth)).toBe(160);

    await page.locator(`.react-flow__node[data-id="${shot.id}"]`).getByRole('button', { name: 'Open in panel', exact: true }).press('Enter');
    const takes = hud.getByRole('region', { name: 'Takes', exact: true });
    await expect(takes.locator(`video[aria-label="${saved.title}"]`)).toBeVisible();
    await expect(takes.getByText('In cut', { exact: true })).toBeVisible();
    const newVariationAfterSave = hud.getByRole('button', { name: 'New variation', exact: true });
    if (await newVariationAfterSave.count()) await newVariationAfterSave.click();
    await expect(hud.getByRole('combobox', { name: 'Creation method', exact: true })).toHaveValue('ai');
    await expect(hud.getByRole('button', { name: /^Generate video/ })).toBeVisible();

    const planId = shot.artifacts.metadata.planId;
    const beforeRetime = await (await request.get(api)).json();
    const changedPrevis = await request.patch(`${api}/nodes/${shot.parentId}/shots/${planId}`, {
      data: { revision: beforeRetime.revision, plannedDurationSec: shot.sourceRehearsal.durationSec + 1 },
    });
    expect(changedPrevis.ok(), await changedPrevis.text()).toBeTruthy();
    const stalePrevis = await request.post(`${api}/shot-video/comfyui/review`, { data: videoRequest });
    expect(stalePrevis.status(), await stalePrevis.text()).toBe(409);
    const approved = await request.post(`${api}/nodes/${shot.parentId}/shots/${planId}/approve`);
    expect(approved.ok(), await approved.text()).toBeTruthy();
    const newRehearsal = (await approved.json()).project.nodes[shot.parentId].previsShots[planId].approvedRehearsal;
    const unlinked = await request.post(`${api}/shot-video/comfyui/review`, { data: videoRequest });
    expect(unlinked.status()).toBe(409);
    const linked = await request.post(`${api}/nodes/${shot.id}/pull-rehearsal`, { data: { rehearsalId: newRehearsal.id } });
    expect(linked.ok(), await linked.text()).toBeTruthy();
    // Keyframes were approved against the old rehearsal: they need approving again first.
    const staleKeys = await request.post(`${api}/shot-video/comfyui/review`, { data: videoRequest });
    expect(staleKeys.status(), await staleKeys.text()).toBe(409);
    const reapproved = await request.post(`${api}/nodes/${shot.id}/keyframe-approval`, {
      data: { approved: true, startFrameId: (await imported.json()).frame.id, acknowledgeStyleConflict: true },
    });
    expect(reapproved.ok(), await reapproved.text()).toBeTruthy();
    const freshReview = await request.post(`${api}/shot-video/comfyui/review`, { data: videoRequest });
    expect(freshReview.ok(), await freshReview.text()).toBeTruthy();
    expect((await freshReview.json()).review.reviewId).not.toBe(reviewId);
  } finally {
    if (projectId) await request.post(`/api/projects/${projectId}/remove`, { data: { moveToTrash: false } });
    provider.closeAllConnections();
    await new Promise<void>((resolve) => provider.close(() => resolve()));
  }
});
