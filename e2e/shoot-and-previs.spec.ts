import { cameraOf } from './cameras';
import { activeShot, activeTake } from '../server/src/domain/activeChoices';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect, writeScriptScenes, PNG_1X1 } from './fixtures';
import { cameraControls, cameraDial, cameraMore, clickOnStage, openShot, openWarnings, expectWarning } from './steps';

test.use({ actionTimeout: 15_000 });

const box = (name: string, kind: string, x: number) => ({
  name, kind, shape: 'box', color: '#94a3b8', position: [x, 0.9, 0], size: [0.5, 1.8, 0.4],
});

async function setUp(page: Page, request: APIRequestContext, project: any) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/monitoring', (r) => r.fulfill({ json: { services: [] } }));
  const base = `/api/projects/${project.id}`;
  const script = Object.values(project.nodes).find((n: any) => n.stage === 'script') as any;
  const { sc_alley: alley } = await writeScriptScenes(request, base, script.id, [
    { id: 'sc_alley', name: 'A courier pauses beneath a flickering streetlamp.' },
  ]);
  const plan = (id: string, label: string) => ({
    id, label, shotType: 'WS', action: `${label} action.`, notes: '', duration: 4,
  });
  const ok = async (response: any) => {
    expect(response.ok(), await response.text()).toBeTruthy();
    return response.json();
  };
  await ok(await request.patch(`${base}/nodes/${alley.id}`, {
    data: { shotList: [plan('p-wide', 'Alley entrance'), plan('p-close', 'Lantern close-up')] },
  }));
  const { node: previs } = await ok(await request.post(`${base}/nodes`, {
    data: { stage: 'previs', parentId: alley.id, planId: 'p-wide' },
  }));
  const read = async () => (await request.get(base)).json();
  const setBlocking = async (objects: object[], planId?: string) => ok(await request.put(`${base}/nodes/${previs.id}/${planId ? `shots/${planId}/cameras/in-use/blocking` : 'previs-blocking'}`, {
    data: { blocking: { objects }, revision: (await read()).revision },
  }));
  await setBlocking([box('Mara', 'actor', 0), box('Crate', 'prop', 2)]);
  const room = page.getByRole('region', { name: 'Shot room' });
  const open = async (step: 'Plan' | 'Camera' | 'Frame' | 'Take') => {
    await page.goto(`/?projectId=${project.id}&workspace=linear`);
    await openShot(page, 5, 1);
    await tab(room, step).click();
  };
  return { base, alley, previs, read, setBlocking, ok, room, open };
}

/** One of the shot's own steps; the camera's tools have a tab called Camera too. */
const tab = (room: Locator, name: string) => room.getByRole('tablist', { name: 'Shot steps' }).getByRole('tab', { name, exact: true });

