import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect, writeScriptScenes } from './fixtures';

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
  const strip = page.getByRole('navigation', { name: 'Film strip' });
  const room = page.getByRole('region', { name: 'Shot room' });
  const shot = (scene: number, index: number) => strip.getByRole('button', { name: new RegExp(`Scene ${scene}, shot ${index}`) });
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
  return { fineTune, base, alley, script, previs, diner, read, ok, strip, room, shot, where, step };
}

test('a shot at a second place has its own set and light, and changing Where asks for the camera again', async ({ page, request, project }) => {
  test.setTimeout(120_000);
  const { base, alley, previs, diner, read, ok, strip, room, shot, where, step, fineTune } = await setUp(page, request, project);
  const stored = async () => (await read()).nodes[previs.id];
  const callPlan = async () => (await read()).nodes[alley.id].shotList[1];
  await ok(await request.post(`${base}/nodes/${previs.id}/shots/p-call/approve`));
  await page.goto(`/?projectId=${project.id}&workspace=linear`);
  await shot(5, 2).click();
  await step('Plan');
  await expect(room.getByRole('combobox', { name: 'Where' })).toContainText('Same as scene');
  await expect(room.getByText('Changing this clears the approved camera.')).toBeVisible();
  await where('Diner');
  await expect.poll(async () => (await callPlan()).locationId).toBe(diner.id);
  await expect(strip.getByRole('button', { name: /Scene 5, shot 2, The caller, at Diner/ })).toBeVisible();
  await expect(strip.getByRole('button', { name: /at Diner/ })).toHaveCount(1);
  await expect(room.getByText('Changing this clears the approved camera.')).toHaveCount(0);
  expect((await stored()).previsShots['p-call'].approvedRehearsal).toBeUndefined();

  // The diner starts with the people of the scene and none of its things.
  await step('Previs');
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
  await shot(5, 1).click();
  await step('Previs');
  await fineTune();
  await room.getByRole('tab', { name: 'Set and people', exact: true }).click();
  await expect(room.getByRole('button', { name: /^Crate/ })).toBeVisible();
  await room.getByRole('tab', { name: 'Light', exact: true }).click();
  await expect(room.getByText('Scene lighting · 2 shots')).toBeVisible();
});

test('shots that mostly happen elsewhere can become their own scene', async ({ page, request, project }) => {
  test.setTimeout(120_000);
  const { script, diner, read, room, shot, where, step } = await setUp(page, request, project);
  await page.goto(`/?projectId=${project.id}&workspace=linear`);
  await shot(5, 2).click();
  await step('Plan');
  await where('Diner');
  const offer = room.getByRole('region', { name: 'Own scene' });
  await expect(shot(5, 2)).toHaveAccessibleName(/at Diner/);
  await expect(offer).toHaveCount(0);
  await shot(5, 3).click();
  await step('Plan');
  await where('Diner');
  await expect(offer).toContainText('2 of 3 shots are at Diner. Make this its own scene?');
  await offer.getByRole('button', { name: 'Make it a scene' }).click();

  // The room follows the shot into its new scene, where the diner is simply the scene's place.
  await expect(shot(6, 2)).toHaveAttribute('aria-current', 'true');
  await expect(room.getByRole('combobox', { name: 'Where' })).toContainText('Same as scene (Diner)');
  await expect(offer).toHaveCount(0);
  await expect(shot(5, 2)).toHaveCount(0);
  const scenes = (await read()).nodes[script.id].artifacts.scenes;
  expect(scenes[5].locationId).toBe(diner.id);
  expect(scenes[5].slugline).toContain('DINER');
});
