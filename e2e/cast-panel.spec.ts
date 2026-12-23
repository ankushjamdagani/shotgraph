import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect, createAsset, planShots, replaceScriptScenes } from './fixtures';

/** Longer than autosave waits, so a stale write would have happened by then. */
const AUTOSAVE = 3000;

/**
 * Three scenes at the harbour. Mara speaks in all of them, Tom only in the second; Finn is in none.
 * The first two scenes have shots.
 */
async function film(page: Page, request: APIRequestContext, project: any, extra: { looks?: string[] } = {}) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/monitoring', (route) => route.fulfill({ json: { services: [] } }));
  const base = `/api/projects/${project.id}`;
  const load = async () => (await request.get(base)).json();
  const harbour = await createAsset(request, base, { name: 'Harbour', category: 'environment' });
  const mara = await createAsset(request, base, { name: 'Mara', category: 'character', aliases: ['The keeper'], looks: extra.looks });
  const tom = await createAsset(request, base, { name: 'Tom', category: 'character' });
  const finn = await createAsset(request, base, { name: 'Finn', category: 'character' });

  const says = (id: string, who: any, line: string) => ({ id, kind: 'dialogue', speakerId: who.id, speaker: who.name.toUpperCase(), line, channel: 'on_screen' });
  const scene = (n: number, elements: object[]) => ({
    id: `sc_${n}`, setting: 'EXT', locationId: harbour.id, timeOfDay: 'NIGHT', objective: '', elements,
  });
  const now = await load();
  const script = Object.values(now.nodes).find((node: any) => node.stage === 'script') as any;
  const saved = await replaceScriptScenes(request, now, script, [
    scene(1, [{ id: 'a1', kind: 'action', description: 'Mara runs down to the Harbour.' }, says('d1', mara, 'Wait!')]),
    scene(2, [says('d2', mara, 'Mara, they call me.'), says('d3', tom, 'Go home.')]),
    scene(3, [says('d4', mara, 'No.')]),
  ]);
  expect(saved.ok(), await saved.text()).toBeTruthy();
  const nodes = (await load()).nodes;
  const sceneNode = (n: number) => (Object.values(nodes) as any[]).find((node) => node.stage === 'scene' && node.artifacts?.scriptSceneId === `sc_${n}`);
  const [one, two, three] = [1, 2, 3].map(sceneNode);
  await planShots(request, base, one.id, ['a', 'b', 'c']);
  await planShots(request, base, two.id, ['d']);

  await page.goto(`/?projectId=${project.id}&workspace=linear`);
  const column = page.getByRole('toolbar', { name: 'Cast and places' });
  return {
    base, load, script, harbour, mara, tom, finn, one, two, three, column,
    face: (name: string) => column.getByRole('button', { name: new RegExp(`^${name}\\b`) }),
    /** Opens the script, which the column then follows. */
    openScript: () => page.getByRole('button', { name: 'Script', exact: true }).first().click(),
    scope: async (name: RegExp) => {
      await column.locator('[data-cast-item=scope]').click();
      await page.getByRole('menuitemradio', { name }).click();
    },
    edit: async (name: string) => {
      await column.getByRole('button', { name: /^All cast and places/ }).click();
      await page.getByRole('list', { name: 'Cast and places' }).getByRole('button', { name: new RegExp(`^${name}`) }).click();
      await page.getByRole('button', { name: 'Edit everything' }).click();
      return page.getByRole('textbox', { name: 'Name', exact: true });
    },
    scriptScenes: async () => (await load()).nodes[script.id].artifacts.scenes as any[],
  };
}

test('A new speaker shows up in the column and beside the scene heading without a reload', async ({ page, request, project }) => {
  const { openScript, column, face, scope, load } = await film(page, request, project);
  await openScript();
  await scope(/^3\./);
  await expect(face('Mara')).toBeVisible();
  await expect(face('Finn')).toHaveCount(0);
  await page.locator('#speaker-d4').fill('FINN');
  await page.locator('#dialogue-d4').click();
  await expect(face('Finn')).toBeVisible();
  await expect(page.locator('[data-rail-track]').getByRole('group', { name: 'Cast and places of scene 3' }).getByRole('button', { name: 'Finn' })).toBeVisible();
  await expect(column).toBeVisible();
  expect(Object.values((await load()).assets).filter((asset: any) => asset.name === 'Finn')).toHaveLength(1);
});