test('Camera: what you move decides its reach, and a set change flags approved shots', async ({ page, request, project }) => {
  test.setTimeout(120_000);
  const { previs, read, setBlocking, room, open } = await setUp(page, request, project);
  const stored = async () => (await read()).nodes[previs.id];
  // This shot moves Mara only.
  await setBlocking([box('Mara', 'actor', -1), box('Crate', 'prop', 2)], 'p-wide');
  expect(Object.keys(cameraOf((await stored()).previsShots['p-wide']).changes.items)).toHaveLength(1);

  await open('Camera');
  await cameraControls(room);
  await cameraDial(room, 'Movement');
  await room.getByRole('button', { name: 'Push in', exact: true }).click();
  await expect.poll(async () => cameraOf((await stored()).previsShots['p-wide']).camera?.cameraMovement).toBe('push_in');
  await room.getByRole('button', { name: 'Approve, go to the frame' }).click();
  await expect(tab(room, 'Frame')).toHaveAttribute('aria-selected', 'true', { timeout: 40_000 });
  await tab(room, 'Camera').click();
  const shoot = room.getByRole('button', { name: 'Go to the frame' });
  await expect(shoot).toBeVisible({ timeout: 20_000 });
  await expect(tab(room, 'Camera')).toHaveAccessibleDescription('Done');
  const approvedId = cameraOf((await stored()).previsShots['p-wide']).approvedRehearsal.id;

  await cameraMore(room, 'Fine control');
  await room.getByText('People and things in numbers').click();
  await room.getByRole('button', { name: /^Mara/ }).click();
  await expect(room.getByText('Moves in this shot')).toBeVisible();
  await room.getByRole('button', { name: /^Crate/ }).click();
  await expect(room.getByText('Moves in all 2 shots')).toBeVisible();

  await room.getByText('Position coordinates').click();
  await room.getByRole('spinbutton', { name: 'X', exact: true }).fill('3');
  await expect(room.getByText(/This changes 1 approved shot\b/)).toBeVisible();
  expect((await stored()).previsBlocking.objects.find((o: any) => o.name === 'Crate').position[0]).toBe(2);
  await room.getByRole('button', { name: 'Apply to all shots' }).click();
  await expect.poll(async () => (await stored()).previsBlocking.objects.find((o: any) => o.name === 'Crate').position[0]).toBe(3);

  // The shot kept its own move, and its picture, but asks for a look.
  await expectWarning(room, 'Something changed since you approved this camera.');
  await expect(tab(room, 'Camera')).toHaveAccessibleDescription('Needs a look');
  await (await openWarnings(room)).getByRole('button', { name: 'Keep camera' }).click();
  await expect(shoot).toBeVisible();
  const after = cameraOf((await stored()).previsShots['p-wide']);
  expect(after.approvedRehearsal.id).toBe(approvedId);
  expect(Object.keys(after.changes.items)).toHaveLength(1);

  await shoot.click();
  await expect(tab(room, 'Frame')).toHaveAttribute('aria-selected', 'true');
  await expect(room.getByRole('button', { name: 'Make the frame', exact: true })).toBeVisible();
});

