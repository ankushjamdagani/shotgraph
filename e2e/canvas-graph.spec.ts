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

    // 4. Click a node to select it; selection opens the docked panel, which closes on demand.
    await flowNodes.first().click();
    const selectedInspector = page.getByRole('region', { name: 'Selected node inspector' });
    await expect(selectedInspector).toBeVisible();
    await selectedInspector.getByRole('button', { name: 'Close panel' }).click();
    await expect(selectedInspector).toHaveCount(0);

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

    const resizeHandle = page.getByRole('button', {name:'Resize minimap'});
    await resizeHandle.focus();
    const originalWidth = (await minimap.boundingBox())!.width;
    await resizeHandle.press('ArrowLeft');
    await expect.poll(async () => (await minimap.boundingBox())!.width).toBe(originalWidth + 20);
    const handle = (await resizeHandle.boundingBox())!;
    await page.mouse.move(handle.x + 10, handle.y + 10);
    await page.mouse.down();
    await page.mouse.move(handle.x - 50, handle.y - 30, {steps:6});
    await page.mouse.up();
    await expect.poll(async () => (await minimap.boundingBox())!.width).toBeGreaterThan(originalWidth + 60);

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

    await expect(page.getByRole('button', { name: 'DaVinci handoff', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Projects', exact: true }).click();
    await expect(page).toHaveURL(url => !url.searchParams.has('projectId'));
  });
});

test('creates a Script from the Story edge and drags the card body', async ({ page, request, scratch }, info) => {
  page.setDefaultTimeout(9000);
  const response = await request.post('/api/projects/create', { data: {
    basePresetId: 'naturalist_doc',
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
    await find.fill('New Script');
    await expect(page.locator('.react-flow__node.graph-search-match')).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'New Script', exact: true })).toHaveCount(0);
    await find.press('Enter');
    await find.press('Escape');
    await card.hover();
    await expect(card.getByRole('button', { name: 'Open in panel' })).toBeVisible();
    await expect(card.getByRole('button', { name: 'Drag node' })).toHaveCount(0);
    await expect(card.getByText('Inspect HUD')).toHaveCount(0);
    await expect(card.locator('.react-flow__handle-top, .react-flow__handle-bottom')).toHaveCount(0);
    await expect(card.getByRole('button', { name: 'Rename title' })).toBeVisible();
    const readScript = async () => {
      const current = await (await request.get(base)).json();
      return Object.values(current.nodes as Record<string, { stage: string; modelEngine: string; position: { x: number; y: number } }>).find(node => node.stage === 'script');
    };
    const before = (await readScript())?.position;
    const body = await card.getByText('New Script', { exact: true }).boundingBox();
    expect(body).toBeTruthy();
    const x = body!.x + body!.width / 2, y = body!.y + body!.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 70, y - 40, { steps: 8 });
    await page.mouse.up();
    await expect.poll(async () => (await readScript())?.position).not.toEqual(before);
    await page.reload();
    await expect(card).toBeVisible();
    await page.getByRole('button', { name: /Fit canvas to screen/i }).click();
    await expect(card).toBeInViewport();
    // The single film Timeline is created automatically; creating a Script adds no other editor.
    await expect(page.locator('[data-node-stage="assembly"]')).toHaveCount(1);
    await page.screenshot({ path: info.outputPath('canvas-controls.png'), animations: 'disabled' });
    await page.getByRole('button', { name: 'Reset zoom to 100%' }).click();
    await expect.poll(() => page.locator('.react-flow__viewport').evaluate(element =>
      new DOMMatrixReadOnly(getComputedStyle(element).transform).a)).toBe(1);
    await page.getByRole('button', { name: 'Find node', exact: true }).click();
    await find.fill('New Script');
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
    await page.getByRole('button', { name: /Fit canvas to screen/i }).click();
    await sceneCard.getByRole('button', { name: 'Add child node' }).click();
    await page.getByRole('menuitem', { name: 'Add storyboard' }).click();
    const shotCard = page.locator('[data-node-stage="storyboard"]');
    await expect(shotCard).toBeVisible();
    await expect.poll(async () => { const [child, owner] = await Promise.all([shotCard.boundingBox(), sceneCard.boundingBox()]); const zoom = await page.locator('.react-flow__viewport').evaluate(el => new DOMMatrixReadOnly(getComputedStyle(el).transform).a); return Math.abs(child!.x - (owner!.x + owner!.width + 56 * zoom)); }).toBeLessThan(2);
    await expect.poll(async () => { const [child, owner] = await Promise.all([shotCard.boundingBox(), sceneCard.boundingBox()]); return Math.abs(child!.y - owner!.y); }).toBeLessThan(2);
    await page.screenshot({ path: info.outputPath('child-adjacent.png'), animations: 'disabled' });
    const current = await (await request.get(base)).json();
    const board = Object.values(current.nodes as Record<string, { id: string; stage: string }>).find(node => node.stage === 'storyboard')!;
    const panelId = 'panel-annex';
    const panels = await request.patch(`${base}/nodes/${board.id}`, { data: { storyboardPanels: [{ id: panelId, label: 'Annex', duration: 3 }] } });
    expect(panels.ok(), await panels.text()).toBeTruthy();
    const created = await request.post(base + '/nodes', { data: { stage: 'previs', title: 'Annex blocking', parentId: board.id, storyboardPanelId: panelId } });
    expect(created.ok(), await created.text()).toBeTruthy();
    const previs = (await created.json()).node;
    await page.reload();
    await page.getByRole('button', { name: 'Find node', exact: true }).click();
    await find.fill('Annex blocking');
    await find.press('Enter');
    const previsCard = page.locator(`[data-id="${previs.id}"]`);
    await previsCard.hover();
    await previsCard.getByText('Annex blocking', { exact: true }).dblclick();
    const inspector = page.getByRole('region', { name: 'Selected node inspector' });
    await expect(inspector.getByRole('heading', { name: 'Annex blocking' })).toBeVisible();
    await inspector.getByRole('tab', { name: 'Camera', exact: true }).click();
    await inspector.getByRole('spinbutton', { name: 'Duration (s)' }).fill('4');
    expect(Object.values((await (await request.get(base)).json()).nodes).filter((node: any) => node.type === 'source.motion')).toHaveLength(0);
    // Clicking the canvas keeps the panel open; closing it saves the pending plan edit.
    await page.locator('.react-flow__pane').click({ position: { x: 300, y: 52 } });
    await expect(inspector).toBeVisible();
    await inspector.getByRole('button', { name: 'Close panel' }).click();
    await expect(inspector).toHaveCount(0);
    await expect.poll(async () => (await (await request.get(base)).json()).nodes[previs.id].plannedDurationSec).toBe(4);
  } finally {
    await request.delete(base);
  }
});

