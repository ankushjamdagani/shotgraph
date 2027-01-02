import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { cameraOf } from './cameras';
import { test, expect, writeScriptScenes, PNG_1X1 } from './fixtures';
import { fakeLanguageModel } from './languageModel';
import { expectSaved, undoButton, cameraControls, openShot, switchTheme, openWarnings, expectWarning } from './steps';

test.use({ actionTimeout: 15_000 });

const png = { name: 'picture.png', mimeType: 'image/png', buffer: Buffer.from(PNG_1X1, 'base64') };
const tab = (room: Locator, name: string) => room.getByRole('tablist', { name: 'Shot steps' }).getByRole('tab', { name, exact: true });

/** One shot of two people in a place, with an approved camera or one still to approve. */
async function setUp(page: Page, request: APIRequestContext, project: any, approve = true) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/monitoring', (r) => r.fulfill({ json: { services: [] } }));
  const base = `/api/projects/${project.id}`;
  const ok = async (response: any) => { expect(response.ok(), await response.text()).toBeTruthy(); return response.json(); };
  const read = async () => (await request.get(base)).json();
  const script = Object.values(project.nodes).find((n: any) => n.stage === 'script') as any;
  const { sc_cabin: scene } = await writeScriptScenes(request, base, script.id, [{ id: 'sc_cabin', name: 'The lamp swings. They look at each other.' }]);
  const asset = async (name: string, category: string) => {
    const made = (await ok(await request.post(`${base}/assets`, { data: { name, category, coreDescription: `${name}, as described` } }))).asset;
    await ok(await request.post(`${base}/assets/${made.id}/variants/${made.defaultVariantId}/import`, { data: { base64: PNG_1X1 } }));
    return made;
  };
  const mara = await asset('Mara', 'character'), tomas = await asset('Tomas', 'character'), cabin = await asset('Ferry cabin', 'environment'), deck = await asset('Ferry deck', 'environment');
  await ok(await request.post(`${base}/nodes/${scene.id}/asset-bindings`, { data: { revision: (await read()).revision, assetBindings: [{ assetId: mara.id }, { assetId: tomas.id }] } }));
  await ok(await request.patch(`${base}/nodes/${scene.id}`, { data: { shotList: [
    { id: 'p-two', label: 'Two of them', shotType: 'WS', action: 'Mara waits by the lamp.', notes: '', duration: 2, locationId: cabin.id },
    { id: 'p-close', label: 'She looks away', shotType: 'CU', action: 'Mara looks away.', notes: '', duration: 2, locationId: cabin.id },
  ] } }));
  const { node: previs } = await ok(await request.post(`${base}/nodes`, { data: { stage: 'previs', parentId: scene.id, planId: 'p-two' } }));
  if (approve) await ok(await request.post(`${base}/nodes/${previs.id}/shots/p-two/cameras/in-use/approve`));
  const plan = async () => (await read()).nodes[scene.id].shotList[0];
  const camera = async () => cameraOf((await read()).nodes[previs.id].previsShots['p-two']);
  const room = page.getByRole('region', { name: 'Shot room' });
  const open = async (step: string) => {
    await page.goto(`/?projectId=${project.id}&workspace=linear`);
    await openShot(page, 5, 1);
    await tab(room, step).click();
  };
  return { base, ok, read, plan, camera, room, open, scene, previs, mara, tomas, cabin, deck };
}