test('Frame and take: one button walks from frame to take, and a new camera asks to keep or redo', async ({ page, request, project, scratch, ports }) => {
  test.setTimeout(150_000);
  const mp4 = join(scratch, 'take.mp4');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=blue:s=160x90:r=30:d=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', mp4]);
  const video = await readFile(mp4);
  const prompts: string[] = [];
  const jobs = new Set<string>();
  let release = false;
  const provider = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const json = (value: unknown) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(value)); };
    if (url.pathname === '/object_info') return json({ Prompt: {}, SaveVideo: {} });
    if (url.pathname === '/prompt') {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk);
      prompts.push(JSON.parse(Buffer.concat(chunks).toString()).prompt.text.inputs.text);
      const id = randomUUID();
      jobs.add(id);
      return json({ prompt_id: id });
    }
    if (url.pathname === '/queue') return json({ queue_running: [], queue_pending: [...jobs].map((id) => [0, id]) });
    if (url.pathname.startsWith('/history/')) {
      const id = url.pathname.split('/').at(-1)!;
      return json(release && jobs.has(id) ? { [id]: { status: { status_str: 'success', completed: true },
        outputs: { save: { gifs: [{ filename: 'take.mp4', subfolder: '', type: 'output' }] } } } } : {});
    }
    if (url.pathname === '/view') return res.end(video);
    res.statusCode = 404;
    return json({ error: 'Unexpected provider request' });
  });
  await new Promise<void>((resolve, reject) => { provider.once('error', reject); provider.listen(ports.comfy, '127.0.0.1', resolve); });
  try {
    const { base, previs, read, ok, room, open } = await setUp(page, request, project);
    const { workflow } = await ok(await request.post(`${base}/comfy/workflows`, { data: {
      name: 'Video fixture', kind: 'video', outputNodeId: 'save',
      workflow: { text: { class_type: 'Prompt', inputs: { text: '', seed: 0 } }, save: { class_type: 'SaveVideo', inputs: {} } },
      prompt: { nodeId: 'text', input: 'text' }, seed: { nodeId: 'text', input: 'seed' },
    } }));
    await ok(await request.patch(`${base}/ai/action-models`, {
      data: { revision: (await read()).revision, action: 'take.generate', modelId: `workflow:${workflow.id}` },
    }));
    const approveCamera = async () => ok(await request.post(`${base}/nodes/${previs.id}/shots/p-wide/cameras/in-use/approve`));
    const { shotId } = await approveCamera();
    const shot = async () => (await read()).nodes[shotId];
    const takes = async () => Object.values((await read()).nodes).filter((n: any) => n.stage === 'footage' && n.parentId === shotId) as any[];

    await open('Frame');
    const main = (name: string) => room.getByRole('button', { name, exact: true });
    await expect(main('Make the frame')).toBeVisible();
    await room.getByLabel('Import a frame').setInputFiles({ name: 'start.png', mimeType: 'image/png', buffer: Buffer.from(PNG_1X1, 'base64') });
    await expect(main('Frame 1')).toHaveAttribute('aria-pressed', 'true');
    await main('Approve frame 1, go to the take').click();
    await expect(main('Make the take')).toBeEnabled();

    // The words for every take are kept with the tick, and saved before leaving.
    const every = room.getByRole('textbox', { name: 'Anything special?' });
    await every.fill('Rain runs off her sleeve.');
    await room.getByRole('checkbox', { name: 'Keep these words for later takes' }).check();
    await openShot(page, 5, 2);
    await openShot(page, 5, 1);
    await tab(room, 'Take').click();
    await expect(every).toHaveValue('Rain runs off her sleeve.');

    await main('Make the take').click();
    await expect(room.getByText(/Making a take/)).toBeVisible();
    await expect(main('Make the take')).toHaveCount(0);
    await expect.poll(() => prompts.length).toBe(1);
    expect(prompts[0]).toContain('Alley entrance action');
    expect(prompts[0].indexOf('Rain runs off her sleeve')).toBeGreaterThan(prompts[0].indexOf('Alley entrance action'));

    // Leaving does not cancel it; the take is there on return.
    await openShot(page, 5, 2);
    release = true;
    await openShot(page, 5, 1);
    await tab(room, 'Take').click();
    await expect(room.getByRole('button', { name: /^Make another take/ })).toBeVisible({ timeout: 20_000 });
    expect(await takes()).toHaveLength(1);

    // A new camera flags the frame first, then the take made from it.
    await ok(await request.patch(`${base}/nodes/${previs.id}/shots/p-wide/cameras/in-use`, { data: { revision: (await read()).revision, plannedDurationSec: 5 } }));
    const { project: revised } = await approveCamera();
    const newest = cameraOf(revised.nodes[previs.id].previsShots['p-wide']).approvedRehearsal.id;
    await open('Take');
    await expect(room.getByText('The frame still shows the old camera')).toBeVisible();
    await expect(room.getByRole('button', { name: /^Make another take/ })).toBeDisabled();
    await room.getByRole('button', { name: 'Keep the frame', exact: true }).click();
    await expect.poll(async () => (await shot()).sourceRehearsal.id).toBe(newest);
    await expect(room.getByText('Take 1 still shows the old camera')).toBeVisible();
    await room.getByRole('button', { name: 'Keep take 1', exact: true }).click();
    await expect(room.getByText('Take 1 still shows the old camera')).toHaveCount(0);
    await room.getByRole('textbox', { name: 'For the whole take' }).fill('She waits longer.');
    await expect(room.getByRole('button', { name: /^Make another take/ })).toBeEnabled();
    expect(await takes()).toHaveLength(1);

    // Approving a second camera flags what the first one made, and leaves it there. Going back makes it current again.
    const cameras = `${base}/nodes/${previs.id}/shots/p-wide/cameras`;
    const first = cameraOf(revised.nodes[previs.id].previsShots['p-wide']).id;
    const { cameraId: second } = await ok(await request.post(cameras, { data: { copyOf: first } }));
    await ok(await request.post(`${cameras}/${second}/approve`));
    await open('Take');
    await expect(room.getByText('The frame still shows the old camera')).toBeVisible();
    await expect(room.getByRole('region', { name: 'Takes' }).getByRole('button', { name: 'Take 1' })).toContainText('Old camera');
    expect(await takes()).toHaveLength(1);
    await ok(await request.post(`${cameras}/${first}/approve`));
    await expect(room.getByText('The frame still shows the old camera')).toHaveCount(0);
    await expect(room.getByRole('region', { name: 'Takes' }).getByRole('button', { name: 'Take 1' })).not.toContainText('Old camera');
    await room.getByRole('textbox', { name: 'For the whole take' }).fill('She waits longer.');
    await expect(room.getByRole('button', { name: /^Make another take/ })).toBeEnabled();
  } finally {
    await new Promise<void>((resolve) => provider.close(() => resolve()));
  }
});