test('A look set from one scene on stays there and leaves earlier scenes alone', async ({ page, request, project }) => {
  const { mara, face, scope, load, one, two, three } = await film(page, request, project, { looks: ['Soaked'] });
  await scope(/^2\./);
  await face('Mara').click();
  const card = page.getByRole('region', { name: 'Mara' });
  await card.getByRole('group', { name: 'Looks' }).getByRole('button', { name: /Soaked/ }).click();
  await expect(card).toContainText('from scene 2 on');
  await card.getByRole('button', { name: 'Use this look' }).click();
  const looks = async () => {
    const { nodes } = await load();
    return [one, two, three].map(({ id }) => (nodes[id].assetBindings ?? []).find((entry: any) => entry.assetId === mara.id)?.variantId);
  };
  const soaked = mara.variants.find((variant: any) => variant.label === 'Soaked').id;
  await expect.poll(looks).toEqual([undefined, soaked, soaked]);
  await page.waitForTimeout(AUTOSAVE);
  expect(await looks()).toEqual([undefined, soaked, soaked]);

  await page.reload();
  await scope(/^1\./);
  await face('Mara').click();
  await expect(card.getByRole('button', { name: /Default/, pressed: true })).toBeVisible();
  await scope(/^2\./);
  await expect(card.getByRole('button', { name: /Soaked/, pressed: true })).toBeVisible();
});

test('People can be tagged together, filtered by the tag and added to a scene', async ({ page, request, project }) => {
  const { scope, column, load, tom, finn, face } = await film(page, request, project);
  await scope(/^1\./);
  await column.getByRole('button', { name: /^All cast and places/ }).click();
  for (const name of ['Tom', 'Finn']) await page.getByRole('checkbox', { name: `Select ${name}` }).click();
  const tag = page.getByRole('group', { name: 'Tag 2 selected' }).getByLabel('Add tag');
  await tag.fill('Crew');
  await tag.press('Enter');
  await expect.poll(async () => { const { assets } = await load(); return [assets[tom.id].tags, assets[finn.id].tags]; }).toEqual([['Crew'], ['Crew']]);
  await page.getByRole('button', { name: 'Clear selection' }).click();
  await page.getByRole('group', { name: 'Tags' }).getByRole('button', { name: 'Crew' }).click();
  await expect(page.getByText('2 results')).toBeVisible();
  await page.getByRole('button', { name: 'Add all to scene 1' }).click();
  await expect(face('Tom')).toBeVisible();
  await expect(face('Finn')).toBeVisible();
});

test('Another name typed as a speaker links to that person and creates nobody', async ({ page, request, project }) => {
  const { openScript, load, mara, scriptScenes } = await film(page, request, project);
  const before = Object.keys((await load()).assets).length;
  await openScript();
  await page.locator('#speaker-d3').fill('THE KEEPER');
  await page.locator('#dialogue-d3').click();
  await expect.poll(async () => (await scriptScenes())[1].elements[1].speakerId).toBe(mara.id);
  await expect(page.getByText(/Confirm new/)).toHaveCount(0);
  expect(Object.keys((await load()).assets)).toHaveLength(before);
});

test('Renaming follows into speakers, headings and actions, and never into what is said', async ({ page, request, project }) => {
  const { edit, scriptScenes, load, mara } = await film(page, request, project);
  const name = await edit('Mara');
  await name.fill('Nora');
  // The same press must not answer the question it opens.
  await name.press('Enter');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Rename' }).click();
  await expect.poll(async () => (await load()).assets[mara.id].name).toBe('Nora');
  await page.waitForTimeout(AUTOSAVE);
  const [one, two] = await scriptScenes();
  expect(one.elements[0].description).toBe('Nora runs down to the Harbour.');
  expect(one.elements[1].speaker).toMatch(/^nora$/i);
  expect(two.elements[0].line).toBe('Mara, they call me.');
  expect((await load()).assets[mara.id].aliases).toEqual(['The keeper', 'Mara']);

  await page.getByRole('button', { name: 'All cast and places', exact: true }).click();
  await page.getByRole('list', { name: 'Cast and places' }).getByRole('button', { name: /^Harbour/ }).click();
  await page.getByRole('button', { name: 'Edit everything' }).click();
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Quay');
  await page.getByRole('textbox', { name: 'Name', exact: true }).press('Enter');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Rename' }).click();
  await expect.poll(async () => (await scriptScenes())[0].slugline).toBe('EXT. QUAY - NIGHT');
  expect((await scriptScenes())[0].elements[0].description).toBe('Nora runs down to the Quay.');
});

