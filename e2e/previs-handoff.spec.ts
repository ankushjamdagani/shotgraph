import { cameraOf } from './cameras';
import { activeShot, activeTake } from '../server/src/domain/activeChoices';
import { variantFamily } from '../server/src/domain/variantFamilies';
import { execFileSync } from 'node:child_process';
import { test, expect } from './fixtures';

test('one Previs per Scene holds each shot’s camera, and approving a shot creates its Shot', async ({ request, project }) => {
  const root = `/api/projects/${project.id}`;
  const scene = project.nodes.node_scene_1;
  const previsId = 'node_previs_1';
  const add = (data: object) => request.post(`${root}/nodes`, { data });
  const plan = { id: 'handoff-plan', label: 'Opening wide', action: 'Mara steps into the shaft of light.', notes: 'Keep the door in the foreground.',
    shotType: 'WS', lens: '24mm', movement: 'Pan Right', look: 'L->R', aspectRatio: '4:3' };
  const saved = await request.patch(`${root}/nodes/${scene.id}`, { data: { shotList: [...scene.shotList, plan] } });
  expect(saved.ok(), await saved.text()).toBeTruthy();

  // Asking for a Previs returns the Scene's one Previs, with a record for the plan seeded from it.
  const opened = await add({ stage: 'previs', parentId: scene.id, planId: plan.id });
  expect(opened.ok(), await opened.text()).toBeTruthy();
  const { node: previs, project: withRecord } = await opened.json();
  expect(previs.id).toBe(previsId);
  expect(Object.values(withRecord.nodes).filter((node: any) => node.stage === 'previs' && node.parentId === scene.id)).toHaveLength(1);
  expect(cameraOf(previs.previsShots[plan.id]).camera).toMatchObject({ aspectRatio: '4:3', cameraMovement: 'pan_right', lensFocalLength: '24mm' });
  expect((await add({ stage: 'shot', parentId: previsId })).status()).toBe(422);

  // The set is shared; a shot may block on top of it.
  const set = { objects: [{ name: 'Actor', shape: 'box', color: '#94a3b8', position: [0, 1, 0], size: [1, 2, 1] }] };
  const staged = await request.put(`${root}/nodes/${previsId}/previs-blocking`, { data: { blocking: set, revision: withRecord.revision } });
  expect(staged.ok(), await staged.text()).toBeTruthy();
  const approve = () => request.post(`${root}/nodes/${previsId}/shots/${plan.id}/cameras/in-use/approve`);
  const approval = await approve();
  expect(approval.ok(), await approval.text()).toBeTruthy();
  const { project: approved, shotId } = await approval.json();
  const first = cameraOf(approved.nodes[previsId].previsShots[plan.id]).approvedRehearsal;
  expect(first).toMatchObject({ blocking: set, aspectRatio: '4:3' });
  expect(first.context.panel).toMatchObject({ action: plan.action });
  expect(approved.nodes[shotId]).toMatchObject({ parentId: previsId, sourceRehearsal: first });
  expect(activeShot(approved, scene.id, plan.id)?.id).toBe(shotId);

  const shotBlocking = { objects: [{ ...set.objects[0], endPosition: [1.5, 1, 0] }] };
  const marked = await request.put(`${root}/nodes/${previsId}/shots/${plan.id}/cameras/in-use/blocking`, { data: { blocking: shotBlocking, revision: approved.revision } });
  expect(marked.ok(), await marked.text()).toBeTruthy();
  const afterMarks = (await marked.json()).project;
  expect(afterMarks.nodes[previsId].previsBlocking).toMatchObject(set);
  // The shot stores only what it changed.
  const [change, ...others] = Object.values(cameraOf(afterMarks.nodes[previsId].previsShots[plan.id]).changes.items) as any[];
  expect(change.place.endPosition).toEqual([1.5, 1, 0]);
  expect(others).toHaveLength(0);
  const timed = await request.patch(`${root}/nodes/${previsId}/shots/${plan.id}/cameras/in-use`, { data: { revision: afterMarks.revision, plannedDurationSec: 5 } });
  expect(timed.ok(), await timed.text()).toBeTruthy();
  const revisedResponse = await approve();
  const revised = (await revisedResponse.json()).project;
  expect(cameraOf(revised.nodes[previsId].previsShots[plan.id]).approvedRehearsal).toMatchObject({ durationSec: 5, blocking: shotBlocking });
  // The Shot follows its approved camera at once.
  expect(revised.nodes[shotId].sourceRehearsal).toMatchObject({ durationSec: 5, blocking: shotBlocking });
  expect(revised.nodes[shotId].sourceRehearsal.id).not.toBe(first.id);

  // Removing a plan with a Shot is refused; the shot's Previs record goes with a removed plan.
  expect((await request.patch(`${root}/nodes/${scene.id}`, { data: { shotList: [] } })).status()).toBe(409);
});