test('Camera: a size, a height and a lens chosen in a row all stay, and undo brings back lens and framing together', async ({ page, request, project }) => {
  const { base, previs, read, room, open } = await setUp(page, request, project);
  const put = await request.put(`${base}/nodes/${previs.id}/shots/p-wide/cameras/in-use/blocking`, { data: {
    blocking: { objects: [box('Mara', 'actor', 0), box('Crate', 'prop', 2)],
      camera: { subjects: ['Mara'], angle: 'eye', side: 'left', lensMm: 24, fill: 0.3, anchor: 'center' } },
    revision: (await read()).revision } });
  expect(put.ok(), await put.text()).toBeTruthy();
  const shot = async () => cameraOf((await read()).nodes[previs.id].previsShots['p-wide']);
  await open('Camera');
  const choose = (group: string, name: string) => room.getByRole('group', { name: group }).getByRole('button', { name, exact: true }).click();
  await cameraControls(room);
  await choose('How close', 'Close-up');
  await cameraDial(room, 'How high');
  await choose('How high', 'High');
  await expect.poll(async () => (await shot()).changes?.camera).toMatchObject({ angle: 'high', side: 'left', anchor: 'head' });
  expect((await shot()).changes.camera.fill).toBeGreaterThan(0.5);
  await expect(page.getByText('The project changed.', { exact: false })).toHaveCount(0);
  const before = (await shot()).changes.camera;

  await cameraDial(room, 'How close');
  await choose('Lens', '85 mm');
  await expect.poll(async () => (await shot()).changes.camera.lensMm).toBe(85);
  // Autosave must have nothing left to write back.
  await page.waitForTimeout(3000);
  await page.reload();
  await expect.poll(async () => (await shot()).camera.lensFocalLength).toBe('85mm');
  const plan = Object.values((await read()).nodes as Record<string, any>).flatMap(n => n.shotList ?? []).find(p => p.id === 'p-wide');
  expect(plan.lens).toBeUndefined();

  await page.goto(`/?projectId=${project.id}&workspace=nodes`);
  await page.locator('.react-flow__node').first().waitFor();
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => (await shot()).changes.camera).toEqual(before);
  expect((await shot()).camera.lensFocalLength).not.toBe('85mm');
});

