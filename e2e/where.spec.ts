import { cameraOf } from './cameras';
import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect, writeScriptScenes } from './fixtures';
import { openShot } from './steps';

test.use({ actionTimeout: 15_000 });

const box = (name: string, kind: string, x: number) => ({
  name, kind, shape: 'box', color: '#94a3b8', position: [x, 0.9, 0], size: [0.5, 1.8, 0.4],
});

async function setUp(page: Page, request: APIRequestContext, project: any) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/monitoring', (r) => r.fulfill({ json: { services: [] } }));
  const base = `/api/projects/${project.id}`;
  const ok = async (response: any) => {
    expect(response.ok(), await response.text()).toBeTruthy();
    return response.json();
  };
  const read = async () => (await request.get(base)).json();
  const script = Object.values(project.nodes).find((n: any) => n.stage === 'script') as any;
  const { sc_alley: alley } = await writeScriptScenes(request, base, script.id, [
    { id: 'sc_alley', name: 'A courier pauses beneath a flickering streetlamp.' },
  ]);
  const { asset: diner } = await ok(await request.post(`${base}/assets`, {
    data: { name: 'Diner', category: 'environment', coreDescription: 'A bright all-night diner' },
  }));
  const plan = (id: string, label: string) => ({
    id, label, shotType: 'WS', action: `${label} action.`, notes: '', duration: 4,
  });
  await ok(await request.patch(`${base}/nodes/${alley.id}`, {
    data: { shotList: [plan('p-wide', 'Alley entrance'), plan('p-call', 'The caller'), plan('p-close', 'Lantern close-up')] },
  }));
  const { node: previs } = await ok(await request.post(`${base}/nodes`, {
    data: { stage: 'previs', parentId: alley.id, planId: 'p-wide' },
  }));
  await ok(await request.put(`${base}/nodes/${previs.id}/previs-blocking`, {
    data: { blocking: { objects: [box('Mara', 'actor', 0), box('Crate', 'prop', 2)] }, revision: (await read()).revision },
  }));
  const room = page.getByRole('region', { name: 'Shot room' });
  const where = async (name: string | RegExp) => {
    await room.getByRole('combobox', { name: 'Where' }).click();
    await page.getByRole('option', { name }).click();
  };
  const step = (name: string) => room.getByRole('tab', { name, exact: true }).click();
  /** Shows the tools behind the few choices Previs opens on. */
  const fineTune = async () => {
    const more = room.getByRole('button', { name: 'Fine-tune' });
    if ((await more.getAttribute('aria-expanded')) === 'false') await more.click();
  };
  return { fineTune, base, alley, script, previs, diner, read, ok, room, where, step };
}