test('direction nodes show inline visual options and save their selection', async ({page,project,request}, testInfo) => {
  const created = await request.post(`/api/projects/${project.id}/nodes`, {data:{stage:'taste',type:'direction.mood',title:'Emotional direction',position:{x:120,y:750}}});
  expect(created.ok()).toBeTruthy();
  const data = await created.json();
  const node = Object.values(data.project.nodes).find((n:any) => n.type === 'direction.mood') as any;
  await page.goto(`/?projectId=${project.id}`);
  await page.getByRole('button',{name:'Reset zoom to 100%'}).click();
  const card = page.locator(`.react-flow__node[data-id="${node.id}"]`);
  await expect(card.getByLabel('Mood options')).toBeVisible();
  await card.getByRole('button',{name:'Next option',exact:true}).click();
  const choice = card.getByRole('button',{name:`Choose ${node.artifacts.metadata.options[1].title}`,exact:true});
  await choice.click();
  await expect(choice).toHaveAttribute('aria-pressed','true');
  await expect.poll(async () => (await (await request.get(`/api/projects/${project.id}`)).json()).nodes[node.id].artifacts.metadata.selected).toBe(node.artifacts.metadata.options[1].title);
  await card.screenshot({path:testInfo.outputPath('nodes-dark.png')});
  await page.evaluate(() => localStorage.setItem('studio_theme','paper-ink'));
  await page.reload();
  await expect(page.locator(`.react-flow__node[data-id="${node.id}"]`).getByLabel('Mood options')).toBeVisible();
  await expect.poll(() => page.locator(`.react-flow__node[data-id="${node.id}"]`).getByLabel('Mood options').evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
  await page.getByRole('button', {name:'Find node',exact:true}).click();
  const search = page.getByRole('textbox', {name:'Find node'});
  await search.fill('Emotional direction');
  await search.press('Enter');
  // Let the authored 320ms focus animation finish before the visual capture.
  await page.waitForTimeout(400);
  await page.locator(`.react-flow__node[data-id="${node.id}"]`).screenshot({path:testInfo.outputPath('nodes-light.png')});
});

test('unreadable project errors appear in a toast without replacing the project list', async ({page,project}) => {
  await page.route(`**/api/projects/${project.id}`, route => route.fulfill({status:422,json:{error:'Project could not be read. Original files were preserved.'}}));
  await page.goto('/');
  const entry = page.locator(`#project-card-${project.id}`).getByRole('button',{name:`Open ${project.name}`,exact:true});
  await entry.click();
  await expect(page.locator('[data-sonner-toast][data-type=error]')).toContainText('Project could not be read');
  await expect(page.getByRole('alert').filter({hasText:'Project could not be read'})).toHaveCount(0);
  await expect(entry).toBeVisible();
});

test('HUD stays open on outside click with sticky header, and Idea/Story bodies scroll past 5 lines with directional fade', async ({ page, request, scratch }) => {
  const longText = Array.from({ length: 10 }, (_, i) => `Line ${i + 1}: An archivist follows a faint signal across the flooded terminal.`).join('\n');
  const created = await request.post('/api/projects/create', {
    data: {
      basePresetId: 'naturalist_doc',
      name: 'HUD & Scroll Review',
      path: scratch,
      emptyDAG: false,
      ideaPrompt: longText,
      genesisConfig: {
        branches: [{ id: 1, title: 'Flooded Signal', story: longText, aesthetic: 'Editorial 35mm' }],
      },
    },
  });
  expect(created.ok()).toBeTruthy();
  const { project } = await created.json();
  const base = `/api/projects/${project.id}`;
  try {
    await page.setViewportSize({ width: 1440, height: 860 });
    await page.goto(`/?projectId=${project.id}`);
    await page.getByRole('button', { name: 'Collapse preview' }).click();
    await page.getByRole('button', { name: /Fit canvas to screen/i }).click();

    // 1. Idea and Story bodies clamp to 5 lines, scroll, and reflect scrollable direction via maskImage
    for (const stage of ['ideation', 'story']) {
      const nodeBody = page.locator(`[data-node-stage="${stage}"] .nowheel`).first();
      await expect(nodeBody).toBeVisible();
      const atTop = await nodeBody.evaluate((el) => ({
        clientHeight: el.clientHeight,
        scrollHeight: el.scrollHeight,
        mask: getComputedStyle(el).maskImage || getComputedStyle(el).webkitMaskImage || '',
      }));
      expect(atTop.scrollHeight).toBeGreaterThan(atTop.clientHeight + 10);
      expect(atTop.clientHeight).toBeLessThanOrEqual(110);
      expect(atTop.mask).toMatch(/(?:transparent|rgba\(0, 0, 0, 0\)) 100%/);
      expect(atTop.mask).not.toMatch(/(?:transparent|rgba\(0, 0, 0, 0\)) 0%/);

      await nodeBody.evaluate((el) => { el.scrollTop = 24; el.dispatchEvent(new Event('scroll')); });
      const inMiddle = await nodeBody.evaluate((el) => getComputedStyle(el).maskImage || getComputedStyle(el).webkitMaskImage || '');
      expect(inMiddle).toMatch(/(?:transparent|rgba\(0, 0, 0, 0\)) 0%/);
      expect(inMiddle).toMatch(/(?:transparent|rgba\(0, 0, 0, 0\)) 100%/);

      await nodeBody.evaluate((el) => { el.scrollTop = el.scrollHeight; el.dispatchEvent(new Event('scroll')); });
      const atBottom = await nodeBody.evaluate((el) => getComputedStyle(el).maskImage || getComputedStyle(el).webkitMaskImage || '');
      expect(atBottom).toMatch(/(?:transparent|rgba\(0, 0, 0, 0\)) 0%/);
      expect(atBottom).not.toMatch(/(?:transparent|rgba\(0, 0, 0, 0\)) 100%/);
    }

    // 2. Open Story HUD, verify outside clicks keep it open, verify sticky header, then switch HUD and close
    const storyCard = page.locator('[data-node-stage="story"]').first();
    const lookCard = page.locator('[data-node-stage="taste"]').first();
    await storyCard.getByRole('button', { name: 'Open in panel' }).click();
    const inspector = page.getByRole('region', { name: 'Selected node inspector' });
    await expect(inspector.getByText('Narrative Arc', { exact: true })).toBeVisible();

    const emptyCanvas = await page.locator('.react-flow__pane').evaluate(pane => {
      const { left, top, width, height } = pane.getBoundingClientRect();
      for (let y = top + 30; y < top + height; y += 30) {
        for (let x = left + 30; x < left + width; x += 30) {
          if (document.elementFromPoint(x, y) === pane) return { x, y };
        }
      }
      throw new Error('No clear canvas area to click.');
    });
    await page.mouse.click(emptyCanvas.x, emptyCanvas.y);
    await expect(inspector.getByText('Narrative Arc', { exact: true })).toBeVisible();

    // A shorter window makes the Story editor overflow the full-height panel.
    await page.setViewportSize({ width: 1440, height: 560 });
    const closeStory = inspector.getByRole('button', { name: 'Close panel' });
    const headerBefore = await closeStory.boundingBox();
    const scrolled = await inspector.locator('[data-inspector-scroll], .overflow-y-auto').evaluateAll(els => {
      const body = els.reverse().find(el => el.scrollHeight > el.clientHeight);
      if (!body) return 0;
      body.scrollTop = 140;
      return body.scrollTop;
    });
    expect(scrolled).toBeGreaterThan(0);
    const headerAfter = await closeStory.boundingBox();
    expect(Math.abs(headerAfter!.y - headerBefore!.y)).toBeLessThanOrEqual(2);

    await lookCard.getByRole('button', { name: 'Open in panel' }).press('Enter');
    await expect(inspector).toContainText('Visual Look');

    await inspector.getByRole('button', { name: 'Close panel' }).click();
    const discard = page.getByRole('button', { name: 'Discard', exact: true });
    await discard.click();
    await expect(inspector).toHaveCount(0);
  } finally {
    await request.delete(base);
  }
});