test('Camera: a shot has several, and switching right after an edit keeps each one as it was', async ({ page, request, project }) => {
  test.setTimeout(120_000);
  const { base, alley, previs, read, ok, room, open } = await setUp(page, request, project);
  const shot = async () => (await read()).nodes[previs.id].previsShots['p-wide'];
  const moves = async () => (await shot()).cameras.map((camera: any) => camera.camera.cameraMovement ?? 'static');
  await ok(await request.post(`${base}/nodes/${previs.id}/shots/p-wide/cameras/in-use/approve`));
  await open('Camera');
  const bar = room.getByRole('group', { name: 'Cameras of this shot' });
  await expect(bar).toContainText('Camera 1');
  await cameraMore(room, 'Try another camera');
  await expect(bar).toContainText('Camera 2 of 2');
  await expect(bar).toContainText('Camera 1 is approved');

  await cameraDial(room, 'Movement');
  await room.getByRole('button', { name: 'Push in', exact: true }).click();
  await bar.getByRole('button', { name: 'Previous camera' }).click();
  await expect(bar).toContainText('Camera 1 of 2');
  await expect(room.getByRole('button', { name: 'Go to the frame' })).toBeVisible();
  await expect.poll(moves).toEqual(['static', 'push_in']);
  // Longer than autosave waits: the editor that was left must not write into the other camera.
  await page.waitForTimeout(4000);
  expect(await moves()).toEqual(['static', 'push_in']);

  await bar.getByRole('button', { name: 'Next camera' }).click();
  await expect(bar).toContainText('Camera 2 of 2');
  await room.getByRole('button', { name: 'Approve, go to the frame' }).click();
  await expect(tab(room, 'Frame')).toHaveAttribute('aria-selected', 'true', { timeout: 40_000 });
  await tab(room, 'Camera').click();
  await expect(room.getByRole('button', { name: 'Go to the frame' })).toBeVisible({ timeout: 20_000 });
  // Approving goes on until its frames and move clip are saved.
  await expect.poll(async () => (await shot()).cameras[1].approvedRehearsal?.clips?.standInsUrl, { timeout: 30_000 }).toBeTruthy();
  const { approved, cameras } = await shot();
  expect(approved).toBe(cameras[1].id);

  // A changed plan asks about the camera, and keeping it keeps its approval.
  const plans = (await read()).nodes[alley.id].shotList;
  await ok(await request.patch(`${base}/nodes/${alley.id}`, { data: { shotList: plans.map((plan: any) => plan.id === 'p-wide' ? { ...plan, action: 'She runs.' } : plan) } }));
  await expectWarning(room, 'The action changed after camera 2 was made.');
  const warnings = await openWarnings(room);
  await expect(warnings.getByRole('button', { name: 'Update the camera' })).toBeVisible();
  await warnings.getByRole('button', { name: 'Keep camera 2' }).click();
  await expectWarning(room, 'The action changed after camera 2 was made.', false);
  await expect(room.getByRole('button', { name: 'Go to the frame' })).toBeVisible();
  expect((await shot()).cameras[1].approvedRehearsal.id).toBe(cameras[1].approvedRehearsal.id);
});

test('Camera: an edit still saves when a job saved another camera first, but not over a change to the same one', async ({ page, request, project }) => {
  const { base, previs, read, ok, room, open } = await setUp(page, request, project);
  const change = async (planId: string, camera: object) => ok(await request.patch(`${base}/nodes/${previs.id}/shots/${planId}/cameras/in-use`, {
    data: { revision: (await read()).revision, camera },
  }));
  const movement = async (planId: string) => cameraOf((await read()).nodes[previs.id].previsShots[planId])?.camera?.cameraMovement;
  await change('p-wide', { cameraMovement: 'static' });
  await open('Camera');
  await cameraControls(room);
  await cameraDial(room, 'Movement');

  // Something else is saved between the click and the save it leads to.
  let meanwhile: (() => Promise<unknown>) | undefined;
  await page.route(/\/shots\/p-wide\/cameras\/[^/]+$/, async (route) => {
    const first = meanwhile;
    meanwhile = undefined;
    await first?.();
    await route.continue();
  });
  meanwhile = () => change('p-close', { cameraMovement: 'orbit' });
  await room.getByRole('button', { name: 'Push in', exact: true }).click();
  await expect.poll(() => movement('p-wide')).toBe('push_in');
  expect(await movement('p-close')).toBe('orbit');
  await expect(page.getByText(/Project changed in another session/)).toHaveCount(0);

  meanwhile = () => change('p-wide', { cameraMovement: 'tracking' });
  await room.getByRole('button', { name: 'Pull back', exact: true }).click();
  await expect(room.getByRole('alert').filter({ hasText: 'Retry' })).toBeVisible();
  expect(await movement('p-wide')).toBe('tracking');
});

