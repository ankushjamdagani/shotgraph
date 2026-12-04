import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { test, expect, createShotFromPanel } from './fixtures';

test('creates an image, reuses it for a video take, and recovers a queued job', async ({ request, scratch, page }) => {
  const pngPath = join(scratch, 'reference.png');
  const mp4Path = join(scratch, 'video.mp4');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=blue:s=160x90:d=1', '-frames:v', '1', '-threads', '1', pngPath]);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=blue:s=160x90:r=30:d=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', mp4Path]);
  const [image, video] = await Promise.all([readFile(pngPath), readFile(mp4Path)]);
  const jobs = new Map<string, { kind: 'image' | 'video'; polls: number }>();
  const uploaded = 'shotgraph-reference.png';
  let uploads = 0;
  let usedReference = false;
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
      if (kind === 'video') usedReference = body.prompt.load.inputs.image === uploaded;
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
      if (!job || (job.kind === 'video' && job.polls++ === 0)) return json({});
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
    provider.listen(3198, '127.0.0.1', resolve);
  });
  let projectId: string | undefined;
  try {
    await page.goto('/');
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('menuitem', { name: 'AI Providers' }).click();
    const providers = page.getByRole('dialog', { name: 'AI Providers' });
    await expect(providers.getByLabel('Local server URL')).toHaveValue('http://127.0.0.1:3198');
    await providers.getByRole('button', { name: 'Check connection' }).click();
    await expect(providers.getByRole('list', { name: 'ComfyUI setup progress' }).locator('[aria-current=step]')).toContainText('Workflows');
    await providers.getByRole('button', { name: 'Close dialog' }).click();

    const created = await request.post('/api/projects/create', { data: { name: 'Comfy generation QA', path: scratch, emptyDAG: true } });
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
    const sceneNode = await add('scene', 'Bridge', script.id);
    const shot = await createShotFromPanel(request, api, sceneNode.id, 'Cross the bridge');
    const configure = async (kind: 'image' | 'video') => {
      const configuration = {
        name: kind === 'image' ? 'Image fixture' : 'Video fixture', kind,
        workflow: {
          text: { class_type: 'Prompt', inputs: { text: '', seed: 0 } },
          save: { class_type: kind === 'image' ? 'SaveImage' : 'SaveVideo', inputs: {} },
          ...(kind === 'video' ? { load: { class_type: 'LoadImage', inputs: { image: '' } } } : {}),
        },
        prompt: { nodeId: 'text', input: 'text' },
        seed: { nodeId: 'text', input: 'seed' },
        reference: kind === 'video' ? { nodeId: 'load', input: 'image' } : undefined,
        outputNodeId: 'save',
      };
      if (kind === 'video') {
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
    const attach = async (id: string) => {
      const response = await request.post(`${api}/comfy/jobs/${id}/attach`, { data: {} });
      expect(response.ok(), await response.text()).toBeTruthy();
      return (await response.json()).node;
    };
    const imageJob = await start({ nodeId: sceneNode.id, workflowId: await configure('image'), prompt: 'Blue bridge' });
    const reference = await attach(imageJob.id);
    expect(reference.artifacts.mediaUrl).toMatch(/\.png$/);
    const videoWorkflow = await configure('video');
    await page.goto(`/?projectId=${projectId}`);
    const shotCard = page.locator(`.react-flow__node[data-id="${shot.id}"]`);
    await shotCard.getByRole('button', { name: 'Open HUD', exact: true }).press('Enter');
    const hud = page.getByRole('region', { name: 'Selected node inspector' });
    await hud.getByRole('button', { name: 'Video takes (0)' }).click();
    await hud.getByText('Generate video with ComfyUI', { exact: true }).click();
    await hud.getByRole('combobox', { name: 'ComfyUI workflow' }).click();
    await page.getByRole('option', { name: 'Video fixture' }).click();
    await expect.poll(async () => (await (await request.get(api)).json()).nodes[shot.id].comfyWorkflowId).toBe(videoWorkflow);
    const input = { nodeId: shot.id, workflowId: videoWorkflow, prompt: 'Camera moves forward', reference: reference.artifacts.mediaUrl };
    const take = await start(input);
    const queued = await (await request.get(`${api}/comfy/jobs/${take.id}`)).json();
    expect(queued.job.phase).toBe('queued');
    const recovered = await (await request.get(`${api}/comfy/nodes/${shot.id}/latest`)).json();
    expect(recovered.job.id).toBe(take.id);
    const saved = await attach(take.id);
    expect(saved.shotId).toBe(shot.id);
    expect(saved.artifacts.metadata.durationSec).toBe(2);
    expect(saved.artifacts.metadata.reference).toBe(reference.artifacts.mediaUrl);
    expect((await start(input)).id).toBe(take.id);
    expect(jobs.size).toBe(2);
    expect(uploads).toBe(1);
    expect(usedReference).toBeTruthy();

    const current = await (await request.get(api)).json();
    const select = await request.post(`${api}/nodes/${saved.id}/use-in-video`, {
      data: { revision: current.revision, videoId: current.activeWorkingCutId },
    });
    expect(select.ok(), await select.text()).toBeTruthy();
    await page.goto(`/?projectId=${projectId}`);
    await expect.poll(() => page.frameLocator('iframe[title="Timeline composition preview"]').locator('video').evaluate((element: HTMLVideoElement) => element.videoWidth)).toBe(160);
  } finally {
    if (projectId) await request.post(`/api/projects/${projectId}/remove`, { data: { moveToTrash: false } });
    provider.closeAllConnections();
    await new Promise<void>((resolve) => provider.close(() => resolve()));
  }
});
