import { variantFamily } from '../server/src/domain/variantFamilies';
import { execFileSync } from 'node:child_process';
import { test, expect } from './fixtures';

test('a storyboard panel owns one rehearsal and a Shot copies the approved revision', async ({ request, project }) => {
  const root = `/api/projects/${project.id}`;
  const scene = Object.values(project.nodes).find((entry: any) => entry.stage === 'scene') as { id: string };
  const add = (data: object) => request.post(`${root}/nodes`, { data });
  const boardResponse = await add({ stage: 'storyboard', parentId: scene.id, title: 'Rehearsal board' });
  expect(boardResponse.ok(), await boardResponse.text()).toBeTruthy();
  const { node: board } = await boardResponse.json();
  const panels = [{ id: 'handoff-panel', label: 'Opening wide', beat: 'Mara steps into the shaft of light.', notes: 'Keep the door in the foreground.', duration: 4,
    shotSize: 'WS', lens: '24mm', movement: 'Pan', eyeline: 'L to R', dialogueCue: 'SFX: Footsteps', aspectRatio: '4:3' }];
  const saved = await request.patch(`${root}/nodes/${board.id}`, { data: { storyboardPanels: panels } });
  expect(saved.ok(), await saved.text()).toBeTruthy();

  expect((await add({ stage: 'shot', parentId: board.id })).status()).toBe(400);
  const createPrevis = () => add({ stage: 'previs', parentId: board.id, storyboardPanelId: panels[0].id, plannedDurationSec: 4 });
  const previsResponse = await createPrevis();
  expect(previsResponse.ok(), await previsResponse.text()).toBeTruthy();
  const { node: previs, project: withPrevis } = await previsResponse.json();
  expect(previs.shotContextOverrides).toMatchObject({
    aspectRatio: '4:3', cameraMovement: 'pan', shotType: 'wide_establishing', lensFocalLength: '24mm',
  });
  expect((await (await createPrevis()).json()).node.id).toBe(previs.id);
  const createShot = () => add({ stage: 'shot', parentId: previs.id });
  expect((await createShot()).status()).toBe(422);

  const blocking = { objects: [{ name: 'Actor', shape: 'box', color: '#94a3b8', position: [0, 1, 0], size: [1, 2, 1] }] };
  const staged = await request.put(`${root}/nodes/${scene.id}/previs-blocking`, { data: { blocking, revision: withPrevis.revision } });
  expect(staged.ok(), await staged.text()).toBeTruthy();
  const approve = () => request.post(`${root}/nodes/${previs.id}/approve-rehearsal`);
  const approval = await approve();
  expect(approval.ok(), await approval.text()).toBeTruthy();
  const first = (await approval.json()).project.nodes[previs.id].approvedRehearsal;
  expect(first.blocking).toEqual(blocking);
  expect(first.aspectRatio).toBe('4:3');
  expect(first.context.panel).toMatchObject({ beat: panels[0].beat, dialogueCue: 'SFX: Footsteps', eyeline: 'L to R' });
  expect(first.action).toContain('Keep the door in the foreground.');
  const revisedPanel = { ...panels[0], beat: 'Mara stops at the threshold.', linkedPrevisId: previs.id };
  expect((await request.patch(`${root}/nodes/${board.id}`, { data: { storyboardPanels: [revisedPanel] } })).ok()).toBeTruthy();
  expect((await createShot()).status()).toBe(422);
  expect((await request.patch(`${root}/nodes/${board.id}`, { data: { storyboardPanels: [{ ...panels[0], linkedPrevisId: previs.id }] } })).ok()).toBeTruthy();

  const shotResponse = await createShot();
  expect(shotResponse.ok(), await shotResponse.text()).toBeTruthy();
  const { node: shot, project: withShot } = await shotResponse.json();
  expect(shot.sourceRehearsal).toEqual(first);
  expect(withShot.nodes[board.id].storyboardPanels[0].linkedShotId).toBe(shot.id);
  expect((await (await createShot()).json()).node.id).toBe(shot.id);
  const shotBlocking = { objects: [{ ...blocking.objects[0], endPosition: [1.5, 1, 0] }] };
  const shotMarks = await request.put(`${root}/nodes/${previs.id}/previs-blocking`, { data: { blocking: shotBlocking, revision: withShot.revision } });
  expect(shotMarks.ok(), await shotMarks.text()).toBeTruthy();
  const newMarks = (await shotMarks.json()).project;
  expect(newMarks.nodes[scene.id].previsBlocking).toEqual(blocking);
  const edited = await request.patch(`${root}/nodes/${previs.id}`, { data: { plannedDurationSec: 5 } });
  expect(edited.ok(), await edited.text()).toBeTruthy();
  const revised = (await (await approve()).json()).project;
  expect(revised.nodes[previs.id].approvedRehearsal.durationSec).toBe(5);
  expect(revised.nodes[previs.id].approvedRehearsal.blocking).toEqual(shotBlocking);
  expect(revised.nodes[shot.id].sourceRehearsal).toEqual(first);
  const removedPanel = await request.patch(`${root}/nodes/${board.id}`, { data: { storyboardPanels: [] } });
  expect(removedPanel.status()).toBe(409);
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
  await card.getByRole('button', { name: 'Open HUD', exact: true }).press('Enter');
  const inspector = page.getByRole('region', { name: 'Selected node inspector' });
  await inspector.getByRole('tab', { name: 'Takes (1)', exact: true }).click();
  await expect(inspector.getByRole('button', { name: 'Take 1 · Preferred' })).toBeVisible();
  await expect(page.locator(`.react-flow__node[data-id="${take.id}"]`)).toHaveCount(0);
});

