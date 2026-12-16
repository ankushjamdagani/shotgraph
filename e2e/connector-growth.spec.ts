import { test, expect, writeScriptScenes } from './fixtures';

test('clicking and dragging the + creates children without warnings, including multiple child types', async ({ page, request, scratch }) => {
  const created = await request.post('/api/projects/create', { data: {
    basePresetId: 'naturalist_doc',
    path: scratch, name: 'Connector growth', emptyDAG: false,
    genesisConfig: { branches: [{ id: 1, title: 'A letter', story: 'A letter arrives.', aesthetic: 'Daylight' }] },
  } });
  expect(created.ok(), await created.text()).toBeTruthy();
  const { project } = await created.json();
  const base = '/api/projects/' + project.id;
  const add = async (stage: string, parentId: string, title: string) => {
    const response = await request.post(base + '/nodes', { data: { stage, parentId, title } });
    expect(response.ok(), await response.text()).toBeTruthy();
    return (await response.json()).node;
  };
  const script = await add('script', 'node_story_01', 'Script');
  const scene = (await writeScriptScenes(request, base, script.id, [{ id: 'sc_scene', name: 'Scene' }])).sc_scene;
  // Previs grows from a shot plan, so the Scene needs one.
  const planned = await request.patch(`${base}/nodes/${scene.id}`, {
    data: { shotList: [{ id: 'plan_open', label: 'Opening', action: '', notes: '', duration: 4 }] },
  });
  expect(planned.ok(), await planned.text()).toBeTruthy();
  const failures: string[] = [];
  page.on('response', response => { if (response.url().includes('/api/') && !response.ok()) failures.push(response.url() + ' ' + response.status()); });
  await page.goto('/?projectId=' + project.id);
  await expect(page.locator(`[data-id="${scene.id}"]`)).toBeVisible();
  const findNode = async (title: string) => {
    await page.getByRole('button', { name: 'Find node', exact: true }).click();
    const search = page.getByRole('textbox', { name: 'Find node' });
    await search.fill(title);
    await search.press('Enter');
    await search.press('Escape');
    // Wait for the viewport's fit animation to settle before the gesture.
    await expect.poll(async () => {
      const a = await page.locator('.react-flow__viewport').getAttribute('style');
      await page.waitForTimeout(100);
      return a === await page.locator('.react-flow__viewport').getAttribute('style');
    }).toBeTruthy();
  };
  await findNode('Scene');
  const sceneCard = page.locator(`[data-id="${scene.id}"]`);
  const plus = sceneCard.getByRole('button', { name: 'Add child node', exact: true });
  await plus.click();
  await expect(page.getByRole('menuitem', { name: 'Add Shot', exact: true })).toBeVisible();
  // Sound lives on the Scene, not in a child node.
  await expect(page.getByRole('menuitem', { name: 'Add Sound', exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(plus).toBeFocused();
  await plus.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: 'Add Previs', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(plus).toBeFocused();
  const bounds = (await plus.boundingBox())!;
  const pane = (await page.locator('.react-flow__pane').boundingBox())!;
  const drop = { x: Math.min(bounds.x + 160, pane.x + pane.width - 200), y: Math.min(bounds.y + 120, pane.y + pane.height - 140) };
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await page.mouse.down();
  await page.mouse.move(drop.x, drop.y, { steps: 15 });
  await page.mouse.up();
  const picker = page.getByTestId('canvas-node-drop-menu');
  await expect(picker).toBeVisible();
  const previsBefore = await page.locator('[data-node-stage="previs"]').count();
  await expect(page.getByRole('menuitem', { name: 'Add Previs', exact: true })).toHaveCount(0);
  await picker.getByRole('button', { name: 'Previs · Opening', exact: true }).click();
  await expect(page.locator('[data-node-stage="previs"]')).toHaveCount(previsBefore + 1);
  const saved = await (await request.get(base)).json();
  const savedBoard = Object.values(saved.nodes as Record<string, any>).find(n => n.stage === 'previs' && n.parentId === scene.id
    && !Object.values(project.nodes as Record<string, any>).some(old => old.id === n.id));
  await expect(page.locator('[data-sonner-toast][data-type="error"], [data-sonner-toast][data-type="warning"]')).toHaveCount(0);
  expect(failures).toEqual([]);
  // A used connector must still grow children after its existing wire is selected.
  await findNode('Scene');
  const wire = page.locator(`.react-flow__edge[aria-label="Edge from ${scene.id} to ${savedBoard.id}"] .react-flow__edge-interaction`);
  await wire.click({ force: true });
  await page.keyboard.press('Escape');
  const used = (await plus.boundingBox())!;
  await page.mouse.move(used.x + used.width / 2, used.y + used.height / 2);
  await page.mouse.down();
  await page.mouse.move(used.x + 120, used.y - 120, { steps: 15 });
  await page.mouse.up();
  await expect(picker).toBeVisible();
  await expect(picker.getByRole('button', { name: 'Previs · Opening', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-sonner-toast][data-type="error"], [data-sonner-toast][data-type="warning"]')).toHaveCount(0);
  expect(failures).toEqual([]);
  await page.reload();
  await expect(page.locator('[data-node-stage="previs"]')).toHaveCount(previsBefore + 1);
});


test('every right-edge connection uses a plus in both themes',async({page,project},info)=>{
 await page.goto('/?projectId='+project.id);
 const handles=page.locator('.react-flow__handle-right.source');
 await expect(handles.first()).toBeVisible();
 for(const handle of await handles.all())await expect(handle.locator('svg.lucide-plus')).toHaveCount(1);
 await page.screenshot({path:info.outputPath('output-plus-dark.png')});
 await page.getByTestId('theme-toggle').click();
 for(const handle of await handles.all())await expect(handle.locator('svg.lucide-plus')).toHaveCount(1);
 await page.screenshot({path:info.outputPath('output-plus-light.png')});
});