const look = async (page: Page, name: string) => {
  if (!process.env.LOOK) return;
  for (const [w, h] of [[1440, 900], [1100, 800], [1920, 1080]]) { await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(300); await page.screenshot({ path: `${process.env.LOOK}/${name}-${w}.png` }); }
  if (['diagram', 'changed', 'frame-first', 'frame-pick', 'frame-older'].includes(name)) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await switchTheme(page);
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${process.env.LOOK}/${name}-light.png` });
    await switchTheme(page);
  }
  await page.setViewportSize({ width: 1280, height: 720 });
};

test('Plan: a diagram follows the words, and a sketch leaves the approved camera alone', async ({ page, request, project }) => {
  test.setTimeout(120_000);
  const { room, open, plan, camera, deck } = await setUp(page, request, project);
  await open('Plan');
  const diagram = room.getByRole('img', { name: /^Diagram of/ });
  const drawn = async () => decodeURIComponent((await diagram.getAttribute('src'))!);
  await expect(room.getByText('Drawn from your plan', { exact: true })).toBeVisible();
  expect(await drawn()).toMatch(/Mara<.*Tomas</);
  await look(page, 'diagram');
  // It is no sketch: nothing to count, rate or compare.
  await expect(room.getByRole('group', { name: 'Sketches of this shot' })).toHaveCount(0);
  await expect(room.getByRole('button', { name: 'Compare' })).toHaveCount(0);

  const approved = await camera();
  await room.getByLabel('Import a sketch').setInputFiles(png);
  await expect(diagram).toHaveCount(0);
  await expect(room.getByText('Sketch 1', { exact: true })).toBeVisible();
  // The same picture twice would stay one sketch.
  await room.getByLabel('Import a sketch').setInputFiles({ ...png, buffer: Buffer.concat([png.buffer, Buffer.from('2')]) });
  await expect(room.getByText('Sketch 2 of 2')).toBeVisible();
  await room.getByRole('button', { name: 'Previous sketch' }).click();
  await expect(room.getByText('Sketch 1 of 2')).toBeVisible();
  expect(await camera()).toEqual(approved);
  await expect(tab(room, 'Camera')).toHaveAccessibleDescription('Done');

  await room.getByRole('button', { name: 'Compare' }).click();
  const next = room.getByRole('group', { name: 'Sketch 1 next to' });
  await expect(next.getByRole('button', { name: 'Camera 1' })).toHaveAttribute('aria-pressed', 'true');
  await look(page, 'compare');
  await next.getByRole('button', { name: 'Sketch 2' }).click();
  await next.getByRole('button', { name: 'Stop comparing' }).click();

  // A changed plan names what is different; the camera is kept or made anew.
  await room.getByRole('button', { name: /^In it/ }).click();
  await page.getByRole('checkbox', { name: 'Tomas' }).click();
  await page.keyboard.press('Escape');
  await room.getByRole('button', { name: /^Length/ }).click();
  await page.getByRole('button', { name: 'Longer' }).click();
  await page.keyboard.press('Escape');
  const old = room.getByRole('note').filter({ hasText: 'Camera 1 still shows the old plan' });
  await expect(old).toContainText('Everyone in the scene');
  await expect(old).toContainText('2.5');
  await look(page, 'changed');
  await old.getByRole('button', { name: 'Keep camera 1' }).click();
  await expect(old).toHaveCount(0);
  expect((await camera()).approvedRehearsal.id).toBe(approved.approvedRehearsal.id);

  // Another place is found by its name, and a new one can be written there.
  await room.getByRole('combobox', { name: /^Place:/ }).click();
  await look(page, 'where');
  await page.getByRole('textbox', { name: 'Find a place' }).fill('deck');
  await expect(page.getByRole('option')).toHaveCount(1);
  await page.getByRole('option', { name: /Ferry deck/ }).click();
  await page.getByRole('button', { name: 'Move the shot' }).click();
  await expect.poll(async () => (await plan()).locationId).toBe(deck.id);
});

test('Frame: it is made from the pictures it names, starts and ends, and an older one can stay', async ({ page, request, project, ports }) => {
  test.setTimeout(180_000);
  // A server that takes one picture, and remembers what it was given.
  const uploads: string[] = [], prompts: string[] = [], jobs = new Set<string>();
  let release = true, made = 0;
  const provider = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const json = (value: unknown) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(value)); };
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    if (url.pathname === '/object_info') return json({ Prompt: {}, SaveImage: {}, LoadImage: {} });
    if (url.pathname === '/upload/image') { uploads.push(body.toString('latin1')); return json({ name: 'sent.png', subfolder: '', type: 'input' }); }
    if (url.pathname === '/prompt') {
      prompts.push(JSON.parse(body.toString()).prompt.text.inputs.text);
      const id = randomUUID();
      jobs.add(id);
      return json({ prompt_id: id });
    }
    if (url.pathname === '/queue') return json({ queue_running: [], queue_pending: [...jobs].map((id) => [0, id]) });
    if (url.pathname.startsWith('/history/')) {
      const id = url.pathname.split('/').at(-1)!;
      return json(release && jobs.has(id) ? { [id]: { status: { status_str: 'success', completed: true }, outputs: { save: { images: [{ filename: 'made.png', subfolder: '', type: 'output' }] } } } } : {});
    }
    if (url.pathname === '/view') return res.end(Buffer.concat([png.buffer, Buffer.from(`made ${made += 1}`)]));
    res.statusCode = 404;
    return json({ error: 'Unexpected provider request' });
  });
  await new Promise<void>((resolve, reject) => { provider.once('error', reject); provider.listen(ports.comfy, '127.0.0.1', resolve); });
  try {
    const { base, ok, read, room, open, previs, deck } = await setUp(page, request, project, false);
    const useModel = async (modelId: string) => ok(await request.patch(`${base}/ai/action-models`, { data: { revision: (await read()).revision, action: 'keyframe.generate', modelId } }));
    const { workflow } = await ok(await request.post(`${base}/comfy/workflows`, { data: {
      name: 'One picture', kind: 'image', outputNodeId: 'save',
      workflow: { text: { class_type: 'Prompt', inputs: { text: '', seed: 0 } }, load: { class_type: 'LoadImage', inputs: { image: '' } }, save: { class_type: 'SaveImage', inputs: {} } },
      prompt: { nodeId: 'text', input: 'text' }, seed: { nodeId: 'text', input: 'seed' }, reference: { nodeId: 'load', input: 'image' },
    } }));
    // One that takes four is only looked at here: `keyframeRoutes.test.ts` compares its list with the request.
    const { models } = await ok(await request.get(`${base}/ai/models?output=Image`));
    await useModel(models.find((model: any) => model.id.startsWith('provider:') && model.acceptsReference !== false).id);
    await open('Camera');
    await cameraControls(room);
    await room.getByRole('button', { name: 'Approve, go to the frame' }).click();
    await expect(tab(room, 'Frame')).toHaveAttribute('aria-selected', 'true', { timeout: 30_000 });
    const shot = async () => Object.values((await read()).nodes).find((n: any) => n.stage === 'shot' && n.parentId === previs.id) as any;

    // Before the first frame: the camera's picture, and what the frame will be made from.
    const madeFrom = room.getByRole('region', { name: 'Made from' });
    const tiles = madeFrom.getByRole('listitem');
    await expect(room.getByText('Approved camera', { exact: true })).toBeVisible();
    await expect(tiles).toHaveText(['Camerathe framing', 'Ferry cabinthe place', 'Marain the shot', 'Tomasin the shot']);
    await expect(madeFrom).toContainText('Made without a 3D set, so surroundings may not match other shots.');
    await look(page, 'frame-first');

    // Two picked pictures count most, and the picker says what that costs before anything is saved.
    const before = (await shot()).keyframes;
    await madeFrom.getByRole('button', { name: 'Add a picture' }).click();
    const picker = room.getByRole('region', { name: 'Which pictures count most?' });
    await picker.getByRole('button', { name: /^Ferry deck/ }).click();
    await expect(picker.getByText('No room any more for Tomas.')).toBeVisible();
    await picker.getByRole('button', { name: /^Tomas/ }).click();
    await expect(picker.getByText('2 of 2 chosen')).toBeVisible();
    await expect(picker.getByRole('button', { name: /^Mara/ })).toBeDisabled();
    await expect(picker.getByText('No room any more for Mara.')).toBeVisible();
    await look(page, 'frame-pick');
    await page.keyboard.press('Escape');
    await expect(picker).toHaveCount(0);
    await expect(tiles).toHaveCount(4);
    await expect(tiles.nth(2)).toContainText('Ferry deck');
    await expect(tiles.nth(3)).toContainText('Tomas');
    await expect(madeFrom).toContainText('Not sent: Mara. This model takes 4 pictures at most.');
    expect((await shot()).keyframes).toEqual(before);

    // Everything the model gets, numbered as it is sent.
    await room.getByLabel('What should it look like?').fill('Blue night, one warm lamp');
    await room.getByLabel('Leave out').fill('Logos');
    await madeFrom.getByRole('button', { name: 'See all' }).click();
    const all = room.getByRole('region', { name: 'What the model gets' });
    await expect(all.getByRole('list', { name: 'Pictures' }).getByRole('listitem')).toHaveCount(5);
    await expect(all).toContainText('Mara, no room');
    await expect(all).toContainText('Blue night, one warm lamp');
    await expect(all).toContainText('Logos');
    await look(page, 'frame-sent');
    await all.getByRole('button', { name: 'Close' }).click();

    // The server's own model takes the camera's picture only. The screen says so, and that is what it gets.
    await useModel(`workflow:${workflow.id}`);
    await expect(tiles).toHaveText(['Camerathe framing']);
    await expect(madeFrom).toContainText('This model only sees the camera picture, not the people or the place.');
    release = false;
    const main = (name: string) => room.getByRole('button', { name, exact: true });
    await main('Make the frame').click();
    await expect(room.getByText('Making frame 1')).toBeVisible();
    await look(page, 'frame-making');
    await main('Cancel').click();
    await expect(main('Make the frame')).toBeEnabled({ timeout: 15_000 });
    await expect(room.getByLabel('What should it look like?')).toHaveValue('Blue night, one warm lamp');
    await main('Make the frame').click();
    await expect(room.getByText('Making frame 1')).toBeVisible();
    // Words typed meanwhile go on with the new frame, also when it is done while another shot is open.
    await room.getByLabel('What should it look like?').fill('Colder than that');
    await openShot(page, 5, 2);
    release = true;
    await expect.poll(async () => (await shot()).keyframes?.takes.length, { timeout: 30_000 }).toBe(1);
    await openShot(page, 5, 1);
    await tab(room, 'Frame').click();
    await expect(room.getByLabel('What should be different?')).toHaveValue('Colder than that', { timeout: 15_000 });
    await expect(room.getByRole('group', { name: 'Frames of this shot' })).toHaveText('Frame 1', { timeout: 30_000 });
    // Once for the one that was cancelled.
    expect(uploads).toHaveLength(2);
    expect(prompts[1]).toContain('Blue night, one warm lamp');
    const [first] = (await shot()).keyframes.takes;
    expect(first.madeFrom.sent.map(({ role }: any) => role)).toEqual(['camera']);
    expect(first.madeFrom.noRoom.map(({ name }: any) => name)).toEqual(expect.arrayContaining(['Ferry deck', 'Tomas', 'Mara']));
    expect(first.refinement.references[0].assetId).toBe(deck.id);

    // Another one, held against the first.
    await room.getByLabel('What should be different?').fill('Warmer light from the corridor');
    await main('Make another frame').click();
    const versions = room.getByRole('group', { name: 'Frames of this shot' });
    await expect(versions).toContainText('Frame 2 of 2', { timeout: 30_000 });
    await expect(room.getByLabel('What should be different?')).toHaveValue('Warmer light from the corridor');
    await versions.getByRole('button', { name: 'Frame 2 of 2' }).click();
    await look(page, 'frame-list');
    await page.getByRole('menuitemradio', { name: /Frame 1 Blue night, one warm lamp/ }).click();
    await expect(versions).toContainText('Frame 1 of 2');
    await versions.getByRole('button', { name: 'Next frame' }).click();
    await expect(versions).toContainText('Frame 2 of 2');
    await main('Compare').click();
    await expect(room.getByRole('group', { name: 'Frame 2 next to' }).getByRole('button', { name: 'Camera 1' })).toHaveAttribute('aria-pressed', 'true');
    await look(page, 'frame-compare');
    await main('Stop comparing').click();
    await room.getByRole('button', { name: 'More for this frame' }).click();
    await page.getByRole('menuitem', { name: 'What this frame was sent' }).click();
    await expect(room.getByRole('region', { name: 'What frame 2 was sent' })).toContainText('Warmer light from the corridor');
    await expect(room.getByRole('region', { name: 'What frame 2 was sent' })).toContainText('text, watermark');
    await page.keyboard.press('Escape');

    // How it ends: both are approved together, or the end is left out again.
    await main('Set how it ends').click();
    await expect(main('How it ends')).toHaveAttribute('aria-pressed', 'true');
    await look(page, 'frame-end');
    await room.getByLabel('Import a frame').setInputFiles({ ...png, buffer: Buffer.concat([png.buffer, Buffer.from('end')]) });
    await expect(room.getByRole('group', { name: 'Ends of this shot' })).toHaveText('End 1');
    await main('Approve both, go to the take').click();
    await expect(tab(room, 'Take')).toHaveAttribute('aria-selected', 'true');
    expect((await shot()).keyframes.approval.endFrameId).toBeTruthy();
    // Taken out again, no take may end on it. The start stays approved.
    await tab(room, 'Frame').click();
    await main('How it ends').click();
    await main('Remove').click();
    await expect(main('Set how it ends')).toBeVisible();
    expect((await shot()).keyframes.approval.endFrameId).toBeUndefined();
    await main('Go to the take').click();
    await expect(tab(room, 'Take')).toHaveAttribute('aria-selected', 'true');
    const approved = (await shot()).keyframes.approval.startFrameId;

    // A changed camera: the frame still shows the old one, and may stay.
    await ok(await request.patch(`${base}/nodes/${previs.id}/shots/p-two/cameras/in-use`, { data: { revision: (await read()).revision, plannedDurationSec: 5 } }));
    await ok(await request.post(`${base}/nodes/${previs.id}/shots/p-two/cameras/in-use/approve`));
    await open('Frame');
    const old = (await openWarnings(room)).getByRole('note').filter({ hasText: 'Frame 2 still shows the old camera' });
    await expect(old.getByRole('button', { name: 'Make it again' })).toBeEnabled();
    await look(page, 'frame-older');
    await old.getByRole('button', { name: 'Keep frame 2' }).click();
    await expectWarning(room, 'Frame 2 still shows the old camera', false);
    await expect(main('Go to the take')).toBeVisible();
    expect((await shot()).keyframes.approval.startFrameId).toBe(approved);
    expect((await shot()).keyframes.takes.filter((take: any) => take.which === 'start')).toHaveLength(2);
  } finally {
    await new Promise<void>((resolve) => provider.close(() => resolve()));
  }
});

test('Plan: other ways wait for a choice, undo in one step and leave a failed request saved', async ({ page, request, project, ports }) => {
  test.setTimeout(90_000);
  const ways = [
    { title: 'By the lamp', action: 'Mara waits in the light.', notes: 'Warm light.', shotType: 'CU', seenFrom: 'shoulder', movement: 'push_in', duration: 4 },
    { title: 'A still moment', action: 'Mara stands waiting.', notes: '', shotType: 'MS', movement: 'static', duration: 3 },
    { title: 'In the shadows', action: 'Mara waits beside the lamp.', notes: '', shotType: 'MCU', movement: 'pull_out', duration: 5 },
  ];
  let answer!: () => void;
  const wait = new Promise<void>(resolve => { answer = resolve; });
  let fail = false;
  const model = await fakeLanguageModel(ports.language, async () => {
    await wait;
    if (fail) throw new Error('Offline');
    return { ways };
  });
  try {
    const { base, ok, read, plan, camera, room, open, scene, mara, tomas } = await setUp(page, request, project);
    const [first, second] = (await read()).nodes[scene.id].shotList;
    await ok(await request.patch(`${base}/nodes/${scene.id}`, { data: { shotList: [
      { ...first, lens: '35mm', subjectAssetIds: [mara.id, tomas.id], beatIds: ['sc_cabin_action'] }, second,
    ] } }));
    await ok(await request.patch(`${base}/ai/action-models`, { data: { revision: (await read()).revision, action: 'shotList.refine', modelId: 'engine:ollama' } }));
    await open('Plan');
    await room.getByLabel('Import a sketch').setInputFiles(png);
    await expect(room.getByText('Sketch 1', { exact: true })).toBeVisible();
    const before = await plan();
    const approved = await camera();
    const trigger = room.getByRole('button', { name: 'Other ways to film it' });
    const panel = page.getByRole('dialog', { name: 'Other ways to film it' });
    await trigger.click();
    await expect(panel).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await trigger.click();
    await panel.getByLabel('Say what you want').fill('Make it lonelier');
    expect(model.prompts).toHaveLength(0);
    await panel.getByRole('button', { name: 'Suggest three ways' }).click();
    await expect(panel.getByText(/Reading the scene/)).toBeVisible();
    await panel.getByRole('button', { name: 'Cancel' }).click();
    await panel.getByRole('button', { name: 'Suggest three ways' }).click();
    await expect(panel.getByText(/Reading the scene/)).toBeVisible();
    await panel.getByRole('button', { name: 'Done' }).click();
    await expect(room.getByRole('button', { name: 'Finding other ways…' })).toBeVisible();
    before.notes = 'Keep the glow.';
    await room.getByLabel('How it should look').fill(before.notes);
    // The answer arrives while another shot is open, and waits at its own.
    await openShot(page, 5, 2);
    await tab(room, 'Plan').click();
    await expect(trigger).toBeVisible();
    answer();
    await page.waitForTimeout(1_000);
    await expect(trigger).toBeVisible();
    await openShot(page, 5, 1);
    await tab(room, 'Plan').click();
    await room.getByRole('button', { name: '3 other ways' }).click();
    await expect(panel.getByText('You changed the plan since. Suggest again for ways that fit it.')).toBeVisible();
    expect(model.prompts[0]).toContain('Make it lonelier');
    await panel.getByRole('button', { name: /By the lamp/ }).click();
    await expect(room.getByLabel('What happens')).toHaveValue(ways[0].action);
    await expect(room.getByText('What happens: Rewritten')).toBeVisible();
    await expect(room.getByLabel('How it should look')).toHaveValue(ways[0].notes);
    await expect(room.getByRole('button', { name: 'Size: Close-up, over the shoulder' })).toBeVisible();
    await expect(room.getByRole('button', { name: 'Camera: Push in' })).toBeVisible();
    await expect(room.getByRole('button', { name: 'Length: 4 s' })).toBeVisible();
    await expectSaved(page);
    const expected = { ...before, ...ways[0], movement: 'Push in' };
    delete expected.title;
    delete expected.lens;
    await expect.poll(plan).toEqual(expected);
    expect(await camera()).toEqual(approved);
    await undoButton(page).click();
    await expect(room.getByLabel('What happens')).toHaveValue(before.action);
    await expectSaved(page);
    expect(await plan()).toEqual(before);
    fail = true;
    await trigger.click();
    const again = panel.getByRole('button', { name: 'Suggest again' });
    await again.click();
    await expect(panel.getByRole('alert')).toHaveText('The selected model could not answer this request.');
    expect(model.prompts.at(-1)).toContain(JSON.stringify(ways.map(way => way.title)));
    await expect(panel.getByLabel('Say what you want')).toHaveValue('Make it lonelier');
    await expect(again).toBeEnabled();
    await expectSaved(page);
    expect(await plan()).toEqual(before);
  } finally {
    answer();
    await model.close();
  }
});