test('placing an approved rehearsal preserves the clip trim and pins its revision', async ({ request, project }) => {
  const root = `/api/projects/${project.id}`;
  const shot = project.nodes.node_shot_01;
  const previs = project.nodes[shot.parentId];
  const cutId = project.activeWorkingCutId;
  const cut = project.timelines[cutId];
  const clip = { id: 'rehearsal-placement', shotId: shot.id, sceneId: shot.sceneId, sourceStartSec: 0.5, frames: 24, volume: 0.75 };
  const edited = await request.patch(`${root}/timelines/${cutId}`, {
    data: { revision: project.revision, document: { ...cut, sequence: [clip] } },
  });
  expect(edited.ok(), await edited.text()).toBeTruthy();
  const before = (await edited.json()).project;
  const duration = previs.approvedRehearsal.durationSec;
  const bytes = execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `color=c=gray:s=160x90:r=24:d=${duration}`,
    '-c:v', 'libx264', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4', 'pipe:1']);
  const baked = await request.post(`${root}/nodes/${previs.id}/place-rehearsal?placementId=${clip.id}&rehearsalId=${previs.approvedRehearsal.id}&revision=${before.revision}`, {
    headers: { 'Content-Type': 'application/octet-stream' }, data: bytes,
  });
  expect(baked.ok(), await baked.text()).toBeTruthy();
  const { project: after } = await baked.json();
  const placed = after.timelines[cutId].sequence[0];
  expect(placed).toMatchObject(clip);
  expect(after.nodes[placed.sourceId].sourceRehearsal).toEqual(previs.approvedRehearsal);
  expect(after.timelines[cutId].layers).toEqual(before.timelines[cutId].layers);
});

