import { test, expect } from './fixtures';

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('Scene panel edits Setting, Continuity, Direction and its shot list; Previs owns the light rig', async ({ page, request, project }) => {
  const api = `/api/projects/${project.id}`;
  const script = Object.values(project.nodes).find((node: any) => node.stage === 'script') as any;
  const [first, second] = script.artifacts.scenes as { id: string; timeOfDay: string; locationId: string }[];
  const sceneFor = (latest: any, scriptSceneId: string) => Object.values(latest.nodes).find((node: any) =>
    node.stage === 'scene' && node.artifacts?.scriptSceneId === scriptSceneId) as any;
  const latest = async () => (await (await request.get(api)).json());
  const opening = sceneFor(project, first.id);
  const scene = sceneFor(project, second.id);
  const location = project.assets[second.locationId];

  // The previous scene's "Leaves with" is offered as this scene's "Enters with".
  const leaves = await request.patch(`${api}/nodes/${opening.id}`, {
    data: { artifacts: { ...opening.artifacts, continuity: { enteringState: '', exitingState: 'Coat torn at the sleeve' } } },
  });
  expect(leaves.ok(), await leaves.text()).toBeTruthy();
  // The retired staging text is refused.
  const retired = await request.patch(`${api}/nodes/${scene.id}`, {
    data: { artifacts: { ...scene.artifacts, blocking: { spatialLayout: 'Mara left', directionNote: 'Camera left' } } },
  });
  expect(retired.status()).toBe(400);

  await page.goto(`/?projectId=${project.id}&workspace=nodes`);
  await page.getByRole('button', { name: 'Find node', exact: true }).click();
  const finder = page.getByRole('textbox', { name: 'Find node' });
  await finder.fill(scene.title);
  await finder.press('Enter');
  await finder.press('Escape');
  const card = page.locator(`.react-flow__node[data-id="${scene.id}"]`);
  await card.getByRole('button', { name: 'Open in panel', exact: true }).press('Enter');

  const inspector = page.getByRole('region', { name: 'Selected node inspector' });
  const sections = inspector.getByRole('tablist', { name: 'Scene sections' });
  await expect(sections.getByRole('tab')).toHaveText(['Shots', 'Setting', 'Continuity', 'Sound', 'Direction', 'Assets']);
  const apply = inspector.getByRole('button', { name: 'Apply', exact: true });

  // Setting: location and time of day come from the Script scene.
  await sections.getByRole('tab', { name: 'Setting' }).click();
  await expect(inspector.getByRole('button', { name: location.name, exact: true })).toBeVisible();
  await expect(inspector.getByText(second.timeOfDay, { exact: true })).toBeVisible();
  await inspector.getByRole('textbox', { name: 'Weather' }).fill('Light rain on the skylight');
  const practical = inspector.getByRole('textbox', { name: 'Add practical light' });
  await practical.fill('Desk lamp');
  await practical.press('Enter');
  await expect(inspector.getByRole('button', { name: 'Remove Desk lamp' })).toBeVisible();

  await sections.getByRole('tab', { name: 'Continuity' }).click();
  const enters = inspector.getByRole('textbox', { name: 'Enters with' });
  await expect(enters).toHaveAttribute('placeholder', 'Coat torn at the sleeve');
  await inspector.getByRole('button', { name: 'Use', exact: true }).click();
  await expect(enters).toHaveValue('Coat torn at the sleeve');
  await inspector.getByRole('textbox', { name: 'Leaves with' }).fill('Soaked through');

  await sections.getByRole('tab', { name: 'Direction' }).click();
  await inspector.getByRole('textbox', { name: 'Scene notes' }).fill('Hold the silence before the reveal.');

  // Shots: one shot type per row, and a sketch upload that works from the keyboard.
  await sections.getByRole('tab', { name: 'Shots' }).click();
  await inspector.getByRole('button', { name: 'Rename plan 1', exact: true }).click();
  const rename = inspector.getByRole('textbox', { name: 'Plan 1 label', exact: true });
  await expect(rename).toBeFocused();
  await rename.fill('Opening wide');
  await rename.press('Enter');
  const shotType = inspector.getByRole('button', { name: 'Shot type', exact: true });
  await shotType.click();
  await page.getByRole('menuitemradio', { name: 'Close-up', exact: true }).click();
  await expect(shotType).toHaveText('Close-up');
  const seenFrom = inspector.getByRole('button', { name: 'Seen from', exact: true });
  await seenFrom.click();
  await page.getByRole('menuitemradio', { name: 'Over the shoulder' }).click();
  await expect(seenFrom).toHaveText('Over the shoulder');
  await inspector.getByRole('textbox', { name: 'What we see' }).fill('Mara steps into the rain.');

  await apply.click();
  await expect(apply).toBeDisabled();
  const saved = (await latest()).nodes[scene.id];
  expect(saved.artifacts.environment).toMatchObject({ weather: 'Light rain on the skylight', practicals: ['Desk lamp'] });
  expect(saved.artifacts.continuity).toEqual({ enteringState: 'Coat torn at the sleeve', exitingState: 'Soaked through' });
  expect(saved.artifacts.sceneNotes).toBe('Hold the silence before the reveal.');
  expect(saved.shotList[0]).toMatchObject({ label: 'Opening wide', shotType: 'CU', seenFrom: 'shoulder', action: 'Mara steps into the rain.' });
  await expect(card.getByText('Light rain on the skylight')).toBeVisible();

  const upload = inspector.getByLabel('Upload sketch for plan 1');
  await upload.focus();
  await expect(upload).toBeFocused();
  const chooser = page.waitForEvent('filechooser');
  await upload.press('Space');
  await (await chooser).setFiles({ name: 'frame.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await expect.poll(async () => (await latest()).nodes[scene.id].shotList[0].frame?.mediaUrl).toBeTruthy();

  // The light rig belongs to the Scene's Previs; the Scene's Setting keeps weather and practicals.
  const previs = Object.values((await latest()).nodes).find((node: any) => node.stage === 'previs' && node.parentId === scene.id) as any;
  await page.getByRole('button', { name: 'Find node', exact: true }).click();
  await finder.fill(previs.title);
  await finder.press('Enter');
  await finder.press('Escape');
  await page.locator(`.react-flow__node[data-id="${previs.id}"]`).getByRole('button', { name: 'Open in panel', exact: true }).press('Enter');
  await inspector.getByRole('button', { name: 'Open full screen' }).click();
  await inspector.getByRole('tab', { name: 'Light', exact: true }).click();
  await inspector.getByRole('button', { name: 'Customize lighting', exact: true }).click();
  await inspector.getByText('Light settings').click();
  await inspector.getByRole('textbox', { name: 'Key source' }).fill('skylight');
  await inspector.getByRole('combobox', { name: 'Key hardness' }).selectOption('hard');
  // No shot is approved yet, so the light saves itself.
  await expect.poll(async () => (await latest()).nodes[previs.id].lightRig?.key.hardness, { timeout: 15_000 }).toBe('hard');
  await expect(inspector.getByRole('button', { name: 'Apply', exact: true })).toHaveCount(0);
  const lit = await latest();
  expect(lit.nodes[previs.id].lightRig).toMatchObject({ key: { source: 'skylight', hardness: 'hard' }, keyToFill: 4 });
  expect(lit.nodes[scene.id].artifacts.environment).toEqual({ weather: 'Light rain on the skylight', practicals: ['Desk lamp'] });
});