test('a shot at a second place has its own set and light, and changing Where asks for the camera again', async ({ page, request, project }) => {
  test.setTimeout(120_000);
  const { base, alley, previs, diner, read, ok, room, where, step, fineTune } = await setUp(page, request, project);
  const stored = async () => (await read()).nodes[previs.id];
  const callPlan = async () => (await read()).nodes[alley.id].shotList[1];
  await ok(await request.post(`${base}/nodes/${previs.id}/shots/p-call/cameras/in-use/approve`));
  await page.goto(`/?projectId=${project.id}&workspace=linear`);
  await openShot(page, 5, 2);
  await step('Plan');
  await expect(room.getByRole('combobox', { name: 'Where' })).toContainText('Same as scene');
  await where('Diner');
  const question = page.getByRole('alertdialog', { name: 'Move the shot to Diner?' });
  await expect(question).toContainText(/Camera 1 was made for .+\. It stays in the list, but cannot be used in Diner\./);
  await question.getByRole('button', { name: 'Leave it' }).click();
  await expect(room.getByRole('combobox', { name: 'Where' })).toContainText('Same as scene');
  expect((await callPlan()).locationId).toBeUndefined();
  await where('Diner');
  await question.getByRole('button', { name: 'Move the shot' }).click();
  await expect.poll(async () => (await callPlan()).locationId).toBe(diner.id);
  await expect(room.getByRole('combobox', { name: 'Where' })).toContainText('Diner');
  // The camera made for the first place stays with its approval, but it does not count here.
  expect(cameraOf((await stored()).previsShots['p-call'])).toMatchObject({ number: 1, approvedRehearsal: {} });
  expect(cameraOf((await stored()).previsShots['p-call']).locationId).not.toBe(diner.id);

  // There is no camera at the diner yet. Setting one up from the plan asks a real model, so it is made here.
  await expect(room.getByRole('tab', { name: 'Camera', exact: true })).toHaveAccessibleDescription('Set up the camera from the plan first');
  await ok(await request.post(`${base}/nodes`, { data: { stage: 'previs', parentId: alley.id, planId: 'p-call' } }));

  // The diner starts with the people of the scene and none of its things.
  await step('Camera');
  await expect(room.getByRole('button', { name: 'Approve camera' })).toBeVisible();
  await fineTune();
  await room.getByRole('tab', { name: 'Set and people', exact: true }).click();
  await expect(room.getByText('At Diner. This set is shared by this shot only.')).toBeVisible();
  await expect(room.getByRole('button', { name: /^Crate/ })).toHaveCount(0);
  await expect(room.getByRole('button', { name: /^Mara/ })).toBeVisible();
  await room.getByRole('button', { name: 'Add set piece' }).click();
  await expect(room.getByText('Moves in the only shot')).toBeVisible();
  await expect.poll(async () => (await stored()).places?.[diner.id]?.previsBlocking?.objects.map((o: any) => o.name)).toEqual(['Mara', 'Set piece 2']);
  expect((await stored()).previsBlocking.objects.map((o: any) => [o.name, o.position[0]])).toEqual([['Mara', 0], ['Crate', 2]]);

  await room.getByRole('tab', { name: 'Light', exact: true }).click();
  await expect(room.getByText('Diner lighting · 1 shot')).toBeVisible();
  await room.getByRole('button', { name: 'Night', exact: true }).click();
  await expect.poll(async () => (await stored()).places[diner.id].lightRig?.key.source).toBe('moon');
  expect((await stored()).lightRig).toBeUndefined();

  // The scene's own shots keep their set and light.
  await openShot(page, 5, 1);
  await step('Camera');
  await fineTune();
  await room.getByRole('tab', { name: 'Set and people', exact: true }).click();
  await expect(room.getByRole('button', { name: /^Crate/ })).toBeVisible();
  await room.getByRole('tab', { name: 'Light', exact: true }).click();
  await expect(room.getByText('Scene lighting · 2 shots')).toBeVisible();
});

test('writing another place in a scene heading asks about the cameras of its shots', async ({ page, request, project }) => {
  const { base, previs, script, diner, read, ok } = await setUp(page, request, project);
  const scenes = async () => (await read()).nodes[script.id].artifacts.scenes;
  const index = (await scenes()).findIndex((scene: any) => scene.id === 'sc_alley');
  const before = (await scenes())[index];
  await ok(await request.post(`${base}/nodes/${previs.id}/shots/p-call/cameras/in-use/approve`));
  await page.goto(`/?projectId=${project.id}&workspace=linear`);
  const heading = page.locator('#slugline-sc_alley');
  await expect(heading).toHaveValue(before.slugline);
  await heading.fill('EXT. DINER - DAWN');
  const question = page.getByRole('alertdialog', { name: 'Move the shot to Diner?' });
  await question.getByRole('button', { name: 'Leave it' }).click();
  // The place comes back; the other words of the heading are kept and saved.
  await expect(heading).toHaveValue(/^EXT\. (?!DINER).+ - DAWN$/);
  await expect.poll(async () => (await scenes())[index].timeOfDay).toBe('DAWN');
  expect((await scenes())[index].locationId).toBe(before.locationId);

  await heading.fill('EXT. DINER - DAWN');
  await question.getByRole('button', { name: 'Move the shot' }).click();
  await expect.poll(async () => (await scenes())[index].locationId).toBe(diner.id);
  expect((await read()).nodes[previs.id].previsShots['p-call'].cameras).toHaveLength(1);
});
