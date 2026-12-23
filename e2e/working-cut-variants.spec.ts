import {timelineScenes,replaceTimelineScenes} from '../server/src/domain/timeline';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createShotFromPanel, expect, test, writeScriptScenes } from './fixtures';

test('cut versions copy, switch and delete from the timeline dropdown, and survive playback and reload', async ({ request, page, scratch }, info) => {
  page.setDefaultTimeout(9000);
  const created = await request.post('/api/projects/create', { data: {
    basePresetId: 'naturalist_doc',
    name: 'Cut variant QA', path: scratch, emptyDAG: false, ideaPrompt: 'A courier waits on an empty platform.',
    genesisConfig: { branches: [
      { id: 1, title: 'Night Courier', story: 'A courier waits.', aesthetic: 'Editorial 35mm' },
      { id: 2, title: 'The Shortcut', story: 'The courier leaves.', aesthetic: 'Editorial 35mm' },
    ] },
  } });
  expect(created.ok()).toBeTruthy();
  const { project } = await created.json();
  const base = '/api/projects/' + project.id;
  const snapshot = async () => (await request.get(base)).json();
  const node = async (stage: string, parentId: string, title: string) => {
    const response = await request.post(base + '/nodes', { data: { stage, parentId, title } });
    expect(response.ok(), await response.text()).toBeTruthy();
    return (await response.json()).node;
  };

  try {
    const script = await node('script', 'node_story_01', 'Original script');
    const scene = (await writeScriptScenes(request, base, script.id, [{ id: 'sc_station', name: 'Station Arrival' }])).sc_station;
    const shot = await createShotFromPanel(request, base, scene.id, 'Platform wide');
    const take = await node('footage', shot.id, 'Platform take');
    const rawVideo = join(scratch, 'platform.mp4');
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=tan:s=160x90:r=30:d=5',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', rawVideo]);
    const imported = await request.post(base + '/nodes/' + take.id + '/media?filename=platform.mp4&start=0&duration=5',
      { headers: { 'Content-Type': 'application/octet-stream' }, data: await readFile(rawVideo) });
    expect(imported.ok(), await imported.text()).toBeTruthy();
    const videoNode = { id: (await (await request.post(base + '/film-timeline')).json()).project.activeWorkingCutId as string };
    const beforeVideo = await snapshot();
    const membership = await request.patch(base + '/timelines/' + videoNode.id, { data: { revision: beforeVideo.revision, activate: true, document: replaceTimelineScenes(structuredClone(beforeVideo.timelines[videoNode.id]),[{sceneId:scene.sceneId,shots:[]}]) } });
    expect(membership.ok(), await membership.text()).toBeTruthy();
    const initial = await snapshot();
    const originalId = initial.activeSinkNodeId;
    const saved = await request.patch(base + '/scenes/' + scene.sceneId + '/shots', { data: {
      revision: initial.revision, shots: [{ shotId: shot.id, trimStartSec: 0, durationSec: 3, videoTakeId: take.id }],
    } });
    expect(saved.ok()).toBeTruthy();
    const before = await snapshot();
    const duplicate = await request.post(base + '/nodes', { data: { stage: 'assembly', title: 'Another timeline' } });
    expect(duplicate.status()).toBe(400);
    const changed = await request.patch(base + '/scenes/' + scene.sceneId + '/shots', { data: {
      cutId: originalId, revision: before.revision,
      shots: [{ shotId: shot.id, trimStartSec: 1, durationSec: 2 }],
    } });
    expect(changed.ok(), await changed.text()).toBeTruthy();
    const complete = await snapshot();
    expect(timelineScenes(complete.timelines[originalId])[0].shots[0]).toMatchObject({ trimStartSec: 1, durationSec: 2 });
    await page.goto('/?projectId=' + project.id + '&workspace=nodes');
    await expect(page.getByRole('combobox', { name: 'Active Video' })).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('slider', { name: 'Timeline playhead' })).toHaveAttribute('aria-valuemax', '2');
    // Cut versions: copy the open cut from the dropdown, switch between them, then delete the copy.
    await page.getByRole('button', { name: 'Cut version: Cut 1', exact: true }).click();
    await page.getByRole('menuitem', { name: 'New cut version…' }).click();
    await page.getByRole('textbox', { name: 'Cut version name' }).fill('Festival');
    await page.getByRole('button', { name: 'Copy Cut 1', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Cut version: Festival', exact: true })).toBeVisible();
    const festival = (await snapshot()).activeWorkingCutId;
    expect(festival).not.toBe(originalId);
    expect(timelineScenes((await snapshot()).timelines[festival])[0].shots[0]).toMatchObject({ trimStartSec: 1, durationSec: 2 });
    await page.getByRole('button', { name: 'Cut version: Festival', exact: true }).click();
    await page.getByRole('menuitemradio', { name: 'Cut 1', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Cut version: Cut 1', exact: true })).toBeVisible();
    expect((await snapshot()).activeWorkingCutId).toBe(originalId);
    await page.getByRole('button', { name: 'Cut version: Cut 1', exact: true }).click();
    await page.getByRole('menuitemradio', { name: 'Festival', exact: true }).click();
    await page.getByRole('button', { name: 'Cut version: Festival', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Delete…' }).click();
    await page.getByRole('button', { name: 'Delete cut version', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Cut version: Cut 1', exact: true })).toBeVisible();
    expect(Object.keys((await snapshot()).timelines)).toEqual([originalId]);
    await page.getByRole('button', { name: 'Find node', exact: true }).click();
    const find = page.getByRole('textbox', { name: 'Find node' });
    await find.fill('Station Arrival');
    await find.press('Enter');
    const sceneCard = page.locator('.react-flow__node[data-id="' + scene.id + '"]');
    await sceneCard.hover();
    await sceneCard.getByRole('button', { name: 'Open in panel', exact: true }).click();
    const inspector = page.getByRole('region', { name: 'Selected node inspector' });
    await expect(inspector).toBeVisible();
    await inspector.getByRole('button', { name: 'Close panel' }).click();
    await expect(inspector).toHaveCount(0);
    await page.getByRole('button', { name: 'Select Platform wide', exact: true }).click();
    await expect(page.getByRole('slider', { name: 'Trim Platform wide end', exact: true })).toHaveAttribute('aria-valuenow', '2');
    await expect(page.getByLabel('Cut duration (s)')).toHaveCount(0);
    await page.getByRole('button', { name: 'Auto-arrange', exact: true }).click();
    await page.getByRole('banner').getByRole('button', { name: 'History', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Undo auto-arrange', exact: true })).toBeEnabled();
    const arranged = await snapshot();
    expect(arranged.nodes[script.id].position.x).toBeLessThan(arranged.nodes[scene.id].position.x);
    expect(arranged.nodes[scene.id].position.x).toBeLessThan(arranged.nodes[shot.id].position.x);
    expect(arranged.nodes[shot.parentId].position.x).toBeLessThan(arranged.nodes[shot.id].position.x);
    await page.getByRole('button', { name: 'Undo auto-arrange', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Undo auto-arrange', exact: true })).toBeDisabled();
    const redo = page.getByRole('dialog', { name: 'Project history' }).getByRole('button', { name: 'Redo auto-arrange', exact: true });
    await expect(redo).toBeEnabled();
    await redo.click();
    await expect(redo).toBeDisabled();
    await page.keyboard.press('Escape');
    await page.getByRole('textbox', { name: 'Find node' }).fill('Platform wide');
    await page.getByRole('textbox', { name: 'Find node' }).press('Enter');
    await page.screenshot({ path: info.outputPath('working-cut-editor.png'), animations: 'disabled' });
    const state = await snapshot();
    expect(state.activeWorkingCutId).toBe(originalId);
    const delivery = await request.post('/api/export/davinci', { data: { projectId: project.id } });
    expect(delivery.status()).toBe(422);
    expect((await delivery.json()).error).toContain('Platform wide');
    const destination = (await writeScriptScenes(request, base, script.id, [{ id: 'sc_rooftop', name: 'Rooftop' }])).sc_rooftop;
    const destinationShot = await createShotFromPanel(request, base, destination.id, 'Rooftop take owner');
    const beforeReuse = await snapshot();
    const reused = await request.post(base + '/nodes/' + take.id + '/reuse-take', { data: { shotId: destinationShot.id, revision: beforeReuse.revision } });
    expect(reused.ok(), await reused.text()).toBeTruthy();
    const reuseResult = await reused.json();
    expect(reuseResult.node).toMatchObject({ shotId: destinationShot.id, sceneId: destination.sceneId,
      artifacts: { mediaUrl: reuseResult.project.nodes[take.id].artifacts.mediaUrl } });
    const impact = await request.post(base + '/graph-deletion', { data: {
      nodeIds: [scene.id, shot.id], revision: reuseResult.project.revision, action: 'preview',
    } });
    expect(impact.ok()).toBeTruthy();
    const { impact: deletion } = await impact.json();
    expect(deletion.nodes.filter((item: { id: string }) => item.id === shot.id)).toHaveLength(1);
    expect(deletion.retained).toEqual(expect.arrayContaining([expect.objectContaining({ usedBy: ['Platform take'] })]));
    expect(reuseResult.project.nodes[shot.id].parentId).toBe(shot.parentId);
    expect(reuseResult.project.timelines[originalId]).toEqual(beforeReuse.timelines[originalId]);
  } finally {
    await request.post(base + '/remove', { data: { moveToTrash: false } });
  }
});
