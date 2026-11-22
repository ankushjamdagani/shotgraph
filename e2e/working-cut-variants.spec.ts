import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BoxGeometry, Mesh, MeshBasicMaterial, Scene } from 'three';
import { expect, test } from './fixtures';

test('opts a project in and keeps alternate Working Cuts independent across playback and reload', async ({ request, page, scratch }, info) => {
  page.setDefaultTimeout(9000);
  const created = await request.post('/api/projects/create', { data: {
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
    const scene = await node('scene', script.id, 'Station Arrival');
    const shot = await node('shot', scene.id, 'Platform wide');
    const take = await node('footage', shot.id, 'Platform take');
    const rawVideo = join(scratch, 'platform.mp4');
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=tan:s=160x90:r=30:d=5',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', rawVideo]);
    const imported = await request.post(base + '/nodes/' + take.id + '/media?filename=platform.mp4&start=0&duration=5',
      { headers: { 'Content-Type': 'application/octet-stream' }, data: await readFile(rawVideo) });
    expect(imported.ok(), await imported.text()).toBeTruthy();
    const scene3D = new Scene();
    scene3D.add(new Mesh(new BoxGeometry(), new MeshBasicMaterial({ color: 'gold' })));
    const stored3D = await request.post(base + '/nodes/' + shot.id + '/three-takes', { data: {
      scene: scene3D.toJSON(), durationSec: 5,
      camera: [{ timeSec: 0, position: [2, 2, 5], target: [0, 0, 0], fov: 45 }],
    } });
    expect(stored3D.ok(), await stored3D.text()).toBeTruthy();
    const take3D = (await stored3D.json()).node;
    const initial = await snapshot();
    const originalId = initial.activeSinkNodeId;
    const saved = await request.patch(base + '/scenes/' + scene.sceneId + '/shots', { data: {
      revision: initial.revision, shots: [{ shotId: shot.id, trimStartSec: 0, durationSec: 3, videoTakeId: take.id, threeDTakeId: take3D.id }],
    } });
    expect(saved.ok()).toBeTruthy();
    const before = await snapshot();
    const enabled = await request.post(base + '/working-cuts/enable', { data: { revision: before.revision } });
    expect(enabled.ok(), await enabled.text()).toBeTruthy();
    const enabledProject = (await enabled.json()).project;
    const createdCut = await request.post(base + '/working-cuts', { data: {
      revision: enabledProject.revision, sourceId: originalId, title: 'Festival Cut', start: 'copy',
    } });
    expect(createdCut.ok(), await createdCut.text()).toBeTruthy();
    const withVariant = (await createdCut.json()).project;
    const variantId = Object.values(withVariant.nodes as Record<string, { id: string; title: string }>).find(item => item.title === 'Festival Cut')!.id;
    expect(withVariant.activeWorkingCutId).toBe(originalId);
    const changed = await request.patch(base + '/scenes/' + scene.sceneId + '/shots', { data: {
      cutId: variantId, revision: withVariant.revision,
      shots: [{ shotId: shot.id, trimStartSec: 1, durationSec: 2, threeDTakeId: take3D.id }],
    } });
    expect(changed.ok(), await changed.text()).toBeTruthy();
    const complete = await snapshot();
    expect(complete.workingCutSequence.cuts[originalId].scenes[0].shots[0].durationSec).toBe(3);
    expect(complete.workingCutSequence.cuts[variantId].scenes[0].shots[0]).toMatchObject({ trimStartSec: 1, durationSec: 2 });
    await page.goto('/?projectId=' + project.id);
    const cut = page.getByRole('combobox', { name: 'Active Working Cut' });
    await cut.click();
    await page.getByRole('option', { name: 'Festival Cut' }).click();
    await expect(cut).toContainText('Festival Cut');
    await page.reload();
    await expect(cut).toContainText('Festival Cut');
    await expect(page.getByRole('slider', { name: 'Timeline playhead' })).toHaveAttribute('aria-valuemax', '2');
    await page.getByRole('button', { name: 'Find node', exact: true }).click();
    const find = page.getByRole('textbox', { name: 'Find node' });
    await find.fill('Station Arrival');
    await find.press('Enter');
    const sceneCard = page.locator('.react-flow__node[data-id="' + scene.id + '"]');
    await sceneCard.hover();
    await sceneCard.getByRole('button', { name: 'Configure', exact: true }).click();
    const inspector = page.getByRole('region', { name: 'Selected node inspector' });
    await expect(inspector.getByText('Festival Cut', { exact: true })).toBeVisible();
    await inspector.getByLabel('Cut duration (s)').fill('2.25');
    await page.locator('.react-flow__pane').click({ position: { x: 250, y: 65 } });
    const closeReview = page.getByRole('dialog', { name: 'Save editor changes?' });
    await closeReview.getByRole('button', { name: 'Stay', exact: true }).click();
    await expect(inspector.getByLabel('Cut duration (s)')).toHaveValue('2.25');
    await page.locator('.react-flow__pane').click({ position: { x: 250, y: 65 } });
    await closeReview.getByRole('button', { name: 'Discard', exact: true }).click();
    await expect(inspector).toHaveCount(0);
    await page.getByRole('button', { name: 'Review delivery' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Missing coverage' })).toContainText('Platform wide');
    await expect(page.getByRole('button', { name: 'Open Resolve export' })).toBeDisabled();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Edit scene placements' }).click();
    await expect(page.getByText('Festival Cut', { exact: true }).last()).toBeVisible();
    await expect(page.getByLabel('Cut duration (s)')).toHaveValue('2');
    await page.getByRole('button', { name: 'Close', exact: true }).last().click();
    await page.getByRole('button', { name: 'Auto-arrange', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Undo auto-arrange', exact: true })).toBeEnabled();
    const arranged = await snapshot();
    expect(arranged.nodes[script.id].position.x).toBeLessThan(arranged.nodes[scene.id].position.x);
    expect(arranged.nodes[scene.id].position.x).toBeLessThan(arranged.nodes[shot.id].position.x);
    expect(arranged.nodes[shot.id].position.x).toBeLessThan(arranged.nodes[take.id].position.x);
    await page.getByRole('button', { name: 'Undo auto-arrange', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Undo auto-arrange', exact: true })).toBeDisabled();
    const redo = page.getByRole('banner').getByRole('button', { name: 'Redo auto-arrange', exact: true });
    await expect(redo).toBeEnabled();
    await redo.click();
    await expect(redo).toBeDisabled();
    await page.getByRole('textbox', { name: 'Find node' }).fill('Platform wide');
    await page.getByRole('textbox', { name: 'Find node' }).press('Enter');
    await expect(page.locator('[aria-label="Selected node inspector"]')).toHaveCount(0);
    await page.screenshot({ path: info.outputPath('working-cut-editor.png'), animations: 'disabled' });
    const state = await snapshot();
    expect(state.activeWorkingCutId).toBe(variantId);
    const delivery = await request.post('/api/export/davinci', { data: { projectId: project.id } });
    expect(delivery.status()).toBe(422);
    expect((await delivery.json()).error).toContain('Platform wide');
    const threeExport = await request.post('/api/export/threejs', { data: { projectId: project.id } });
    expect(threeExport.ok(), await threeExport.text()).toBeTruthy();
    const { folder } = await threeExport.json();
    const sequence = JSON.parse(await readFile(join(folder, 'sequence.json'), 'utf8'));
    expect(sequence.shots[0]).toMatchObject({ durationSec: 2, trimStartSec: 1 });

    const destination = await node('scene', script.id, 'Rooftop');
    const destinationShot = await node('shot', destination.id, 'Rooftop take owner');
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
    const moved = await request.post(base + '/shots/' + shot.id + '/move', { data: {
      sceneId: destination.sceneId, revision: reuseResult.project.revision,
    } });
    expect(moved.ok(), await moved.text()).toBeTruthy();
    const afterMove = (await moved.json()).project;
    expect(afterMove.nodes[shot.id]).toMatchObject({ parentId: destination.id, sceneId: destination.sceneId });
    for (const id of [variantId, originalId]) {
      expect(afterMove.workingCutSequence.cuts[id].scenes.flatMap((item: { shots: { shotId: string }[] }) => item.shots)
        .some((item: { shotId: string }) => item.shotId === shot.id)).toBe(false);
    }
  } finally {
    await request.post(base + '/remove', { data: { moveToTrash: false } });
  }
});
