import { variantFamily } from '../server/src/domain/variantFamilies';
import { execFileSync } from 'node:child_process';
import { test, expect } from './fixtures';

test('one Previs per Scene holds each shot’s camera, and approving a shot creates its Shot', async ({ request, project }) => {
  const root = `/api/projects/${project.id}`;
  const scene = project.nodes.node_scene_1;
  const previsId = 'node_previs_1';
  const add = (data: object) => request.post(`${root}/nodes`, { data });
  const plan = { id: 'handoff-plan', label: 'Opening wide', action: 'Mara steps into the shaft of light.', notes: 'Keep the door in the foreground.',
    shotType: 'WS', lens: '24mm', movement: 'Pan', look: 'L->R', aspectRatio: '4:3' };
  const saved = await request.patch(`${root}/nodes/${scene.id}`, { data: { shotList: [...scene.shotList, plan] } });
  expect(saved.ok(), await saved.text()).toBeTruthy();

  // Asking for a Previs returns the Scene's one Previs, with a record for the plan seeded from it.
  const opened = await add({ stage: 'previs', parentId: scene.id, planId: plan.id });
  expect(opened.ok(), await opened.text()).toBeTruthy();
  const { node: previs, project: withRecord } = await opened.json();
  expect(previs.id).toBe(previsId);
  expect(Object.values(withRecord.nodes).filter((node: any) => node.stage === 'previs' && node.parentId === scene.id)).toHaveLength(1);
  expect(previs.previsShots[plan.id].camera).toMatchObject({ aspectRatio: '4:3', cameraMovement: 'pan', lensFocalLength: '24mm' });
  expect((await add({ stage: 'shot', parentId: previsId })).status()).toBe(422);

  // The set is shared; a shot may block on top of it.
  const set = { objects: [{ name: 'Actor', shape: 'box', color: '#94a3b8', position: [0, 1, 0], size: [1, 2, 1] }] };
  const staged = await request.put(`${root}/nodes/${previsId}/previs-blocking`, { data: { blocking: set, revision: withRecord.revision } });
  expect(staged.ok(), await staged.text()).toBeTruthy();
  const approve = () => request.post(`${root}/nodes/${previsId}/shots/${plan.id}/approve`);
  const approval = await approve();
  expect(approval.ok(), await approval.text()).toBeTruthy();
  const { project: approved, shotId } = await approval.json();
  const first = approved.nodes[previsId].previsShots[plan.id].approvedRehearsal;
  expect(first).toMatchObject({ blocking: set, aspectRatio: '4:3' });
  expect(first.context.panel).toMatchObject({ action: plan.action });
  expect(approved.nodes[shotId]).toMatchObject({ parentId: previsId, sourceRehearsal: first });
  expect(approved.nodes[scene.id].shotList.find((entry: any) => entry.id === plan.id).linkedShotId).toBe(shotId);

  const shotBlocking = { objects: [{ ...set.objects[0], endPosition: [1.5, 1, 0] }] };
  const marked = await request.put(`${root}/nodes/${previsId}/previs-blocking`, { data: { blocking: shotBlocking, planId: plan.id, revision: approved.revision } });
  expect(marked.ok(), await marked.text()).toBeTruthy();
  const afterMarks = (await marked.json()).project;
  expect(afterMarks.nodes[previsId].previsBlocking).toEqual(set);
  expect(afterMarks.nodes[previsId].previsShots[plan.id].blocking).toEqual(shotBlocking);
  const timed = await request.patch(`${root}/nodes/${previsId}/shots/${plan.id}`, { data: { revision: afterMarks.revision, plannedDurationSec: 5 } });
  expect(timed.ok(), await timed.text()).toBeTruthy();
  const revisedResponse = await approve();
  const revised = (await revisedResponse.json()).project;
  expect(revised.nodes[previsId].previsShots[plan.id].approvedRehearsal).toMatchObject({ durationSec: 5, blocking: shotBlocking });
  // The Shot keeps the revision its keyframes were drawn over until it is updated from the new one.
  expect(revised.nodes[shotId].sourceRehearsal).toEqual(first);

  // Removing a plan with a Shot is refused; the shot's Previs record goes with a removed plan.
  expect((await request.patch(`${root}/nodes/${scene.id}`, { data: { shotList: [] } })).status()).toBe(409);
});