test('Previs HUD renders a saved rehearsal into its timeline clip', async ({ page, request, project }) => {
  const root = `/api/projects/${project.id}`;
  const shot = project.nodes.node_shot_01;
  const previs = project.nodes[shot.parentId];
  const cutId = project.activeWorkingCutId;
  const clip = { id: 'rehearsal-from-hud', shotId: shot.id, sceneId: shot.sceneId, sourceStartSec: 0, frames: 12, volume: 1 };
  const trimmed = await request.patch(`${root}/nodes/${previs.id}`, { data: { plannedDurationSec: 1 } });
  expect(trimmed.ok(), await trimmed.text()).toBeTruthy();
  const { project: draft } = await trimmed.json();
  const blocking = {
    camera: { subjects: ['Coupe'], angle: 'high', side: 'rear', follow: true },
    objects: [{
      name: 'Performer', kind: 'actor', material: 'fabric', shape: 'box', color: '#94a3b8',
      position: [0, 0.9, 0], endPosition: [0.6, 0.9, 0], size: [0.5, 1.8, 0.4],
    }, {
      name: 'Coupe', kind: 'vehicle', shape: 'box', color: '#b32c28',
      position: [-1, 0.7, 0], size: [1.8, 1.4, 4.4],
      motion: [{ at: 0, position: [-1, 0.7, 0] }, { at: 0.6, position: [-1, 0.7, 3] }],
    }],
  };
  const staged = await request.put(`${root}/nodes/${previs.id}/previs-blocking`, {
    data: { blocking, revision: draft.revision },
  });
  expect(staged.ok(), await staged.text()).toBeTruthy();
  const approval = await request.post(`${root}/nodes/${previs.id}/approve-rehearsal`);
  expect(approval.ok(), await approval.text()).toBeTruthy();
  const approved = (await approval.json()).project;
  const edited = await request.patch(`${root}/timelines/${cutId}`, {
    data: { revision: approved.revision, document: { ...approved.timelines[cutId], sequence: [clip] } },
  });
  expect(edited.ok(), await edited.text()).toBeTruthy();
  await page.goto(`/?projectId=${project.id}`);
  await page.locator(`.react-flow__node[data-id="${previs.id}"]`).getByRole('button', { name: 'Open HUD', exact: true }).press('Enter');
  const inspector = page.getByRole('region', { name: 'Selected node inspector' });
  await expect(inspector.getByText('Storyboard reference', { exact: true })).toBeVisible();
  await inspector.getByRole('tab', { name: 'Camera', exact: true }).click();
  await expect(inspector.getByRole('combobox', { name: 'Movement', exact: true })).toBeVisible();
  await inspector.getByRole('tab', { name: 'Blocking', exact: true }).click();
  await expect(inspector.getByRole('button', { name: 'Edit scene blocking' })).toBeVisible();
  await inspector.getByRole('button', { name: 'Edit shot blocking' }).click();
  await expect(inspector.getByRole('combobox', { name: 'Camera angle' })).toBeVisible();
  await expect(inspector.getByRole('group', { name: 'Action mark 2 (m)' }).getByLabel('Time (s)')).toHaveValue('0.6');
  await inspector.getByRole('button', { name: 'Add stand-in' }).click();
  await inspector.getByRole('button', { name: 'Add end mark' }).click();
  await expect(inspector.getByRole('group', { name: 'End mark (m)' })).toHaveCount(2);
  await inspector.getByRole('button', { name: 'Cancel', exact: true }).click();
  const detailLevel = inspector.getByRole('combobox', { name: 'Detail level', exact: true });
  await detailLevel.click();
  await page.getByRole('option', { name: 'Look', exact: true }).click();
  const newApproval = page.waitForResponse(response => response.url().endsWith('/approve-rehearsal'));
  await inspector.getByRole('button', { name: 'Approve new revision' }).click();
  const response = await newApproval;
  expect(response.ok(), await response.text()).toBeTruthy();
  const { project: revised } = await response.json();
  const rehearsal = revised.nodes[previs.id].approvedRehearsal;
  expect(rehearsal).toMatchObject({ detailLevel: 'look', blocking, durationSec: 1 });
  await expect(page.getByText('Rehearsal approved', { exact: true })).toBeVisible();
  await inspector.getByRole('button', { name: 'Use in timeline' }).click();
  await expect.poll(async () => {
    const current = await (await request.get(root)).json();
    const placed = current.timelines[cutId].sequence.find((entry: { id: string }) => entry.id === clip.id);
    return current.nodes[placed?.sourceId]?.sourceRehearsal?.id;
  }, { timeout: 12000 }).toBe(rehearsal.id);
});

test('the Previs prototype gallery compares three cards and HUDs', async ({ page }) => {
  await page.goto('/prototypes');
  await page.getByRole('navigation', { name: 'Node types' }).getByRole('button', { name: /^Previs/ }).click();
  await expect(page.getByRole('tab', { name: 'Staging', exact: true })).toBeVisible();
  await page.getByText('B · Match the board', { exact: true }).click();
  await expect(page.getByRole('tab', { name: 'Compare frames' })).toBeVisible();
  await page.getByRole('tab', { name: 'Revision', exact: true }).click();
  await expect(page.getByText('Storyboard 1B frame redrawn', { exact: true })).toBeVisible();
  await page.getByText('C · Timing-first', { exact: true }).click();
  await expect(page.getByRole('tab', { name: 'Rehearsal', exact: true })).toBeVisible();
});

