import { cameraOf } from './cameras';
import { test, expect } from './fixtures';

test('approving a shot captures move clips without blocking concurrent edits, retries transient encode failures, and supports manual retry', async ({ page, request, project }) => {
  const root = `/api/projects/${project.id}`;
  const scene = project.nodes.node_scene_1;
  const previsId = 'node_previs_1';
  const planA = {
    id: 'move-clip-plan-a',
    label: 'Opening push',
    action: 'Mara walks to the window.',
    notes: '',
    duration: 1,
    shotType: 'MS',
    lens: '35mm',
    movement: 'Push in',
  };
  const planB = {
    id: 'move-clip-plan-b',
    label: 'Reaction',
    action: 'Original reaction text.',
    notes: '',
    duration: 1,
    shotType: 'CU',
    lens: '50mm',
    movement: 'Static',
  };

  const saved = await request.patch(`${root}/nodes/${scene.id}`, {
    data: { shotList: [...scene.shotList, planA, planB] },
  });
  expect(saved.ok(), await saved.text()).toBeTruthy();

  const opened = await request.post(`${root}/nodes`, {
    data: { stage: 'previs', parentId: scene.id, planId: planA.id },
  });
  expect(opened.ok(), await opened.text()).toBeTruthy();

  // 1. Fail the first /encode attempt so the automatic retry path is exercised,
  //    and edit planB while the clip capture is in flight.
  let encodeCalls = 0;
  let releaseEncode!: () => void;
  const encodeGate = new Promise<void>((resolve) => { releaseEncode = resolve; });

  await page.route(`**/api/projects/${project.id}/nodes/${previsId}/shots/${planA.id}/move-clips/encode`, async (route) => {
    encodeCalls += 1;
    if (encodeCalls === 1) {
      await encodeGate;
      await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Temporary encode failure' }) });
      return;
    }
    await route.continue();
  });

  await page.goto(`/?projectId=${project.id}&workspace=nodes`);
  await page.locator(`.react-flow__node[data-id="${previsId}"]`).getByRole('button', { name: 'Open in panel', exact: true }).press('Enter');

  const inspector = page.getByRole('region', { name: 'Selected node inspector' });
  const shots = inspector.getByTestId('previs-shots');
  const approve = inspector.getByRole('button', { name: 'Approve · create Shot' });
  await shots.getByRole('button', { name: /Opening push/ }).click();
  await approve.click();
  // The approval is done at once; the clip is saved behind it.
  await expect(shots.getByRole('button', { name: /Opening push.*Approved/ })).toBeVisible();
  await expect(inspector.getByText(/Saving move clip/)).toBeVisible();
  await expect.poll(() => encodeCalls).toBe(1);

  // While move clip capture is saving, update planB via API and release the held encode failure.
  const latest = await (await request.get(`${root}`)).json();
  const updatedList = latest.nodes[scene.id].shotList.map((item: any) =>
    item.id === planB.id ? { ...item, action: 'Updated reaction text.' } : item,
  );
  const editRes = await request.patch(`${root}/nodes/${scene.id}`, {
    data: { shotList: updatedList },
  });
  expect(editRes.ok(), await editRes.text()).toBeTruthy();

  releaseEncode();
  await expect(page.getByLabel('Move clip with stand-ins')).toBeVisible({ timeout: 30_000 });

  const afterRetry = await (await request.get(`${root}`)).json();
  expect(afterRetry.nodes[scene.id].shotList.find((item: any) => item.id === planB.id).action).toBe('Updated reaction text.');
  const clips = cameraOf(afterRetry.nodes[previsId].previsShots[planA.id]).approvedRehearsal.clips;
  expect(clips.standInsUrl).toBeTruthy();
  expect(clips.cleanUrl).toBeTruthy();

  // 2. Make all /encode calls fail for planB, then click "Retry move clip" and succeed.
  await page.unroute(`**/api/projects/${project.id}/nodes/${previsId}/shots/${planA.id}/move-clips/encode`);
  let blockPlanB = true;
  await page.route(`**/api/projects/${project.id}/nodes/${previsId}/shots/${planB.id}/move-clips/encode`, async (route) => {
    if (blockPlanB) {
      await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Encode offline' }) });
      return;
    }
    await route.continue();
  });

  await shots.getByRole('button', { name: /Reaction/ }).click();
  await approve.click();

  await expect(page.getByRole('button', { name: 'Retry move clip' })).toBeVisible({ timeout: 30_000 });
  blockPlanB = false;
  await page.getByRole('button', { name: 'Retry move clip' }).click();
  await expect(page.getByLabel('Move clip with stand-ins')).toBeVisible({ timeout: 30_000 });
});