test('rendered video takes stay inside Shot and preference does not edit the timeline', async ({ page, request, project }) => {
  const root = `/api/projects/${project.id}`;
  const shot = project.nodes.node_shot_01;
  const take = project.nodes.node_footage_01;
  const bytes = execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=160x90:r=24:d=2',
    '-c:v', 'libx264', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4', 'pipe:1']);
  const upload = await request.post(`${root}/nodes/${take.id}/media?filename=test.mp4&start=0&duration=2`, {
    headers: { 'Content-Type': 'application/octet-stream' }, data: bytes,
  });
  expect(upload.ok(), await upload.text()).toBeTruthy();
  const before = (await upload.json()).project;
  const preferred = await request.post(`${root}/nodes/${shot.id}/prefer-video-take`, { data: { takeId: take.id } });
  expect(preferred.ok(), await preferred.text()).toBeTruthy();
  const updated = (await preferred.json()).project;
  expect(updated.timelines).toEqual(before.timelines);
  expect(updated.nodes[shot.id].preferredVideoTakeId).toBe(take.id);

  await page.goto(`/?projectId=${project.id}`);
  const card = page.locator(`.react-flow__node[data-id="${shot.id}"]`);
  await card.getByRole('button', { name: 'Open in panel', exact: true }).press('Enter');
  const inspector = page.getByRole('region', { name: 'Selected node inspector' });
  await inspector.getByRole('tab', { name: 'Takes (1)', exact: true }).click();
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

  await page.goto(`/?projectId=${project.id}`);
  await page.locator(`.react-flow__node[data-id="${previsId}"]`).getByRole('button', { name: 'Open in panel', exact: true }).press('Enter');
  const inspector = page.getByRole('region', { name: 'Selected node inspector' });
  const shots = inspector.getByTestId('previs-shots');
  await expect(shots.getByRole('button')).toHaveCount(scene.shotList.length + 1);
  for (const tab of ['Assets', 'Export']) await expect(inspector.getByRole('tab', { name: tab, exact: true })).toHaveCount(0);
  await expect(inspector.getByRole('button', { name: 'Use in timeline' })).toHaveCount(0);
  await shots.getByRole('button', { name: /Key insert/ }).click();
  await expect(shots.getByRole('button', { name: /Key insert/, pressed: true })).toBeVisible();

  await inspector.getByRole('tab', { name: 'Blocking', exact: true }).click();
  await expect(inspector.getByRole('button', { name: 'Edit set' })).toBeVisible();
  await inspector.getByRole('button', { name: 'Edit shot blocking' }).click();
  await inspector.getByRole('button', { name: 'Add stand-in' }).click();
  // Unsaved blocking locks the shot picker.
  await expect(shots.getByRole('button', { name: /Key insert/ })).toBeEnabled();
  await expect(shots.getByRole('button').first()).toBeDisabled();
  await inspector.getByRole('button', { name: 'Cancel', exact: true }).click();

  await inspector.getByRole('tab', { name: 'Camera', exact: true }).click();
  await expect(inspector.getByRole('combobox', { name: 'Movement', exact: true })).toBeVisible();
  const approval = page.waitForResponse(response => response.url().endsWith(`/nodes/${previsId}/shots/${second.id}/approve`));
  await inspector.getByRole('button', { name: 'Approve · create Shot' }).click();
  const response = await approval;
  expect(response.ok(), await response.text()).toBeTruthy();
  const { shotId } = await response.json();
  await expect(page.getByText('Rehearsal approved · Shot created', { exact: true })).toBeVisible();
  await expect(shots.getByRole('button', { name: /Key insert.*Approved/ })).toBeVisible();
  await expect.poll(async () => (await (await request.get(root)).json()).nodes[previsId].previsShots[second.id].approvedRehearsal?.frames?.startUrl)
    .toMatch(/^assets\/rehearsal\//);
  await expect(inspector.getByRole('button', { name: 'Open Shot' })).toBeVisible();
  expect(shotId).toBeTruthy();
  // The panel starts a new shot from the server's seed, so the editor's autosave has nothing to overwrite.
  await page.waitForTimeout(3000);
  const settled = (await (await request.get(root)).json()).nodes[previsId].previsShots[second.id];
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

  await page.goto(`/?projectId=${project.id}`);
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

test('a Previs variant re-rehearses the Scene and an approved alternative can take over the same Shot', async ({ page, request, project }) => {
  const root = `/api/projects/${project.id}`;
  const scene = project.nodes.node_scene_1;
  const planId = scene.shotList[0].id;
  const previsId = 'node_previs_1';
  const shot = project.nodes[scene.shotList[0].linkedShotId];
  const original = project.nodes[previsId].previsShots[planId].approvedRehearsal;
  expect(shot.sourceRehearsal.id).toBe(original.id);

  await page.goto(`/?projectId=${project.id}`);
  await page.locator(`.react-flow__node[data-id="${previsId}"]`).getByRole('button', { name: 'Open in panel', exact: true }).press('Enter');
  const inspector = page.getByRole('region', { name: 'Selected node inspector' });
  const branchResponse = page.waitForResponse(response => response.url().endsWith('/api/tree/branch'));
  await inspector.getByRole('button', { name: 'Create variant', exact: true }).click();
  const branched = await branchResponse;
  expect(branched.ok(), await branched.text()).toBeTruthy();
  const { node: variant, project: afterBranch } = await branched.json();
  expect(variantFamily(afterBranch.nodes, previsId).map(node => node.id)).toEqual([previsId, variant.id]);
  // The variant copies the set, light and cameras, but approves nothing yet.
  expect(variant.previsBlocking).toEqual(afterBranch.nodes[previsId].previsBlocking);
  expect(variant.previsShots[planId].approvedRehearsal).toBeUndefined();
  expect(afterBranch.nodes[shot.id].sourceRehearsal).toEqual(original);

  const setDetail = await request.patch(`${root}/nodes/${variant.id}`, { data: { previsDetailLevel: 'look' } });
  expect(setDetail.ok(), await setDetail.text()).toBeTruthy();
  const approved = await request.post(`${root}/nodes/${variant.id}/shots/${planId}/approve`);
  expect(approved.ok(), await approved.text()).toBeTruthy();
  const { project: withAlternative, shotId } = await approved.json();
  expect(shotId).toBe(shot.id);
  const alternative = withAlternative.nodes[variant.id].previsShots[planId].approvedRehearsal;
  expect(alternative).toMatchObject({ detailLevel: 'look' });
  const switched = await request.post(`${root}/nodes/${shot.id}/pull-rehearsal`, { data: { previsId: variant.id, rehearsalId: alternative.id } });
  expect(switched.ok(), await switched.text()).toBeTruthy();
  const afterSwitch = (await switched.json()).project;
  expect(afterSwitch.nodes[shot.id]).toMatchObject({ parentId: variant.id, sourceRehearsal: alternative });
  expect(afterSwitch.nodes[previsId].previsShots[planId].approvedRehearsal).toEqual(original);
  expect(afterSwitch.timelines).toEqual(afterBranch.timelines);
});
