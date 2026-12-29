import { cameraOf } from './cameras';
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { openShot } from './steps';
import { test, expect, createShotFromPanel } from './fixtures';

test('sends end frame and move clips to ComfyUI, and warns when a workflow has no move clip input', async ({ request, scratch, page, ports }) => {
  // Four different pictures, so an upload that lands in the wrong input is caught.
  const picture = (color: string, ext: 'png' | 'jpg') => execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `color=c=${color}:s=160x90`,
    '-frames:v', '1', '-f', 'image2pipe', '-c:v', ext === 'png' ? 'png' : 'mjpeg', 'pipe:1']);
  const sha = (buf: Buffer) => createHash('sha256').update(buf).digest('hex');

  const uploads = new Map<string, string>();
  let submittedPrompt: Record<string, { inputs: Record<string, unknown> }> | undefined;

  const provider = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const json = (value: unknown) => {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(value));
    };
    if (url.pathname === '/object_info') return json({ Prompt: {}, LoadImage: {}, LoadVideo: {}, SaveVideo: {} });
    if (url.pathname === '/upload/image') {
      const contentType = req.headers['content-type'] ?? '';
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const raw = Buffer.concat(chunks);
      const parsed = await new Response(raw, { headers: { 'content-type': contentType } }).formData();
      const file = parsed.get('image') as File;
      const name = `uploaded-${uploads.size + 1}-${file.name}`;
      uploads.set(name, sha(Buffer.from(await file.arrayBuffer())));
      return json({ name, subfolder: '', type: 'input' });
    }
    if (url.pathname === '/prompt') {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      submittedPrompt = JSON.parse(Buffer.concat(chunks).toString()).prompt;
      return json({ prompt_id: randomUUID() });
    }
    if (url.pathname === '/queue') return json({ queue_running: [], queue_pending: [] });
    if (url.pathname.startsWith('/history/')) return json({});
    res.statusCode = 404;
    return json({ error: 'Unexpected provider request' });
  });

  await new Promise<void>((resolve, reject) => {
    provider.once('error', reject);
    provider.listen(ports.comfy, '127.0.0.1', resolve);
  });

  let projectId: string | undefined;
  try {
    const created = await request.post('/api/projects/create', { data: { basePresetId: 'naturalist_doc', name: 'Comfy move clip QA', path: scratch, emptyDAG: true } });
    expect(created.ok(), await created.text()).toBeTruthy();
    projectId = (await created.json()).project.id;
    const api = `/api/projects/${projectId}`;

    const idea = (await (await request.post(`${api}/nodes`, { data: { stage: 'ideation', title: 'Move clip idea', prompt: 'Move clip idea' } })).json()).node;
    const story = (await (await request.post(`${api}/nodes`, { data: { stage: 'story', title: 'Move clip story', parentId: idea.id, prompt: 'Move clip story' } })).json()).node;
    const script = (await (await request.post(`${api}/nodes`, { data: { stage: 'script', title: 'Screenplay', parentId: story.id, prompt: 'Screenplay' } })).json()).node;
    const streetId = (await (await request.post(`${api}/assets`, { data: { name: 'STREET', category: 'environment' } })).json()).asset.id;
    const screenplay = await request.patch(`${api}/nodes/${script.id}`, {
      data: {
        artifacts: {
          ...script.artifacts,
          scenes: [{ id: 'sc_1', setting: 'EXT', locationId: streetId, timeOfDay: 'DAY', slugline: 'EXT. STREET - DAY', objective: 'Walk across.', elements: [{ id: 'el_1', kind: 'action', description: 'Walk across.' }] }],
        },
      },
    });
    expect(screenplay.ok(), await screenplay.text()).toBeTruthy();
    const sceneNode = Object.values((await screenplay.json()).project.nodes).find((n: any) => n.stage === 'scene' && n.artifacts.scriptSceneId === 'sc_1') as any;
    const shot = await createShotFromPanel(request, api, sceneNode.id, 'Walk across');

    for (const [which, color] of [['start', 'red'], ['end', 'green']]) {
      const imported = await request.post(`${api}/nodes/${shot.id}/keyframes/import`, { data: { which, base64: `data:image/png;base64,${picture(color, 'png').toString('base64')}` } });
      expect(imported.ok(), await imported.text()).toBeTruthy();
    }
    const readProject = async () => (await (await request.get(api)).json());
    const imports = (await readProject()).nodes[shot.id].keyframes.takes;
    const startFrameId = imports.find((take: any) => take.which === 'start').id;
    const endFrameId = imports.find((take: any) => take.which === 'end').id;
    const approval = await request.post(`${api}/nodes/${shot.id}/keyframe-approval`, { data: { approved: true, startFrameId, endFrameId } });
    expect(approval.ok(), await approval.text()).toBeTruthy();

    // The page's own capture steps, with drawn frames replaced by flat ones.
    const planId = Object.keys((await readProject()).nodes[shot.parentId].previsShots)[0];
    const rehearsalId = cameraOf((await readProject()).nodes[shot.parentId].previsShots[planId]).approvedRehearsal.id;
    const clipsApi = `${api}/nodes/${shot.parentId}/shots/${planId}/move-clips`;
    const capture = { rehearsalId, captureId: 'capture-e2e-1' };
    for (const [variant, color] of [['standIns', 'blue'], ['clean', 'yellow']]) {
      const frames = Array.from({ length: 12 }, () => picture(color, 'jpg').toString('base64'));
      const sent = await request.post(`${clipsApi}/frames`, { data: { ...capture, variant, from: 0, frames } });
      expect(sent.ok(), await sent.text()).toBeTruthy();
    }
    const encoded = await request.post(`${clipsApi}/encode`, { data: { ...capture, fps: 24, count: 12 } });
    expect(encoded.ok(), await encoded.text()).toBeTruthy();
    const attached = await request.post(`${clipsApi}/attach`, { data: { ...capture, clips: (await encoded.json()).clips } });
    expect(attached.ok(), await attached.text()).toBeTruthy();

    const ready = await readProject();
    const { keyframes, sourceRehearsal } = ready.nodes[shot.id];
    const onDisk = async (url: string) => sha(await readFile(join(ready.projectRoot, url)));
    const frameUrl = (id: string) => keyframes.takes.find((take: any) => take.id === id).mediaUrl;
    const expected = {
      start: await onDisk(frameUrl(startFrameId)), end: await onDisk(frameUrl(endFrameId)),
      motion: await onDisk(sourceRehearsal.clips.standInsUrl), clean: await onDisk(sourceRehearsal.clips.cleanUrl),
    };
    expect(new Set(Object.values(expected)).size).toBe(4);

    const mappedWorkflowRes = await request.post(`${api}/comfy/workflows`, {
      data: {
        name: 'Mapped Move Video',
        kind: 'video',
        workflow: {
          text: { class_type: 'Prompt', inputs: { text: '' } },
          start: { class_type: 'LoadImage', inputs: { image: '' } },
          end: { class_type: 'LoadImage', inputs: { image: '' } },
          motion: { class_type: 'LoadVideo', inputs: { video: '' } },
          clean: { class_type: 'LoadVideo', inputs: { video: '' } },
          save: { class_type: 'SaveVideo', inputs: {} },
        },
        prompt: { nodeId: 'text', input: 'text' },
        reference: { nodeId: 'start', input: 'image' },
        endReference: { nodeId: 'end', input: 'image' },
        motionReference: { nodeId: 'motion', input: 'video' },
        cleanMotionReference: { nodeId: 'clean', input: 'video' },
        outputNodeId: 'save',
      },
    });
    expect(mappedWorkflowRes.ok(), await mappedWorkflowRes.text()).toBeTruthy();
    const mappedWorkflowId = (await mappedWorkflowRes.json()).workflow.id as string;

    const reviewRes = await request.post(`${api}/shot-video/comfyui/review`, {
      data: { nodeId: shot.id, modelId: mappedWorkflowId },
    });
    expect(reviewRes.ok(), await reviewRes.text()).toBeTruthy();
    const { review } = await reviewRes.json();

    const noMoveWorkflowRes = await request.post(`${api}/comfy/workflows`, {
      data: {
        name: 'No Move Video',
        kind: 'video',
        workflow: {
          text: { class_type: 'Prompt', inputs: { text: '' } },
          start: { class_type: 'LoadImage', inputs: { image: '' } },
          save: { class_type: 'SaveVideo', inputs: {} },
        },
        prompt: { nodeId: 'text', input: 'text' },
        reference: { nodeId: 'start', input: 'image' },
        outputNodeId: 'save',
      },
    });
    expect(noMoveWorkflowRes.ok(), await noMoveWorkflowRes.text()).toBeTruthy();
    const noMoveWorkflowId = (await noMoveWorkflowRes.json()).workflow.id as string;

    await page.goto(`/?projectId=${projectId}&workspace=nodes`);
    const shotCard = page.locator(`.react-flow__node[data-id="${shot.id}"]`);
    await shotCard.getByRole('button', { name: 'Open in panel', exact: true }).press('Enter');
    const hud = page.getByRole('region', { name: 'Selected node inspector' });
    await hud.getByRole('button', { name: 'Choose model for Generate video' }).click();
    await page.getByRole('menuitem', { name: /No Move Video/ }).click();
    await hud.getByRole('button', { name: /^Generate video/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Review generation' });
    await expect(dialog.getByText('This workflow has no move clip input; the model gets the move in words only.')).toBeVisible();
    await page.keyboard.press('Escape');
    // Linear generates in one click, so it must say this beside the button.
    await page.goto(`/?projectId=${projectId}&workspace=linear`);
    await openShot(page, 1, 1);
    const room = page.getByRole('region', { name: 'Shot room' });
    await room.getByRole('tab', { name: 'Take', exact: true }).click();
    await expect(room.getByRole('button', { name: /^Make (the|another) take/ }).last()).toBeVisible();
    await expect(room.getByText('This workflow has no move clip input; the model gets the move in words only.')).toBeVisible();
    await expect(room.getByText('This workflow has no end frame input; the approved end frame is not sent.')).toBeVisible();
    expect(submittedPrompt).toBeUndefined();

    const generateRes = await request.post(`${api}/shot-video/comfyui/generate`, {
      data: { nodeId: shot.id, modelId: mappedWorkflowId, reviewId: review.reviewId },
    });
    expect(generateRes.ok(), await generateRes.text()).toBeTruthy();

    // Follow each input back to the bytes that were uploaded for it.
    const sentTo = (node: string, input: string) => uploads.get(String(submittedPrompt![node].inputs[input]));
    expect({ start: sentTo('start', 'image'), end: sentTo('end', 'image'), motion: sentTo('motion', 'video'), clean: sentTo('clean', 'video') }).toEqual(expected);

  } finally {
    if (projectId) await request.post(`/api/projects/${projectId}/remove`, { data: { moveToTrash: false } });
    provider.closeAllConnections();
    await new Promise<void>((resolve) => provider.close(() => resolve()));
  }
});