test('rendered video takes stay inside Shot, and the open cut keeps the preferred one', async ({ page, request, project }) => {
  const root = `/api/projects/${project.id}`;
  const shot = project.nodes.node_shot_01;
  const take = project.nodes.node_footage_01;
  const bytes = execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=160x90:r=24:d=2',
    '-c:v', 'libx264', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4', 'pipe:1']);
  const upload = await request.post(`${root}/nodes/${take.id}/media?filename=test.mp4&start=0&duration=2`, {
    headers: { 'Content-Type': 'application/octet-stream' }, data: bytes,
  });
  expect(upload.ok(), await upload.text()).toBeTruthy();
    const preferred = await request.post(`${root}/nodes/${shot.id}/prefer-video-take`, { data: { takeId: take.id } });
  expect(preferred.ok(), await preferred.text()).toBeTruthy();
  const updated = (await preferred.json()).project;
  expect(activeTake(updated, shot.id)?.id).toBe(take.id);

  await page.goto(`/?projectId=${project.id}&workspace=nodes`);
  const card = page.locator(`.react-flow__node[data-id="${shot.id}"]`);
  await card.getByRole('button', { name: 'Open in panel', exact: true }).press('Enter');
  const inspector = page.getByRole('region', { name: 'Selected node inspector' });
  await expect(inspector.getByRole('button', { name: 'Take 1 · Preferred' })).toBeVisible();
  await expect(page.locator(`.react-flow__node[data-id="${take.id}"]`)).toHaveCount(0);
});