// The chosen shot goes on showing everyone, now with Finn; the others are written out so they stay as they were.
test('Adding someone to one shot leaves the other shots of the scene as they were', async ({ page, request, project }) => {
  const { load, one, finn, mara } = await film(page, request, project);
  await page.getByRole('navigation', { name: 'Film strip' }).getByRole('button', { name: /Scene 1, shot 2/ }).click();
  const room = page.getByRole('region', { name: 'Shot room' });
  await room.getByRole('button', { name: 'Add someone else' }).click();
  await page.getByRole('list', { name: 'Cast and places' }).getByRole('button', { name: /^Finn/ }).click();
  await expect(room.getByRole('checkbox', { name: 'Finn' })).toBeChecked();
  const subjects = async () => (await load()).nodes[one.id].shotList.map((plan: any) => plan.subjectAssetIds?.includes(finn.id) ?? 'everyone');
  await expect.poll(subjects).toEqual([false, 'everyone', false]);
  await page.waitForTimeout(AUTOSAVE);
  expect(await subjects()).toEqual([false, 'everyone', false]);
  expect((await load()).nodes[one.id].shotList[0].subjectAssetIds).toContain(mara.id);
});

test('Typing or duplicating a shot while a cast change is being saved keeps both', async ({ page, request, project }) => {
  const { load, base, one, mara, face } = await film(page, request, project);
  const plans = (await load()).nodes[one.id].shotList;
  const listed = await request.patch(`${base}/nodes/${one.id}`, { data: { shotList: plans.map((plan: any) => ({ ...plan, subjectAssetIds: [mara.id] })) } });
  expect(listed.ok(), await listed.text()).toBeTruthy();
  await page.reload();
  await page.getByRole('navigation', { name: 'Film strip' }).getByRole('button', { name: /Scene 1, shot 1/ }).click();
  const room = page.getByRole('region', { name: 'Shot room' });
  await expect(room.getByRole('textbox', { name: 'What we see' })).toBeVisible();
  let slow = true;
  await page.route('**/cast', async (route) => {
    if (slow) await new Promise((resolve) => setTimeout(resolve, 2500));
    slow = false;
    await route.continue();
  });
  const subjects = async () => (await load()).nodes[one.id].shotList.map((plan: any) => plan.subjectAssetIds);

  await face('Mara').click();
  await page.getByRole('region', { name: 'Mara' }).getByRole('button', { name: 'Not seen in scene 1' }).click();
  await room.getByRole('textbox', { name: 'What we see' }).fill('Only the sea.');
  await expect.poll(async () => (await load()).nodes[one.id].shotList[0].action).toBe('Only the sea.');
  expect(await subjects()).toEqual([[], [], []]);
  await page.waitForTimeout(AUTOSAVE);
  expect(await subjects()).toEqual([[], [], []]);
  await expect(page.getByText('also changed elsewhere')).toHaveCount(0);

  await room.getByRole('button', { name: /shot menu$/ }).click();
  await page.getByRole('menuitem', { name: 'Duplicate' }).click();
  await expect.poll(subjects).toEqual([[], [], [], []]);
});

test('Leaving Image settings or Voice saves what was changed there', async ({ page, request, project }) => {
  const { edit, load, mara } = await film(page, request, project);
  await edit('Mara');
  const panel = page.getByRole('region', { name: 'Mara' });
  await panel.getByRole('button', { name: 'Image settings' }).click();
  await panel.getByPlaceholder('Describe appearance').fill('Wiry, thirty, salt in her hair');
  await panel.getByRole('button', { name: 'Voice' }).click();
  await panel.getByPlaceholder(/Custom prompt/).fill('Dry and slow');
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect.poll(async () => JSON.stringify((await load()).assets[mara.id])).toContain('Wiry, thirty, salt in her hair');
  expect(JSON.stringify((await load()).assets[mara.id].voiceVariants)).toContain('Dry and slow');
});