test('each panel has its own Previs family and an approved alternative can take over the same Shot', async ({ page, request, project }) => {
  const root = `/api/projects/${project.id}`;
  const scene = Object.values(project.nodes).find((entry: any) => entry.stage === 'scene') as { id: string };
  const add = async (data: object) => {
    const response = await request.post(`${root}/nodes`, { data });
    expect(response.ok(), await response.text()).toBeTruthy();
    return (await response.json()).node;
  };
  const board = await add({ stage: 'storyboard', parentId: scene.id, title: 'Two-shot board' });
  const panels = [
    { id: 'wide', label: 'Opening wide', beat: 'Mara enters.' },
    { id: 'insert', label: 'Key insert', beat: 'The key turns.' },
  ];
  expect((await request.patch(`${root}/nodes/${board.id}`, { data: { storyboardPanels: panels } })).ok()).toBeTruthy();
  const wide = await add({ stage: 'previs', parentId: board.id, storyboardPanelId: 'wide' });
  const insert = await add({ stage: 'previs', parentId: board.id, storyboardPanelId: 'insert' });
  const approve = async (id: string) => {
    const response = await request.post(`${root}/nodes/${id}/approve-rehearsal`);
    expect(response.ok(), await response.text()).toBeTruthy();
    return (await response.json()).project.nodes[id].approvedRehearsal;
  };
  const setDetail = (id: string, previsDetailLevel: string) =>
    request.patch(`${root}/nodes/${id}`, { data: { previsDetailLevel } });
  const staged = await setDetail(wide.id, 'staging');
  expect(staged.ok(), await staged.text()).toBeTruthy();
  const original = await approve(wide.id);
  expect(original.detailLevel).toBe('staging');
  const shot = await add({ stage: 'shot', parentId: wide.id });

  await page.goto(`/?projectId=${project.id}`);
  const card = page.locator(`.react-flow__node[data-id="${wide.id}"]`);
  await card.getByRole('button', { name: 'Open HUD', exact: true }).press('Enter');
  const inspector = page.getByRole('region', { name: 'Selected node inspector' });
  const branchResponse = page.waitForResponse(response => response.url().endsWith('/api/tree/branch'));
  await inspector.getByRole('button', { name: 'Create variant', exact: true }).click();
  const branched = await branchResponse;
  expect(branched.ok(), await branched.text()).toBeTruthy();
  const { node: variant, project: afterBranch } = await branched.json();
  expect(variantFamily(afterBranch.nodes, wide.id).map(node => node.id)).toEqual([wide.id, variant.id]);
  expect(variantFamily(afterBranch.nodes, insert.id).map(node => node.id)).toEqual([insert.id]);
  expect(variant.approvedRehearsal).toBeUndefined();
  expect(variant.previsDetailLevel).toBe('staging');
  expect(afterBranch.nodes[shot.id].sourceRehearsal).toEqual(original);
  expect(afterBranch.nodes[board.id].storyboardPanels.map((item: any) => item.linkedPrevisId)).toEqual([wide.id, insert.id]);

  const wire = (id: string) => page.locator(`.react-flow__edge[data-id="e-${board.id}-${id}"]`);
  await expect(wire(wide.id)).toHaveCount(1);
  await expect(wire(insert.id)).toHaveCount(1);
  await expect(wire(variant.id)).toHaveCount(0);

  const variantStaging = await approve(variant.id);
  const otherPanel = await approve(insert.id);
  expect(otherPanel.detailLevel).toBe('blocking');
  const pull = (previsId: string, rehearsalId: string) =>
    request.post(`${root}/nodes/${shot.id}/pull-rehearsal`, { data: { previsId, rehearsalId } });
  expect((await pull(insert.id, otherPanel.id)).status()).toBe(409);
  expect((await setDetail(variant.id, 'invalid')).ok()).toBeFalsy();
  const detailed = await setDetail(variant.id, 'look');
  expect(detailed.ok(), await detailed.text()).toBeTruthy();
  expect((await pull(variant.id, variantStaging.id)).status()).toBe(409);
  const alternative = await approve(variant.id);
  expect(alternative).toMatchObject({
    detailLevel: 'look',
    camera: variantStaging.camera,
    durationSec: variantStaging.durationSec,
  });
  expect((await add({ stage: 'shot', parentId: variant.id })).id).toBe(shot.id);
  const switched = await pull(variant.id, alternative.id);
  expect(switched.ok(), await switched.text()).toBeTruthy();
  const afterSwitch = (await switched.json()).project;
  expect(afterSwitch.nodes[shot.id]).toMatchObject({ parentId: variant.id, sourceRehearsal: alternative });
  expect(afterSwitch.nodes[wide.id].approvedRehearsal).toEqual(original);
  expect(afterSwitch.nodes[wide.id].previsDetailLevel).toBe('staging');
  expect(afterSwitch.timelines).toEqual(afterBranch.timelines);
  const activated = await request.post(`${root}/nodes/${variant.id}/activate-variant`, {
    data: { revision: afterSwitch.revision },
  });
  expect(activated.ok(), await activated.text()).toBeTruthy();
  await page.reload();
  await expect(wire(wide.id)).toHaveCount(0);
  await expect(wire(insert.id)).toHaveCount(1);
  await expect(wire(variant.id)).toHaveCount(1);

});