test('Shots on the film page shows cameras nobody has approved, and what comes next for the rest', async ({ page, request, project }) => {
  test.setTimeout(90_000);
  const { room } = await setUp(page, request, project);
  await page.goto(`/?projectId=${project.id}&workspace=linear`);
  const sections = page.getByRole('navigation', { name: 'Writing sections' });
  await expect(sections.locator('.lucide-lock')).toHaveCount(0);
  await sections.getByRole('button', { name: 'Shots', exact: true }).click();
  await expect(page.locator('[data-film-stage]')).toHaveAttribute('data-film-stage', 'shots');

  const frame = page.getByRole('button', { name: /Open shot 1, Alley entrance. Check camera/ });
  await expect(page.getByRole('button', { name: /^Approve the camera of shot 1/ })).toBeVisible();
  await expect(frame.locator('img')).toHaveAttribute('src', /^data:image\/(jpeg|png|webp)/, { timeout: 20_000 });
  await expect(page.getByRole('button', { name: /Open shot 2, Lantern close-up. Set up camera/ })).toBeVisible();
  await expect(page.getByText('No previs yet')).toHaveCount(0);

  await frame.click();
  await expect(tab(room, 'Camera')).toHaveAttribute('aria-selected', 'true');
  // The steps stay in the header, and lead out of the room.
  await sections.getByRole('button', { name: 'Script', exact: true }).click();
  await expect(room).toHaveCount(0);
});

test('A scene’s cameras are approved on the film page, and a shot can go without one', async ({ page, request, project }) => {
  test.setTimeout(120_000);
  const { alley, previs, read, ok, base, room } = await setUp(page, request, project);
  await ok(await request.post(`${base}/nodes`, { data: { stage: 'previs', parentId: alley.id, planId: 'p-close' } }));
  await page.goto(`/?projectId=${project.id}&workspace=linear`);
  const sections = page.getByRole('navigation', { name: 'Writing sections' });
  const card = page.locator('[data-scene-card="4"]');
  await sections.getByRole('button', { name: 'Shots', exact: true }).click();
  await page.locator('[data-lane-index="4"]').scrollIntoViewIfNeeded();

  // One in its own frame.
  await page.getByRole('button', { name: 'Approve the camera of shot 1 of scene 5' }).click();
  const approved = async (id: string) => cameraOf((await read()).nodes[previs.id].previsShots[id])?.approvedRehearsal?.frames?.startUrl;
  await expect.poll(() => approved('p-wide'), { timeout: 30_000 }).toBeTruthy();
  await expect(page.getByRole('button', { name: 'Approve the camera of shot 1 of scene 5' })).toHaveCount(0);

  // The other turns out to need none, and shooting starts from its plan.
  await page.getByRole('button', { name: /Open shot 2, Lantern close-up/ }).click();
  await room.getByRole('tab', { name: 'Camera', exact: true }).click();
  await room.getByRole('button', { name: 'No camera needed' }).click();
  await expect(tab(room, 'Frame')).toHaveAttribute('aria-selected', 'true');
  expect((await read()).nodes[alley.id].shotList[1]).toMatchObject({ noCamera: true });

  // Setting one up after all takes that back.
  await room.getByRole('tab', { name: 'Plan', exact: true }).click();
  await room.getByRole('button', { name: 'Go to the camera' }).click();
  await room.getByRole('button', { name: 'Set one up after all' }).click();
  await cameraControls(room);
  await expect(room.getByRole('button', { name: 'Approve, go to the frame' })).toBeVisible();
  expect((await read()).nodes[alley.id].shotList[1].noCamera ?? false).toBe(false);
  await page.keyboard.press('Escape');

  await clickOnStage(card.getByRole('button', { name: 'Approve 1 camera of scene 5' }));
  await expect.poll(() => approved('p-close'), { timeout: 30_000 }).toBeTruthy();
  await expect(card.getByRole('button', { name: /Approve .* camera/ })).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('approved.png') });
});

