import path from 'node:path';
import type { APIRequestContext, Page } from '@playwright/test';
import { expect, test, writeScriptScenes } from './fixtures';
import { startScript, startStory, writeStory } from './steps';

test.use({ actionTimeout: 10_000, viewport: { width: 1440, height: 900 } });

const plan = (id: string, action: string, beatIds?: string[]) => ({
  id, label: 'Wide', shotType: 'WS', action, notes: '', duration: 2, ...(beatIds ? { beatIds } : {}),
});

/** A finished script with three scenes, each with one line, and nothing planned. */
async function openWritten(page: Page, request: APIRequestContext, scratch: string) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/monitoring', (route) => route.fulfill({ json: { services: [] } }));
  const created = await request.post('/api/projects/create', {
    data: { basePresetId: 'naturalist_doc', name: 'Three scenes', path: path.join(scratch, 'film'), emptyDAG: true },
  });
  expect(created.ok(), await created.text()).toBeTruthy();
  const base = `/api/projects/${(await created.json()).project.id}`;
  await page.goto(`/?projectId=${base.split('/').pop()}&workspace=linear`);
  await page.getByLabel('Premise', { exact: true }).fill('A lighthouse keeper hears the sea answer back one night.');
  await startStory(page);
  await writeStory(page, 'A keeper signals an empty sea and something signals back. Each night it repeats her words, then finishes them.');
  await startScript(page);
  await page.getByLabel('Scene heading', { exact: true }).fill('EXT. LIGHTHOUSE - NIGHT');
  await page.getByLabel('Action line 1', { exact: true }).fill('The lamp turns.');
  const read = async () => (await request.get(base)).json();
  const scriptOf = (project: any) => (Object.values(project.nodes) as any[]).find((node) => node.stage === 'script');
  await expect.poll(async () => scriptOf(await read())?.artifacts?.scenes?.[0]?.elements?.[0]?.description).toBe('The lamp turns.');
  // A draft still kept in the browser would come back as a conflict with the scenes written below.
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('studio.write.scriptDraft')))).toEqual([]);
  // The blank scene the script starts with makes way for three written ones.
  await page.goto('about:blank');
  const script = scriptOf(await read());
  const names = ['lamp', 'stairs', 'shore'];
  const nodes = await writeScriptScenes(request, base, script.id, names.map((name) => ({ id: `sc_${name}`, name: `Someone waits at the ${name}.` })));
  const latest = scriptOf(await read());
  const written = (scene: any) => names.some((name) => scene.id === `sc_${name}`);
  const blank = latest.artifacts.scenes.filter((scene: any) => !written(scene)).map((scene: any) => [scene.id, 'delete']);
  if (blank.length) {
    const kept = await request.patch(`${base}/nodes/${script.id}`, {
      data: {
        artifacts: { ...latest.artifacts, scenes: latest.artifacts.scenes.filter(written) },
        removedScenes: Object.fromEntries(blank),
      },
    });
    expect(kept.ok(), await kept.text()).toBeTruthy();
  }
  const save = async (index: number, shotList: object[]) => {
    const saved = await request.patch(`${base}/nodes/${nodes[`sc_${names[index]}`].id}`, { data: { shotList } });
    expect(saved.ok(), await saved.text()).toBeTruthy();
  };
  const shots = async (index: number) => (await read()).nodes[nodes[`sc_${names[index]}`].id].shotList ?? [];
  const nav = page.getByRole('navigation', { name: 'Writing sections' });
  const step = (name: string) => nav.getByRole('button', { name, exact: true });
  const open = () => page.goto(`/?projectId=${base.split('/').pop()}&workspace=linear`);
  return { base, nodes, save, shots, step, nav, open };
}