test('the Previs panel switches shots and approves the one shown', async ({ page, request, project }) => {
  const root = `/api/projects/${project.id}`;
  const scene = project.nodes.node_scene_1;
  const previsId = 'node_previs_1';
  const second = { id: 'second-plan', label: 'Key insert', action: 'The key turns.', notes: '', duration: 1, shotType: 'MS', lens: '50mm' };
  const saved = await request.patch(`${root}/nodes/${scene.id}`, { data: { shotList: [...scene.shotList, second] } });
  expect(saved.ok(), await saved.text()).toBeTruthy();

  await page.goto(`/?projectId=${project.id}&workspace=nodes`);
  await page.locator(`.react-flow__node[data-id="${previsId}"]`).getByRole('button', { name: 'Open in panel', exact: true }).press('Enter');
  const inspector = page.getByRole('region', { name: 'Selected node inspector' });
  const shots = inspector.getByTestId('previs-shots');
  await expect(shots.getByRole('button')).toHaveCount(scene.shotList.length + 1);
  for (const tab of ['Camera', 'Blocking', 'Lighting', 'Assets', 'Export']) await expect(inspector.getByRole('tab', { name: tab, exact: true })).toHaveCount(0);
  await expect(inspector.getByRole('button', { name: 'Use in timeline' })).toHaveCount(0);
  await shots.getByRole('button', { name: /Key insert/ }).click();
  await expect(shots.getByRole('button', { name: /Key insert/, pressed: true })).toBeVisible();

  await inspector.getByRole('slider', { name: 'Rehearsal playhead' }).fill('0.5');
  await inspector.getByRole('button', { name: /Open Previs workspace/ }).click();
  await expect(inspector).toHaveAttribute('data-expanded', 'true');
  await expect(inspector.getByLabel('Camera playhead')).toHaveValue('0.5');

  await inspector.getByRole('tab', { name: 'Set and people', exact: true }).click();
  await inspector.getByRole('button', { name: 'Add set piece' }).click();
  // Unsaved blocking locks the shot picker.
  await expect(shots.getByRole('button', { name: /Key insert/ })).toBeEnabled();
  await expect(shots.getByRole('button').first()).toBeDisabled();
  // It would flag the approved shot, so it waits for a decision instead of saving itself.
  await expect(inspector.getByText(/This changes 1 approved shot\b/)).toBeVisible();
  await inspector.getByRole('button', { name: 'Discard', exact: true }).click();
  await expect(shots.getByRole('button').first()).toBeEnabled();

  await inspector.getByRole('tab', { name: 'Camera', exact: true }).click();
  await expect(inspector.getByRole('combobox', { name: 'Movement', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(inspector).not.toHaveAttribute('data-expanded', 'true');
  const approval = page.waitForResponse(response => new RegExp(`/nodes/${previsId}/shots/${second.id}/cameras/[^/]+/approve$`).test(response.url()));
  await inspector.getByRole('button', { name: 'Approve · create Shot' }).click();
  const response = await approval;
  expect(response.ok(), await response.text()).toBeTruthy();
  const { shotId } = await response.json();
  await expect(page.getByText('Rehearsal approved · Shot created', { exact: true })).toBeVisible();
  await expect(shots.getByRole('button', { name: /Key insert.*Approved/ })).toBeVisible();
  await expect.poll(async () => cameraOf((await (await request.get(root)).json()).nodes[previsId].previsShots[second.id]).approvedRehearsal?.frames?.startUrl)
    .toMatch(/^assets\/rehearsal\//);
  await expect(inspector.getByRole('button', { name: 'Open Shot' })).toBeVisible();
  expect(shotId).toBeTruthy();
  // The panel starts a new shot from the server's seed, so the editor's autosave has nothing to overwrite.
  await page.waitForTimeout(3000);
  const settled = cameraOf((await (await request.get(root)).json()).nodes[previsId].previsShots[second.id]);
  expect(settled.camera.shotType).toBe('medium_shot');
  await expect(shots.getByRole('button', { name: /Key insert.*Approved/ })).toBeVisible();
});

test('the Previs opens full screen with the scene as a strip of shots and plays through them', async ({ page, request, project }) => {
  const root = `/api/projects/${project.id}`;
  const scene = project.nodes.node_scene_1;
  const previsId = 'node_previs_1';
  const last = { id: 'closing-plan', label: 'Door closes', action: 'The door shuts.', notes: '', duration: 1, shotType: 'CU', lens: '50mm' };
  const saved = await request.patch(`${root}/nodes/${scene.id}`, { data: { shotList: [...scene.shotList, last] } });
  expect(saved.ok(), await saved.text()).toBeTruthy();

  await page.goto(`/?projectId=${project.id}&workspace=nodes`);
  await page.locator(`.react-flow__node[data-id="${previsId}"]`).getByRole('button', { name: 'Open in panel', exact: true }).press('Enter');
  const inspector = page.getByRole('region', { name: 'Selected node inspector' });
  await inspector.getByRole('button', { name: 'Open full screen' }).click();
  await expect(inspector).toHaveAttribute('data-expanded', 'true');
  const viewport = inspector.getByRole('region', { name: 'Previs viewport' });
  const strip = viewport.getByTestId('previs-shots');
  await expect(strip.getByRole('button')).toHaveCount(scene.shotList.length + 1);
  await expect(strip).toContainText('Scene ·');

  // The last shot plays to its end and playback stops there: there is no next shot.
  await strip.getByRole('button', { name: /Door closes/ }).click();
  await expect(strip.getByRole('button', { name: /Door closes/, pressed: true })).toBeVisible();
  await viewport.getByRole('button', { name: 'Play scene from here' }).click();
  await expect(viewport.getByRole('button', { name: 'Pause' })).toBeVisible();
  await expect(viewport.getByRole('button', { name: 'Play scene from here' })).toBeVisible({ timeout: 5000 });
  await expect(strip.getByRole('button', { name: /Door closes/, pressed: true })).toBeVisible();

  // The first Escape leaves full screen and keeps the panel open.
  await page.keyboard.press('Escape');
  await expect(inspector).not.toHaveAttribute('data-expanded', 'true');
  await expect(inspector.getByRole('button', { name: 'Open full screen' })).toBeVisible();
});

test('a Previs variant re-rehearses the Scene and gets its own Shot when a camera is approved in it', async ({ page, request, project }) => {
  const root = `/api/projects/${project.id}`;
  const scene = project.nodes.node_scene_1;
  const planId = scene.shotList[0].id;
  const previsId = 'node_previs_1';
  const shot = activeShot(project as any, scene.id, planId) as any;
  const original = cameraOf(project.nodes[previsId].previsShots[planId]).approvedRehearsal;
  expect(shot.sourceRehearsal.id).toBe(original.id);

  await page.goto(`/?projectId=${project.id}&workspace=nodes`);
  await page.locator(`.react-flow__node[data-id="${previsId}"]`).getByRole('button', { name: 'Open in panel', exact: true }).press('Enter');
  const inspector = page.getByRole('region', { name: 'Selected node inspector' });
  const branchResponse = page.waitForResponse(response => response.url().endsWith('/api/tree/branch'));
  await inspector.getByRole('button', { name: 'Open full screen' }).click();
  await inspector.getByLabel('More shot actions').click();
  await inspector.getByRole('button', { name: 'Duplicate scene Previs' }).click();
  const branched = await branchResponse;
  expect(branched.ok(), await branched.text()).toBeTruthy();
  const { node: variant, project: afterBranch } = await branched.json();
  expect(variantFamily(afterBranch.nodes, previsId).map(node => node.id)).toEqual([previsId, variant.id]);
  // The variant copies the set, light and cameras, but approves nothing yet.
  expect(variant.previsBlocking).toEqual(afterBranch.nodes[previsId].previsBlocking);
  expect(cameraOf(variant.previsShots[planId]).approvedRehearsal).toBeUndefined();
  expect(afterBranch.nodes[shot.id].sourceRehearsal).toEqual(original);

  const approved = await request.post(`${root}/nodes/${variant.id}/shots/${planId}/cameras/in-use/approve`);
  expect(approved.ok(), await approved.text()).toBeTruthy();
  const { project: withAlternative, shotId } = await approved.json();
  expect(shotId).not.toBe(shot.id);
  const alternative = cameraOf(withAlternative.nodes[variant.id].previsShots[planId]).approvedRehearsal;
  expect(alternative).toMatchObject({ detailLevel: 'look' });
  expect(withAlternative.nodes[shotId]).toMatchObject({ parentId: variant.id, sourceRehearsal: alternative });
  // The first Previs, its Shot and the cut that plays it are untouched.
  const refused = await request.post(`${root}/nodes/${shot.id}/pull-rehearsal`, { data: { rehearsalId: alternative.id } });
  expect(refused.status()).toBe(409);
  expect(withAlternative.nodes[shot.id]).toMatchObject({ parentId: previsId, sourceRehearsal: original });
  expect(cameraOf(withAlternative.nodes[previsId].previsShots[planId]).approvedRehearsal).toEqual(original);
  expect(withAlternative.timelines).toEqual(afterBranch.timelines);
});

test('canvas Play all advances through the cut and stops after the final shot', async ({ page, request, project }) => {
  const scene = project.nodes.node_scene_1;
  const last = { id: 'last-plan', label: 'Door closes', action: 'The door shuts.', notes: '', duration: 2, shotType: 'CU', lens: '50mm' };
  const shotList = [...scene.shotList.map(plan => ({ ...plan, duration: 1 })), last];
  const saved = await request.patch(`/api/projects/${project.id}/nodes/${scene.id}`, { data: { shotList } });
  expect(saved.ok(), await saved.text()).toBeTruthy();
  await page.goto(`/?projectId=${project.id}&workspace=nodes`);
  const card = page.locator('.react-flow__node[data-id="node_previs_1"]');
  const closing = card.getByRole('button', { name: /Door closes/ });
  await expect(card.locator('header h3')).toHaveText(project.nodes.node_previs_1.title);
  await expect(card.locator('header').getByRole('button', { name: 'Open in panel' })).toHaveCount(0);
  await expect(card.getByText(/God View/i)).toHaveCount(0);
  await expect(card.getByRole('button', { name: 'Open workspace' })).toBeVisible();
  await expect(card.locator('canvas, img[alt="Rehearsal start"]').first()).toBeVisible();
  const blocks = card.locator('button[aria-pressed]');
  expect(await blocks.evaluateAll(items => new Set(items.map(item => item.getBoundingClientRect().top)).size)).toBe(1);
  await expect(closing).toHaveAttribute('aria-pressed', 'false');
  const play = card.getByRole('button', { name: 'Play all' });
  await play.press('Enter');
  await expect(closing).toHaveAttribute('aria-pressed', 'true', { timeout: 15000 });
  await expect(play).toBeVisible();
  await expect(closing).toHaveAttribute('aria-pressed', 'false');
});

test('virtual camera records a move, edits a key and approves the saved path', async ({ page, request, project }) => {
  const root = `/api/projects/${project.id}`;
  const scene = project.nodes.node_scene_1;
  const plan = { id: 'pilot-camera', label: 'Pilot camera', duration: 1, action: 'A door opens.', notes: '', shotType: 'MS', lens: '35mm' };
  const saved = await request.patch(`${root}/nodes/${scene.id}`, { data: { shotList: [...scene.shotList, plan] } });
  expect(saved.ok(), await saved.text()).toBeTruthy();
  await page.goto(`/?projectId=${project.id}&workspace=nodes`);
  const inspector = page.getByRole('region', { name: 'Selected node inspector' });
  const open = async () => {
    await page.locator('.react-flow__node[data-id="node_previs_1"]').getByRole('button', { name: 'Open in panel', exact: true }).press('Enter');
    await inspector.getByTestId('previs-shots').getByRole('button', { name: /Pilot camera/ }).click();
    await inspector.getByRole('button', { name: 'Open full screen' }).click();
  };
  await open();
  const viewport = inspector.getByRole('region', { name: 'Previs viewport' });
  const record = viewport.getByRole('button', { name: 'Record move' });
  await record.click();
  await page.keyboard.down('w');
  await expect(viewport.getByRole('button', { name: 'Stop recording' })).toBeVisible();
  await expect(record).toBeVisible({ timeout: 15000 });
  await page.keyboard.up('w');
  const keys = viewport.getByRole('button', { name: /Camera key at/ });
  await expect(keys).toHaveCount(11);
  await viewport.getByLabel('Timeline zoom').selectOption('2');
  await expect(viewport.getByLabel('Timeline zoom')).toHaveValue('2');
  await viewport.getByText('Simplify path').click();
  await viewport.getByRole('button', { name: /Simplify 11 →/ }).click();
  expect(await keys.count()).toBeLessThan(11);
  await viewport.getByRole('button', { name: 'Undo camera edit' }).click();
  await expect(keys).toHaveCount(11);
  await viewport.getByLabel('Timeline zoom').selectOption('1');
  const camera = viewport.getByRole('group',{ name:'Virtual camera' });
  const height = (await camera.boundingBox())!.height;
  await keys.nth(4).click();
  await expect(inspector.getByLabel('Camera X')).toBeVisible();
  expect((await camera.boundingBox())!.height).toBe(height);
  await viewport.getByText('+ Beat').click();
  await inspector.getByLabel('Beat name').fill('Turn');
  await expect(viewport.getByRole('button',{name:/Beat Turn/})).toBeVisible();
  await inspector.getByText('Delete beat').click();
  await expect(viewport.getByRole('button', { name: 'Edit key' })).toHaveCount(0);
  await inspector.getByLabel('Camera X').fill('1.25');
  const read = async () => cameraOf((await (await request.get(root)).json()).nodes.node_previs_1.previsShots[plan.id]);
  await expect.poll(async () => (await read())?.camera?.path?.keys[4].position[0], { timeout: 15000 }).toBe(1.25);
  const path = (await read()).camera.path;
  expect(path.keys[0].position).not.toEqual(path.keys.at(-1).position);
  await page.reload();
  await open();
  await expect(keys).toHaveCount(11);
  const approval = page.waitForResponse(res => /\/shots\/pilot-camera\/cameras\/[^/]+\/approve$/.test(res.url()));
  await inspector.getByRole('button', { name: 'Approve · create Shot' }).click();
  const result = await approval;
  expect(result.ok(), await result.text()).toBeTruthy();
  await expect.poll(async () => (await read()).approvedRehearsal?.frames?.endUrl, { timeout: 15000 }).toBeTruthy();
  expect((await read()).approvedRehearsal.camera.path).toEqual(path);
});

test('draw a camera move on the set and review lighting in the same workspace', async ({ page, request, project }) => {
  const previs = async () => (await (await request.get(`/api/projects/${project.id}`)).json()).nodes.node_previs_1;
  await page.setViewportSize({ width: 1374, height: 768 });
  await page.goto(`/?projectId=${project.id}&workspace=nodes`);
  const inspector = page.getByRole('region', { name: 'Selected node inspector' });
  await page.locator('.react-flow__node[data-id="node_previs_1"]').getByRole('button', { name: 'Open in panel', exact: true }).press('Enter');
  await inspector.getByRole('button', { name: 'Open full screen' }).click();
  await inspector.getByRole('button', { name: 'Hide inspector' }).click();
  await expect(inspector.getByRole('button', { name: 'Show inspector' })).toHaveAttribute('aria-expanded', 'false');
  await inspector.getByRole('button', { name: 'Show inspector' }).click();
  await expect(inspector.getByRole('button', { name: 'Hide inspector' })).toHaveAttribute('aria-expanded', 'true');
  await inspector.getByRole('button', { name: 'Clean preview' }).click();
  await expect(inspector.getByRole('button', { name: 'Exit preview' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(inspector.getByRole('button', { name: 'Clean preview' })).toBeVisible();
  await expect(inspector).toHaveAttribute('data-expanded', 'true');
  await inspector.getByRole('tab', { name: 'Set and people' }).click();
  await inspector.getByRole('button', { name: 'Draw path' }).click();
  const surface = inspector.getByLabel('Draw camera path');
  const rect = (await surface.boundingBox())!;
  await page.mouse.move(rect.x+rect.width*0.3,rect.y+rect.height*0.65);
  await page.mouse.down();
  await page.mouse.move(rect.x+rect.width*0.65,rect.y+rect.height*0.8,{ steps: 10 });
  await page.mouse.up();
  await expect(inspector.getByRole('button', { name: /Camera key at/ }).first()).toBeVisible();
  await inspector.getByRole('tab', { name: 'Camera', exact: true }).click();
  await expect(inspector.getByText(/Custom path ·/)).toBeVisible();
  // The new path means this shot is no longer approved, so lighting has nothing approved to warn about and saves itself.
  await expect.poll(async () => JSON.stringify((await previs()).previsShots) !== JSON.stringify(project.nodes.node_previs_1.previsShots), { timeout: 15_000 }).toBe(true);
  await inspector.getByRole('tab', { name: 'Light' }).click();
  const rig = inspector.getByRole('region', { name: 'Light rig' });
  await rig.getByRole('button', { name: 'Golden hour' }).click();
  await expect(rig.getByRole('button', { name: 'Golden hour' })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => (await previs()).lightRig?.key.colorK, { timeout: 15_000 }).toBeTruthy();
  await expect(rig.getByRole('button', { name: 'Apply', exact: true })).toHaveCount(0);
  await rig.getByText('Light settings').click();
  await rig.getByLabel('Key color temperature').fill('4000');
  await expect.poll(async () => (await previs()).lightRig?.key.colorK, { timeout: 15_000 }).toBe(4000);
  await expect(inspector.getByRole('tab', { name: 'Camera', exact: true })).toBeEnabled();
});

test('full screen preserves tool and preview, starts at zero and scopes set edits', async ({ page, request, project }) => {
  await page.setViewportSize({ width: 809, height: 768 });
  const root = `/api/projects/${project.id}`;
  const scene = project.nodes.node_scene_1;
  const plan = { id: 'scope-shot', label: 'Closing two shot', duration: 1.75, action: 'Mara turns.', notes: '', shotType: 'MS' };
  const saved = await request.patch(`${root}/nodes/${scene.id}`, { data: { shotList: [...scene.shotList, plan] } });
  expect(saved.ok(), await saved.text()).toBeTruthy();
  const read = async () => (await (await request.get(root)).json()).nodes.node_previs_1;
  const before = await read();
  await page.goto(`/?projectId=${project.id}&workspace=nodes`);
  const panel = page.getByRole('region', { name: 'Selected node inspector' });
  await page.locator('.react-flow__node[data-id="node_previs_1"]').getByRole('button', { name: 'Open in panel', exact: true }).press('Enter');
  await panel.getByRole('button', { name: 'Open full screen' }).click();
  const names = panel.getByLabel('Names', { exact: true });
  await expect(names).toHaveValue('auto');
  await expect(names.locator('option')).toHaveText(['Auto', 'All', 'Hidden']);
  await names.selectOption('all');
  await expect(names).toHaveValue('all');
  await names.selectOption('hidden');
  await expect(names).toHaveValue('hidden');
  const button = (name: string) => panel.getByRole('button', { name, exact: true });
  await panel.getByRole('tab', { name: 'Light' }).click();
  await expect(button('Record move')).toHaveCount(0);
  if (await button('Customize lighting').isVisible()) await button('Customize lighting').click();
  await panel.getByText('Light settings').click();
  await panel.getByLabel('Key color temperature').fill('4100');
  await panel.getByTestId('previs-shots').getByRole('button', {name:/Closing two shot/}).click();
  await panel.getByText('Light settings').click();
  await expect(panel.getByLabel('Key color temperature')).toHaveValue('4100');
  await expect(panel.getByLabel('Camera playhead')).toHaveValue('0');
  await expect(panel.getByRole('status').first()).toContainText('Not started');
  await expect.poll(async () => (await read()).lightRig?.key.colorK).toBe(4100);
  await panel.getByRole('tab', {name:'Set and people'}).click();
  const pieces = before.previsBlocking?.objects.length ?? 0;
  // A set piece belongs to every shot, a person to this one.
  await button('Add set piece').click();
  await button('Apply to all shots').click();
  await expect.poll(async () => (await read()).previsBlocking?.objects.length).toBe(pieces + 1);
  const set = (await read()).previsBlocking;
  await expect(button('Add person')).toBeEnabled();
  await button('Add person').click();
  const represents = panel.getByRole('combobox', { name: 'Represents', exact: true });
  await expect(represents).toBeVisible();
  await expect(represents).toHaveValue('');
  await expect.poll(async () => cameraOf((await read()).previsShots[plan.id])?.changes?.added?.length).toBe(1);
  expect((await read()).previsBlocking).toEqual(set);
});