test('A scene goes from cameras to frames to takes on the film page, and says what making takes involves', async ({ page, request, project, scratch, ports }) => {
  test.setTimeout(150_000);
  const mp4 = join(scratch, 'take.mp4');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=blue:s=90x160:r=30:d=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', mp4]);
  const video = await readFile(mp4);
  const made: string[] = [];
  const jobs = new Map<string, { video: boolean; broken: boolean }>();
  const provider = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const json = (value: unknown) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(value)); };
    if (url.pathname === '/object_info') return json({ Prompt: {}, LoadImage: {}, SaveVideo: {}, SaveImage: {} });
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    if (url.pathname === '/upload/image') return json({ name: 'reference.png', subfolder: '', type: 'input' });
    if (url.pathname === '/prompt') {
      const isVideo = JSON.parse(Buffer.concat(chunks).toString()).prompt.save.class_type === 'SaveVideo';
      const id = randomUUID();
      made.push(isVideo ? 'video' : 'image');
      // The second frame and the second take fail the first time.
      jobs.set(id, { video: isVideo, broken: isVideo ? made.filter((kind) => kind === 'video').length === 2 : made.length === 2 });
      return json({ prompt_id: id });
    }
    if (url.pathname === '/queue') return json({ queue_running: [], queue_pending: [] });
    if (url.pathname.startsWith('/history/')) {
      const id = url.pathname.split('/').at(-1)!;
      const job = jobs.get(id);
      if (!job) return json({});
      if (job.broken) return json({ [id]: { status: { status_str: 'error', completed: false }, outputs: {} } });
      return json({ [id]: { status: { status_str: 'success', completed: true },
        outputs: { save: { [job.video ? 'gifs' : 'images']: [{ filename: job.video ? 'take.mp4' : 'frame.png', subfolder: '', type: 'output' }] } } } });
    }
    if (url.pathname === '/view') return res.end(url.searchParams.get('filename') === 'take.mp4' ? video : Buffer.from(PNG_1X1, 'base64'));
    res.statusCode = 404;
    return json({ error: 'Unexpected provider request' });
  });
  await new Promise<void>((resolve, reject) => { provider.once('error', reject); provider.listen(ports.comfy, '127.0.0.1', resolve); });
  try {
    const { base, alley, read, ok } = await setUp(page, request, project);
    await ok(await request.post(`${base}/nodes`, { data: { stage: 'previs', parentId: alley.id, planId: 'p-close' } }));
    const text = { class_type: 'Prompt', inputs: { text: '', seed: 0 } };
    const load = { class_type: 'LoadImage', inputs: { image: '' } };
    const shared = { outputNodeId: 'save', prompt: { nodeId: 'text', input: 'text' }, reference: { nodeId: 'load', input: 'image' } };
    for (const [kind, action, saver] of [['image', 'keyframe.generate', 'SaveImage'], ['video', 'take.generate', 'SaveVideo']]) {
      const { workflow } = await ok(await request.post(`${base}/comfy/workflows`, { data: {
        name: `Test ${kind}`, kind, ...shared, workflow: { text, load, save: { class_type: saver, inputs: {} } },
      } }));
      await ok(await request.patch(`${base}/ai/action-models`, {
        data: { revision: (await read()).revision, action, modelId: `workflow:${workflow.id}` },
      }));
    }

    await page.goto(`/?projectId=${project.id}&workspace=linear`);
    const sections = page.getByRole('navigation', { name: 'Writing sections' });
    const card = page.locator('[data-scene-card="4"]');
    const stage = page.locator('[data-film-stage]');
    await sections.getByRole('button', { name: 'Shots', exact: true }).click();

    // Frames become available only after both cameras have been approved.
    await expect(card.getByRole('button', { name: 'Make 2 frames for scene 5' })).toHaveCount(0);
    await clickOnStage(card.getByRole('button', { name: 'Approve 2 cameras of scene 5' }));
    const frames = card.getByRole('button', { name: 'Make 2 frames for scene 5' });
    await expect(frames).toBeVisible({ timeout: 40_000 });
    await expect(card.getByRole('button', { name: /Approve .* cameras|^Approving/ })).toHaveCount(0);
    expect(made).toHaveLength(0);
    await clickOnStage(frames);

    // One frame failed, and it can be made again where it is.
    await expect(stage).toHaveAttribute('data-film-stage', 'shots', { timeout: 20_000 });
    const again = page.getByRole('button', { name: /Make the frame of shot 2 of scene 5 again|Open shot 2 of scene 5\./ });
    await expect(again.filter({ visible: true })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('button', { name: 'Approve the frame of shot 1 of scene 5' })).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('frames.png') });
    await clickOnStage(card.getByRole('button', { name: 'Tools for scene 5' }));
    await expect(page.getByRole('menuitem', { name: 'Approve 1 frame of scene 5' })).toBeEnabled();
    await page.keyboard.press('Escape');
    expect(made).toEqual(['image', 'image']);
    await clickOnStage(card.getByRole('button', { name: 'Make 1 frame for scene 5' }));
    await expect(page.getByRole('button', { name: 'Approve the frame of shot 2 of scene 5' })).toBeVisible({ timeout: 20_000 });
    expect(made).toEqual(['image', 'image', 'image']);
    await clickOnStage(card.getByRole('button', { name: 'Approve 2 frames of scene 5' }));

    // Nothing runs until the button that says how much it is.
    await clickOnStage(card.getByRole('button', { name: 'Make 2 takes for scene 5' }));
    const summary = page.getByRole('dialog', { name: 'Takes for scene 5' });
    await expect(summary).toContainText('Test video');
    await expect(summary).toContainText('Shots2');
    await expect(summary).toContainText('No charge');
    await page.screenshot({ path: test.info().outputPath('summary.png') });
    expect(made.filter((kind) => kind === 'video')).toHaveLength(0);
    await summary.getByRole('button', { name: 'Make 2 takes' }).click();

    // Takes are saved without opening a shot, and picked on the stage.
    for (const n of [1, 2]) {
      if (n === 2) {
        // Trying a failed take again says what it involves first.
        await clickOnStage(card.getByRole('button', { name: 'Make 1 take for scene 5' }));
        await expect(summary).toContainText('Shots1');
        expect(made.filter((kind) => kind === 'video')).toHaveLength(2);
        await summary.getByRole('button', { name: 'Make 1 take' }).click();
      }
      await page.getByRole('button', { name: `Pick a take for shot ${n} of scene 5` }).click({ timeout: 30_000 });
      const picker = page.getByRole('dialog', { name: `Pick a take for shot ${n} of scene 5` });
      if (n === 1) await page.screenshot({ path: test.info().outputPath('pick.png') });
      await picker.getByRole('button', { name: 'Take 1' }).click();
      await expect(page.getByRole('button', { name: `Pick a take for shot ${n} of scene 5` })).toHaveCount(0);
    }
    const filmed = await read();
    for (const plan of filmed.nodes[alley.id].shotList) expect(activeTake(filmed, activeShot(filmed, alley.id, plan.id)?.id)?.stage).toBe('footage');
    expect(made.filter((kind) => kind === 'video')).toHaveLength(3);

    // The other scenes are not finished, so the last action says where to go on.
    await clickOnStage(card.getByRole('button', { name: 'Review the cut' }));
    await expect(page.getByText('Describe shot 1 of scene 1.')).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Describe shot 1 of scene 1' })).toBeFocused();
    await expect(stage).toHaveAttribute('data-film-stage', 'shots');
  } finally {
    await new Promise<void>((resolve) => provider.close(() => resolve()));
  }
});