test('the script ends by planning the shots, and a scene moves on by itself', async ({ page, request, scratch }) => {
  test.setTimeout(120_000);
  const film = await openWritten(page, request, scratch);
  let asked: string[] = [];
  await page.route('**/shot-plan-batch', async (route) => {
    asked = route.request().postDataJSON().nodeIds;
    // The server answers at once, and the shots arrive scene by scene.
    await route.fulfill({ json: { success: true, job: { id: 'batch' } } });
    await page.waitForTimeout(500);
    // The first scene comes back with a shot nobody described, the second finished, the third not at all.
    await film.save(0, [plan('lamp-1', 'The keeper lights the lamp.'), plan('lamp-2', '')]);
    await film.save(1, [plan('stairs-1', 'She climbs the stairs.')]);
  });
  await film.open();
  // The script is written, so Shots only waits for its button.
  await expect(film.step('Shots')).toHaveAccessibleDescription('');
  await expect(page.getByRole('region', { name: 'Shots', exact: true })).toHaveCount(0);

  await page.getByRole('button', { name: 'Plan the shots', exact: true }).click();
  await expect.poll(() => asked.length).toBe(3);
  await expect(film.step('Shots')).toHaveAccessibleDescription('');
  // One planned scene opens everything that follows, and is enough to watch the film.
  await expect(film.step('Edit')).toHaveAccessibleDescription('');

  // A scene that is not finished says what is left, and goes there.
  const card = (n: number) => page.locator(`[data-film-stage] [data-scene-card="${n - 1}"]`);
  await card(1).getByRole('button', { name: 'Describe 1 shot of scene 1' }).click();
  await expect(page.getByText('Describe shot 2 of scene 1.')).toBeVisible();
  const describe = page.getByRole('textbox', { name: 'Describe shot 2 of scene 1' });
  await expect(describe).toBeFocused();
  await page.screenshot({ path: test.info().outputPath('scenes.png') });
  await describe.fill('The beam crosses her face.');
  await describe.press('Enter');
  await expect.poll(async () => (await film.shots(0))[1].action).toBe('The beam crosses her face.');
  await expect(describe).toHaveCount(0);

  // The three cards keep their own next jobs as the first scene advances.
  // Suggesting a layout asks a real model, so the cameras are set up here in its place.
  await page.route('**/previs-batch', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    const scene = film.nodes.sc_lamp.id;
    for (const [i, planId] of ['lamp-1', 'lamp-2'].entries()) {
      const made = await request.post(`${film.base}/nodes`, { data: { stage: 'previs', parentId: scene, planId } });
      expect(made.ok(), await made.text()).toBeTruthy();
      const { node } = await made.json();
      const { revision } = await (await request.get(film.base)).json();
      const saved = await request.put(`${film.base}/nodes/${node.id}/shots/${planId}/cameras/in-use/blocking`, {
        data: { revision, blocking: { objects: [{ name: `Keeper ${i + 1}`, shape: 'cylinder', kind: 'actor', color: '#3366ff', position: [i, 0.9, 0], size: [0.5, 1.8, 0.35] }] } },
      });
      expect(saved.ok(), await saved.text()).toBeTruthy();
    }
    await route.fulfill({ json: { job: { id: 'batch', status: 'complete', panels: [] } } });
  });
  await card(1).getByRole('button', { name: /^Make the 3D set of .+, then 2 cameras for scene 1$/ }).click();
  await expect(card(1).getByRole('button', { name: 'Approve 2 cameras of scene 1' })).toBeVisible({ timeout: 30_000 });
  await expect(card(2).getByRole('button', { name: /^Make the 3D set of .+, then 1 camera for scene 2$/ })).toBeVisible();
  await expect(card(3).getByRole('button', { name: 'Plan the shots', exact: true })).toBeVisible();
  await expect(card(1)).toBeInViewport();
  await page.screenshot({ path: test.info().outputPath('shots.png') });
});

test('the film plays from start to end with one scene planned', async ({ page, request, scratch }) => {
  test.setTimeout(120_000);
  const film = await openWritten(page, request, scratch);
  await film.save(0, [plan('lamp-1', 'The keeper lights the lamp.')]);
  await film.open();
  await film.step('Edit').click();
  const edit = page.locator('[data-section="edit"]');
  await expect(edit.getByRole('button', { name: /\d+ shots? needs? a take/ })).toBeVisible({ timeout: 30_000 });
  // The page ends with the timeline: nothing is left to scroll to under it.
  await expect.poll(() => page.getByRole('main', { name: 'Writing document' }).evaluate((main) => {
    main.scrollTo({ top: main.scrollHeight, behavior: 'instant' });
    const { top, bottom } = main.querySelector('[data-section="edit"]')!.getBoundingClientRect();
    const view = main.getBoundingClientRect();
    return [Math.round(top - view.top), Math.round(bottom - view.bottom)];
  })).toEqual([0, 0]);
  await edit.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(edit.getByRole('button', { name: /^Pause/ }).first()).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: test.info().outputPath('edit.png') });
  const saved = await (await request.get(film.base)).json();
  const cut = saved.timelines[saved.activeWorkingCutId];
  expect(cut.sequence.length).toBeGreaterThan(0);
  await expect(edit.getByRole('button', { name: /^Play/ }).first()).toBeVisible({ timeout: 40_000 });
});
