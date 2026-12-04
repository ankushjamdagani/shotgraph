import { execFileSync } from 'node:child_process';
import { test, expect } from './fixtures';

test('a storyboard panel owns one rehearsal and a Shot copies the approved revision', async ({ request, project }) => {
  const root = `/api/projects/${project.id}`;
  const scene = Object.values(project.nodes).find((entry: any) => entry.stage === 'scene') as { id: string };
  const add = (data: object) => request.post(`${root}/nodes`, { data });
  const boardResponse = await add({ stage: 'storyboard', parentId: scene.id, title: 'Rehearsal board' });
  expect(boardResponse.ok(), await boardResponse.text()).toBeTruthy();
  const { node: board } = await boardResponse.json();
  const panels = [{ id: 'handoff-panel', label: 'Opening wide', beat: '', duration: 4 }];
  const saved = await request.patch(`${root}/nodes/${board.id}`, { data: { storyboardPanels: panels } });
  expect(saved.ok(), await saved.text()).toBeTruthy();

  expect((await add({ stage: 'shot', parentId: board.id })).status()).toBe(400);
  const createPrevis = () => add({ stage: 'previs', parentId: board.id, storyboardPanelId: panels[0].id, plannedDurationSec: 4 });
  const previsResponse = await createPrevis();
  expect(previsResponse.ok(), await previsResponse.text()).toBeTruthy();
  const { node: previs, project: withPrevis } = await previsResponse.json();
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

  const shotResponse = await createShot();
  expect(shotResponse.ok(), await shotResponse.text()).toBeTruthy();
  const { node: shot, project: withShot } = await shotResponse.json();
  expect(shot.sourceRehearsal).toEqual(first);
  expect(withShot.nodes[board.id].storyboardPanels[0].linkedShotId).toBe(shot.id);
  expect((await (await createShot()).json()).node.id).toBe(shot.id);
  const edited = await request.patch(`${root}/nodes/${previs.id}`, { data: { plannedDurationSec: 5 } });
  expect(edited.ok(), await edited.text()).toBeTruthy();
  const revised = (await (await approve()).json()).project;
  expect(revised.nodes[previs.id].approvedRehearsal.durationSec).toBe(5);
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
  await inspector.getByRole('button', { name: 'Video takes (1)' }).click();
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
  await inspector.getByRole('button', { name: 'Use in timeline' }).click();
  await expect.poll(async () => {
    const current = await (await request.get(root)).json();
    const placed = current.timelines[cutId].sequence.find((entry: { id: string }) => entry.id === clip.id);
    return current.nodes[placed?.sourceId]?.sourceRehearsal?.id;
  }, { timeout: 12000 }).toBe(approved.nodes[previs.id].approvedRehearsal.id);
});
