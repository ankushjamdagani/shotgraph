import { test, expect } from './fixtures';

test.describe('Spatial Director Canvas & Composable DAG', () => {
  test('renders canvas nodes, allows selection, and displays playback dock', async ({ page, project, request }) => {
    page.setDefaultTimeout(9000);
    // 1. Navigate to workspace canvas with known project Vguj34w5
    await page.goto(`/?projectId=${project.id}`);

    await expect(page.getByRole('toolbar', { name: 'Canvas tools' })).toBeVisible({ timeout: 15000 });
    await expect(page.getByText('Spatial Canvas', { exact: true })).toHaveCount(0);

    const beautifyBtn = page.getByRole('button', { name: 'Auto-arrange', exact: true });
    await expect(beautifyBtn).toBeVisible();

    // 3. Assert React Flow nodes are rendered on canvas
    const flowNodes = page.locator('.react-flow__node');
    await expect(flowNodes.first()).toBeVisible({ timeout: 10000 });
    const count = await flowNodes.count();
    expect(count).toBeGreaterThan(0);

    // 4. Click a node to select it
    await flowNodes.first().click();

    await expect(page.getByRole('button', { name: 'Fit View', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Reset zoom to 100%' }).click();
    await expect.poll(() => page.locator('.react-flow__viewport').evaluate(element =>
      new DOMMatrixReadOnly(getComputedStyle(element).transform).a)).toBe(1);
    const minimap = page.getByTestId('rf__minimap');
    const mapBounds = (await minimap.boundingBox())!;
    await page.mouse.move(mapBounds.x + 30, mapBounds.y + 30);
    await page.mouse.down();
    await page.mouse.move(mapBounds.x - 100, mapBounds.y - 60, { steps: 8 });
    await page.mouse.up();
    await expect.poll(async () => (await minimap.boundingBox())!.x).toBeLessThan(mapBounds.x - 50);

    // 5. Assert Bottom Playback Dock exists with SMPTE timecode
    const dockTimecode = page.locator('text=/00:00:00/').first();
    await expect(dockTimecode).toBeVisible();

    const title = page.getByRole('button', { name: project.name, exact: true });
    await title.click();
    const titleMenu = page.getByTestId('project-title-menu');
    await expect(titleMenu).toBeVisible();
    await expect.poll(async () => (await titleMenu.boundingBox())?.width).toBe((await title.boundingBox())?.width);
    const pane = page.locator('.react-flow__pane');
    await page.mouse.click(650, 105);
    await expect(titleMenu).toHaveCount(0);
    await page.getByRole('button', { name: 'Find node', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Find node' })).toBeFocused();
    await page.mouse.click(650, 105);
    await expect(page.getByRole('textbox', { name: 'Find node' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Add note', exact: true }).dragTo(pane, { targetPosition: { x: 380, y: 150 } });
    const note = page.locator('.react-flow__node-stickyNote').first();
    await expect(note).toBeVisible();
    const noteBefore = (await note.boundingBox())!;
    const noteId = await note.getAttribute('data-id');
    const notePosition = async () => (await (await request.get('/api/projects/' + project.id)).json())
      .stickyNotes?.find((item: { id: string }) => item.id === noteId)?.position;
    await expect.poll(notePosition).toBeDefined();
    const originalPosition = await notePosition();
    await page.mouse.move(noteBefore.x + 60, noteBefore.y + 78);
    await page.mouse.down();
    await page.mouse.move(noteBefore.x + 130, noteBefore.y + 125, { steps: 8 });
    await page.mouse.up();
    await expect.poll(async () => (await note.boundingBox())!.x).toBeGreaterThan(noteBefore.x + 50);
    await expect.poll(notePosition).not.toEqual(originalPosition);

    // 6. Assert Blender and DaVinci export buttons are present in dock
    const davinciBtn = page.getByRole('button', { name: /Export DaVinci/i }).first();
    await expect(davinciBtn).toBeVisible();

    const blenderBtn = page.getByRole('button', { name: /Blender/i }).first();
    await expect(blenderBtn).toBeVisible();
    await page.getByRole('button', { name: 'Projects', exact: true }).click();
    const confirmExit = page.getByRole('dialog', { name: 'Return to Projects?' });
    await expect(confirmExit).toBeVisible();
    await confirmExit.getByRole('button', { name: 'Stay', exact: true }).click();
    await expect(title).toBeVisible();
    await page.getByRole('button', { name: 'Projects', exact: true }).click();
    await confirmExit.getByRole('button', { name: 'Go to Projects', exact: true }).click();
    await expect(page).toHaveURL(url => !url.searchParams.has('projectId'));
  });
});

test('creates a Script from the Story edge, configures its engine and drags the card body', async ({ page, request, scratch }, info) => {
  page.setDefaultTimeout(9000);
  const response = await request.post('/api/projects/create', { data: {
    name: 'Canvas controls review', path: scratch, emptyDAG: false, ideaPrompt: 'An archivist crosses a dark station.',
    genesisConfig: { branches: [{ id: 1, title: 'The Annex', story: 'An archivist crosses a dark station.', aesthetic: 'Editorial 35mm' }] },
  } });
  expect(response.ok()).toBeTruthy();
  const { project } = await response.json();
  const base = '/api/projects/' + project.id;
  try {
    await page.goto('/?projectId=' + project.id);
    const story = page.locator('[data-node-stage="story"]').filter({ hasText: 'The Annex' });
    const plus = story.getByRole('button', { name: 'Add script', exact: true });
    await expect(plus).toBeVisible();
    await expect(story.locator('.react-flow__handle.source').getByRole('button', { name: 'Add script' })).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Add script', exact: true })).toHaveCount(1);
    const port = (await plus.boundingBox())!;
    await page.mouse.move(port.x + port.width / 2, port.y + port.height / 2);
    await page.mouse.down();
    await page.mouse.move(port.x + 44, port.y + 76, { steps: 8 });
    await page.mouse.up();
    await expect(page.getByRole('button', { name: 'Add script', exact: true })).toHaveCount(2);
    await page.getByTestId('canvas-node-drop-menu').getByRole('button', { name: 'Add script' }).click();
    const card = page.locator('[data-node-stage="script"]');
    await expect(card).toBeVisible();
    const createdAt = (await card.boundingBox())!;
    expect(Math.abs(createdAt.x - (port.x + 44))).toBeLessThan(2);
    expect(Math.abs(createdAt.y - (port.y + 76))).toBeLessThan(2);
    await page.screenshot({ path: info.outputPath('connector-drop.png'), animations: 'disabled' });
    await expect(page.getByRole('region', { name: 'Selected node inspector' })).toHaveCount(0);
    await expect(page.getByRole('textbox', { name: 'Find node' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Find node', exact: true }).click();
    const find = page.getByRole('textbox', { name: 'Find node' });
    await find.fill('New Screenplay Beat');
    await expect(page.locator('.react-flow__node.graph-search-match')).toHaveCount(2);
    await expect(page.getByRole('button', { name: 'New Screenplay Beat', exact: true })).toHaveCount(0);
    await find.press('Enter');
    await find.press('Escape');
    await card.hover();
    await expect(card.getByRole('button', { name: 'Configure' })).toBeVisible();
    await expect(card.getByRole('button', { name: 'Drag node' })).toHaveCount(0);
    await expect(card.getByText('Inspect HUD')).toHaveCount(0);
    await expect(card.locator('.react-flow__handle-top, .react-flow__handle-bottom')).toHaveCount(0);
    const menu = card.getByRole('button', { name: 'More actions' });
    await menu.click();
    await expect(page.getByRole('menuitem', { name: 'Rename' })).toBeVisible();
    await page.screenshot({ path: info.outputPath('node-actions.png'), animations: 'disabled' });
    await page.keyboard.press('Escape');
    await card.getByRole('button', { name: 'Color tag' }).click();
    await expect(card).toHaveClass(/graph-card-selected/);
    await page.getByRole('menuitem', { name: 'Blue' }).click();
    await expect(card).toHaveCSS('border-left-width', '3px');
    await card.getByRole('combobox', { name: 'Model' }).selectOption('codex-cli');
    const readScript = async () => {
      const current = await (await request.get(base)).json();
      return Object.values(current.nodes as Record<string, { stage: string; modelEngine: string; position: { x: number; y: number } }>).find(node => node.stage === 'script');
    };
    await expect.poll(async () => (await readScript())?.modelEngine).toBe('codex-cli');
    const before = (await readScript())?.position;
    const body = await card.getByText('New Screenplay Beat', { exact: true }).boundingBox();
    expect(body).toBeTruthy();
    const x = body!.x + body!.width / 2, y = body!.y + body!.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 70, y - 40, { steps: 8 });
    await page.mouse.up();
    await expect.poll(async () => (await readScript())?.position).not.toEqual(before);
    await page.reload();
    await expect(card.getByRole('combobox', { name: 'Model' })).toHaveValue('codex-cli');
    await expect(card).toBeVisible();
    await page.getByRole('button', { name: /Fit canvas to screen/i }).click();
    await expect(page.locator('.react-flow__node').filter({ hasText: 'Working cut' }).first()).toBeInViewport();
    await page.screenshot({ path: info.outputPath('canvas-controls.png'), animations: 'disabled' });
    await page.getByRole('button', { name: 'Reset zoom to 100%' }).click();
    await expect.poll(() => page.locator('.react-flow__viewport').evaluate(element =>
      new DOMMatrixReadOnly(getComputedStyle(element).transform).a)).toBe(1);
    await page.getByRole('button', { name: 'Find node', exact: true }).click();
    await find.fill('New Screenplay Beat');
    await find.press('Enter');
    await find.press('Escape');
    const scriptPlus = card.getByRole('button', { name: 'Add scene', exact: true });
    await scriptPlus.hover();
    const scriptPort = (await scriptPlus.boundingBox())!;
    const sceneDrop = { x: scriptPort.x + 100, y: scriptPort.y + 85 };
    await page.mouse.move(scriptPort.x + scriptPort.width / 2, scriptPort.y + scriptPort.height / 2);
    await page.mouse.down();
    await page.mouse.move(sceneDrop.x, sceneDrop.y, { steps: 8 });
    await page.mouse.up();
    await page.getByTestId('canvas-node-drop-menu').getByRole('button', { name: 'Add scene' }).click();
    const sceneCard = page.locator('[data-node-stage="scene"]');
    await expect(sceneCard).toBeVisible();
    const sceneAt = (await sceneCard.boundingBox())!;
    expect(Math.abs(sceneAt.x - sceneDrop.x)).toBeLessThan(2);
    expect(Math.abs(sceneAt.y - sceneDrop.y)).toBeLessThan(2);
    await page.screenshot({ path: info.outputPath('connector-drop-100.png'), animations: 'disabled' });
    await sceneCard.getByRole('button', { name: 'Add child node' }).click();
    await page.getByRole('menuitem', { name: 'Add shot' }).click();
    const shotCard = page.locator('[data-node-stage="shot"]');
    await expect(shotCard).toBeVisible();
    const shotAt = (await shotCard.boundingBox())!;
    expect(Math.abs(shotAt.x - (sceneAt.x + sceneAt.width + 56))).toBeLessThan(2);
    expect(Math.abs(shotAt.y - sceneAt.y)).toBeLessThan(2);
    await page.screenshot({ path: info.outputPath('child-adjacent.png'), animations: 'disabled' });
    const current = await (await request.get(base)).json();
    const shot = Object.values(current.nodes as Record<string, { id: string; stage: string }>).find(node => node.stage === 'shot')!;
    const add = async (stage: string, title: string, parentId: string) => {
      const result = await request.post(base + '/nodes', { data: { stage, title, parentId } });
      expect(result.ok(), await result.text()).toBeTruthy();
      return (await result.json()).node;
    };
    const previs = await add('previs', 'Annex blocking', shot.id);
    await page.route('**/previs-layout', route => route.fulfill({ json: {
      layout: { objects: [{ name: 'Station desk', shape: 'box', color: '#6495ed', size: [1, 1, 1], position: [0, 0.5, 0] }] },
    } }));
    await page.reload();
    await page.getByRole('button', { name: 'Find node', exact: true }).click();
    await find.fill('Annex blocking');
    await find.press('Enter');
    const previsCard = page.locator(`[data-id="${previs.id}"]`);
    await previsCard.hover();
    await previsCard.getByRole('combobox', { name: 'Model' }).selectOption('claude-cli');
    await expect.poll(async () => (await (await request.get(base)).json()).nodes[previs.id].modelEngine).toBe('claude-cli');
    await previsCard.getByText('Annex blocking', { exact: true }).dblclick();
    const inspector = page.getByRole('region', { name: 'Selected node inspector' });
    await inspector.getByRole('button', { name: 'Generate 3D layout' }).click();
    await expect(inspector.getByText('Review the layout', { exact: false })).toBeVisible();
    const takeSaved = page.waitForResponse(response => response.url().endsWith('/three-takes') && response.ok());
    await inspector.getByRole('button', { name: 'Save as editable 3D take' }).click();
    const { node } = await (await takeSaved).json();
    expect(JSON.stringify(node.artifacts.metadata.three.scene)).toContain('Station desk');
    await page.locator('.react-flow__pane').click({ position: { x: 300, y: 52 } });
    await expect(inspector).toHaveCount(0);
    await expect(page.locator('.graph-card-selected')).toHaveCount(0);
  } finally {
    await request.delete(base);
  }
});