test('Deleting someone in a shot asks first, cleans the shot, and later edits still save', async ({ page, request, project }) => {
  const { edit, base, load, one, finn } = await film(page, request, project);
  const plans = (await load()).nodes[one.id].shotList;
  const added = await request.patch(`${base}/nodes/${one.id}`, { data: { shotList: [{ ...plans[0], subjectAssetIds: [finn.id] }, ...plans.slice(1)] } });
  expect(added.ok(), await added.text()).toBeTruthy();
  await expect.poll(async () => (await load()).nodes[one.id].shotList[0].subjectAssetIds).toEqual([finn.id]);

  await edit('Finn');
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Delete…' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove from 1 shot and delete' }).click();
  await expect.poll(async () => (await load()).assets[finn.id]).toBeUndefined();
  expect((await load()).nodes[one.id].shotList[0].subjectAssetIds).toEqual([]);

  await page.getByRole('navigation', { name: 'Film strip' }).getByRole('button', { name: /Scene 1, shot 1/ }).click();
  await page.getByRole('textbox', { name: 'What we see' }).fill('Empty quay.');
  await expect.poll(async () => (await load()).nodes[one.id].shotList[0].action).toBe('Empty quay.');
});

test('A rename answered after someone else saved rewrites nothing, and works when tried again', async ({ page, request, project }) => {
  const { edit, base, load, mara, tom, scriptScenes } = await film(page, request, project);
  const name = await edit('Mara');
  await name.fill('Nora');
  await name.press('Enter');
  const question = page.getByRole('alertdialog');
  await expect(question).toBeVisible();
  const other = await request.patch(`${base}/assets/${tom.id}`, { data: { revision: (await load()).revision, coreDescription: 'Changed elsewhere' } });
  expect(other.ok(), await other.text()).toBeTruthy();
  await question.getByRole('button', { name: 'Rename' }).click();
  await expect(page.getByRole('region', { name: 'Mara' })).toContainText('The project changed elsewhere');
  expect((await load()).assets[mara.id].name).toBe('Mara');
  expect((await scriptScenes())[0].elements[0].description).toContain('Mara');

  await name.press('Enter');
  await question.getByRole('button', { name: 'Rename' }).click();
  await expect.poll(async () => (await load()).assets[mara.id].name).toBe('Nora');
});

test('Without room for the column the header opens the list', async ({ page, request, project }) => {
  await page.setViewportSize({ width: 1023, height: 800 });
  const { column } = await film(page, request, project);
  await page.getByRole('button', { name: 'Cast and places' }).click();
  await expect(page.getByRole('searchbox', { name: 'Search cast and places' })).toBeVisible();
  await expect(column).toHaveCount(0);
});

test('Escape closes the card, gives the face its focus back and leaves the shot room open', async ({ page, request, project }) => {
  const { face } = await film(page, request, project);
  await page.getByRole('navigation', { name: 'Film strip' }).getByRole('button', { name: /Scene 1, shot 1/ }).click();
  const room = page.getByRole('region', { name: 'Shot room' });
  await expect(room.getByRole('textbox', { name: 'What we see' })).toBeVisible();
  await face('Mara').click();
  await page.getByRole('region', { name: 'Mara' }).getByRole('textbox').fill('A red scarf');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('region', { name: 'Mara' })).toHaveCount(0);
  await expect(face('Mara')).toBeFocused();
  await expect(room).toBeVisible();
  // What was typed waits for the next time.
  await face('Mara').click();
  await expect(page.getByRole('region', { name: 'Mara' }).getByRole('textbox')).toHaveValue('A red scarf');
});

test('A name in an action line opens its card with Ctrl or Cmd, and the line stays plain text', async ({ page, request, project }) => {
  const { openScript, face, scriptScenes } = await film(page, request, project);
  await openScript();
  const line = page.locator('#action-a1');
  await line.click({ position: { x: 20, y: 10 } });
  await expect(face('Mara').locator('.ring-2')).toBeVisible();
  await line.click({ modifiers: ['ControlOrMeta'], position: { x: 20, y: 10 } });
  await expect(page.getByRole('region', { name: 'Mara' })).toBeVisible();
  await line.fill('Tom waits by the Harbour.');
  await expect.poll(async () => (await scriptScenes())[0].elements[0].description).toBe('Tom waits by the Harbour.');
});
