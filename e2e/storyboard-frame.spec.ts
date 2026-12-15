import { test, expect } from './fixtures';

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('Storyboard batches HUD edits and accepts a frame through a keyboard-accessible upload', async ({ page, request, project }) => {
  const scene = Object.values(project.nodes).find((entry: any) => entry.stage === 'scene') as any;
  const response = await request.post(`/api/projects/${project.id}/nodes`, {
    data: { stage: 'storyboard', parentId: scene.id, title: 'Frame review board' },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
  const { node } = await response.json();
  const createdAsset = await request.post(`/api/projects/${project.id}/assets`, {
    data: { name: 'Mara', category: 'character', bindToNodeId: node.id },
  });
  expect(createdAsset.ok(), await createdAsset.text()).toBeTruthy();
  const { asset } = await createdAsset.json();
  const imported = await request.post(
    `/api/projects/${project.id}/assets/${asset.id}/variants/${asset.defaultVariantId}/import`,
    { data: { base64: png } },
  );
  expect(imported.ok(), await imported.text()).toBeTruthy();

  await page.route('**/api/assets/providers', (route) => route.fulfill({ json: { providers: [{
    id: 'test-image',
    label: 'Test image provider',
    defaultModelId: 'draft',
    models: [{ id: 'draft', label: 'Draft Image' }, { id: 'final', label: 'Final Image' }],
    capabilities: { textToImage: true },
    availability: { status: 'ready' },
  }] } }));
  await page.goto(`/?projectId=${project.id}`);
  await page.getByRole('button', { name: 'Find node', exact: true }).click();
  const finder = page.getByRole('textbox', { name: 'Find node' });
  await finder.fill(node.title);
  await finder.press('Enter');
  await finder.press('Escape');
  const card = page.locator(`.react-flow__node[data-id="${node.id}"]`);
  await expect(card.getByText('No panels yet.', { exact: false })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Play Animatic', exact: true })).toHaveCount(0);
  const flowViewport = page.locator('.react-flow__viewport');
  const viewportZoom = () => flowViewport.evaluate((element) => new DOMMatrix(getComputedStyle(element).transform).a);
  const zoomOut = page.getByRole('button', { name: 'Zoom out', exact: true });
  for (let attempt = 0; attempt < 7 && await viewportZoom() > 0.48; attempt++) await zoomOut.click();
  const zoom = await viewportZoom();
  expect(zoom).toBeLessThan(0.5);
  await page.locator('.react-flow__pane').click({ position: { x: 300, y: 52 } });
  await card.getByText('No panels yet.', { exact: false }).click();
  await expect.poll(viewportZoom).toBeCloseTo(zoom, 3);
  const pane = page.locator('.react-flow__pane');
  const paneBounds = (await pane.boundingBox())!;
  const paneRight = paneBounds.x + paneBounds.width;
  const cardBounds = (await card.boundingBox())!;
  const shift = paneRight - 35 - cardBounds.x;
  const dragStart = await pane.evaluate((element, delta) => {
    const bounds = element.getBoundingClientRect();
    for (let y = bounds.top + 60; y < bounds.bottom - 40; y += 30) {
      for (let x = bounds.left + 100; x + delta < bounds.right - 40; x += 35) {
        if (document.elementFromPoint(x, y) === element) return { x, y };
      }
    }
    return null;
  }, shift);
  expect(dragStart).not.toBeNull();
  await page.mouse.move(dragStart!.x, dragStart!.y);
  await page.mouse.down();
  await page.mouse.move(dragStart!.x + shift, dragStart!.y, { steps: 10 });
  await page.mouse.up();
  const clipped = (await card.boundingBox())!;
  expect(clipped.x + clipped.width).toBeGreaterThan(paneRight);
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
  const clippedZoom = await viewportZoom();
  await card.getByRole('heading', { name: node.title, exact: true }).click({ position: { x: 4, y: 4 } });
  await expect.poll(async () => {
    const bounds = (await card.boundingBox())!;
    return bounds.x + bounds.width;
  }).toBeLessThan(paneRight);
  await expect.poll(viewportZoom).toBeCloseTo(clippedZoom, 3);
  await page.getByRole('button', { name: 'Find node', exact: true }).click();
  await finder.fill(node.title);
  await finder.press('Enter');
  await finder.press('Escape');
  await card.getByRole('button', { name: 'Open in panel', exact: true }).press('Enter');

  const inspector = page.getByRole('region', { name: 'Selected node inspector' });
  await expect(inspector.getByRole('textbox', { name: 'Scene draft direction' })).toBeVisible();
  await expect(inspector.getByRole('tablist', { name: 'Storyboard panels' })).toHaveCount(0);
  const addPanel = async () => {
    if (await inspector.getByRole('tablist', { name: 'Storyboard panels' }).count()) {
      await inspector.getByRole('button', { name: 'Insert after last panel' }).click();
    }
    await page.getByRole('button', { name: 'Add blank', exact: true }).click();
  };
  const apply = inspector.getByRole('button', { name: 'Apply', exact: true });
  const cancel = inspector.getByRole('button', { name: 'Cancel', exact: true });
  const savedBoard = async () => {
    const response = await request.get(`/api/projects/${project.id}`);
    expect(response.ok()).toBeTruthy();
    return (await response.json()).nodes[node.id];
  };

  const renamePanel = async (index: number, label: string) => {
    await inspector.getByRole('button', { name: `Rename panel ${index}`, exact: true }).click();
    const input = inspector.getByRole('textbox', { name: `Panel ${index} label`, exact: true });
    await expect(input).toBeFocused();
    await input.fill(label);
    await input.press('Enter');
  };

  const skillRoute = '**/api/skills/execute';
  let breakdownAttempts = 0;
  let breakdownRequest: { modelEngine?: string; modelName?: string } = {};
  await page.route(skillRoute, (route) => {
    breakdownAttempts += 1;
    breakdownRequest = route.request().postDataJSON();
    return route.fulfill({
      status: 502,
      json: { error: 'Storyboard planner is unavailable.', diagnostics: { provider: 'test' } },
    });
  });
  const breakdownSettings = inspector.getByRole('button', { name: 'Model for scene breakdown' });
  await breakdownSettings.click();
  await page.getByRole('menuitemradio', { name: 'Claude CLI', exact: true }).click();
  await breakdownSettings.click();
  await page.getByRole('menuitem', { name: 'Custom model name…' }).click();
  await page.getByRole('textbox', { name: 'Model name' }).fill('sonnet');
  await page.getByRole('button', { name: 'Use model', exact: true }).click();
  await inspector.getByRole('textbox', { name: 'Scene draft direction' }).fill('Build toward the house.');
  await inspector.getByRole('button', { name: 'Draft panels from scene' }).click();
  await expect(inspector.getByRole('alert').filter({ hasText: 'Storyboard planner is unavailable.' })).toBeVisible();
  expect(breakdownRequest).toMatchObject({ modelEngine: 'claude-cli', modelName: 'sonnet', input: { instruction: 'Build toward the house.' } });
  expect(breakdownRequest).not.toHaveProperty('input.targetPanels'); // the planner derives the count from the scene duration
  await expect(inspector.getByText('Scene breakdown unavailable')).toBeVisible();
  await expect(inspector.getByText('Failure details')).toBeVisible();
  await expect(page.locator('[data-sonner-toast]').filter({ hasText: 'Storyboard planner is unavailable.' })).toHaveCount(0);
  await inspector.getByRole('button', { name: 'Retry breakdown' }).click();
  await expect.poll(() => breakdownAttempts).toBe(2);
  await inspector.getByRole('button', { name: 'Dismiss generation error' }).click();
  await expect(inspector.getByText('Scene breakdown unavailable')).toHaveCount(0);
  await page.unroute(skillRoute);
  await addPanel();
  await expect(inspector.getByRole('tablist', { name: 'Storyboard panels' })).toBeVisible();
  await expect(inspector.getByRole('button', { name: /Draft panels from scene|Redraft panels/ })).toHaveCount(0);
  await expect(inspector.getByRole('button', { name: 'Audio Cut' })).toBeVisible();
  await expect(inspector.getByRole('button', { name: 'Aspect ratio', exact: true })).toHaveCount(0);
  await expect(inspector.getByRole('textbox', { name: 'Action in frame' })).toBeVisible();
  await expect(inspector.getByRole('heading', { name: 'Camera direction' })).toBeVisible();
  const lens = inspector.getByRole('button', { name: 'Lens', exact: true });
  await expect(lens).toHaveText('35mm');
  await inspector.getByRole('button', { name: 'Framing', exact: true }).click();
  await lens.click();
  await expect(page.getByRole('menu')).toHaveCount(1);
  await expect(page.getByRole('menuitemradio', { name: 'Wide shot', exact: true })).toHaveCount(0);
  await page.getByRole('menuitemradio', { name: '50mm' }).click();
  await expect(lens).toHaveText('50mm');
  const framing = inspector.getByRole('button', { name: 'Framing', exact: true });
  await framing.click();
  await page.getByRole('menuitemradio', { name: 'Over the shoulder' }).click();
  await expect(framing).toHaveText('Over the shoulder');
  const movement = inspector.getByRole('button', { name: 'Movement', exact: true });
  await movement.click();
  await page.getByRole('menuitemradio', { name: 'Push-In' }).click();
  await expect(movement).toHaveText('Push-In');
  await renamePanel(1, 'Opening wide');
  await addPanel();
  await expect(inspector.getByRole('heading', { name: 'Panel sequence' })).toHaveCount(0);
  await expect(inspector.getByRole('tab', { name: 'Panel 1: Opening wide' })).toHaveAttribute('aria-selected', 'false');
  await renamePanel(2, 'Close on hands');
  const shotTab = inspector.getByRole('tab', { name: 'Shot & continuity', exact: true });
  const subjectsTab = inspector.getByRole('tab', { name: 'Subjects & reference' });
  await shotTab.press('ArrowRight');
  await expect(subjectsTab).toHaveAttribute('aria-selected', 'true');
  const duration = inspector.getByRole('spinbutton', { name: 'Panel 2 duration' });
  await expect(duration).toBeVisible();
  await duration.fill('5');
  const subject = inspector.getByRole('region', { name: 'Subjects in frame' })
    .getByRole('button', { name: 'Mara', exact: true });
  await inspector.getByRole('button', { name: 'Pick a reference asset' }).click();
  const search = page.getByRole('textbox', { name: 'Search reference assets' });
  await search.fill('missing');
  await expect(page.getByText('No matching assets')).toBeVisible();
  await search.fill('mara');
  await page.getByRole('button', { name: /^Mara \(/ }).click();
  await expect(inspector.getByRole('button', { name: 'Pick a reference asset' })).toContainText('Mara');
  await subject.click();
  await expect(subject).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => subject.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await inspector.getByRole('tab', { name: 'Panel 2: Close on hands' }).press('ArrowLeft');
  await expect(inspector.getByRole('spinbutton', { name: 'Panel 1 duration' })).toBeVisible();
  await expect(inspector.getByRole('spinbutton', { name: 'Panel 2 duration' })).toHaveCount(0);
  await expect(inspector.getByRole('tab', { name: 'Panel 1: Opening wide' })).toHaveAttribute('aria-selected', 'true');
  await inspector.getByRole('button', { name: 'Staging', exact: true }).click();
  await inspector.getByRole('button', { name: 'Shift look', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Mood', exact: true }).click();
  await inspector.getByPlaceholder('Override mood…').fill('Cold');
  // Let the shared editor's autosave interval elapse while the HUD is dirty.
  await page.waitForTimeout(950);
  await inspector.getByTitle('Close', { exact: true }).click();
  await expect(inspector.getByRole('button', { name: 'Keep editing' })).toBeVisible();
  const original = await savedBoard();
  expect(original.storyboardPanels ?? []).toEqual([]);
  expect(original.lookShift?.mood).toBeUndefined();
  await inspector.getByRole('button', { name: 'Keep editing' }).click();
  await cancel.click();
  await expect(apply).toBeDisabled();
  await inspector.getByRole('button', { name: 'Panels', exact: true }).click();
  await expect(inspector.getByRole('textbox', { name: 'Scene draft direction' })).toBeVisible();
  await expect(inspector.getByRole('tablist', { name: 'Storyboard panels' })).toHaveCount(0);

  await addPanel();
  await renamePanel(1, 'Opening wide');
  await addPanel();
  await renamePanel(2, 'Close on hands');
  await subjectsTab.click();
  await expect(duration).toHaveValue('3.5');
  await expect(subject).toHaveAttribute('aria-pressed', 'false');
  await subject.click();
  await inspector.getByRole('button', { name: 'Staging', exact: true }).click();
  await inspector.getByRole('button', { name: 'Shift look', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Mood', exact: true }).click();
  await inspector.getByPlaceholder('Override mood…').fill('Cold');
  const boardRoute = `**/api/projects/${project.id}/nodes/${node.id}`;
  await page.route(boardRoute, (route) => route.request().method() === 'PATCH'
    ? route.fulfill({ status: 422, json: { error: 'Panel duration was rejected.' } })
    : route.continue());
  await apply.click();
  await expect(inspector.getByRole('alert').filter({ hasText: 'Storyboard changes weren’t saved' }))
    .toContainText('Panel duration was rejected.');
  await expect(inspector.getByPlaceholder('Override mood…')).toHaveValue('Cold');
  await expect(page.locator('[data-sonner-toast]').filter({ hasText: 'Panel duration was rejected.' })).toHaveCount(0);
  await page.unroute(boardRoute);
  await apply.click();
  await expect(apply).toBeDisabled();
  const saved = await savedBoard();
  expect(saved.storyboardPanels.map((panel: any) => panel.label)).toEqual(['Opening wide', 'Close on hands']);
  expect(saved.lookShift.mood).toBe('Cold');
  expect(saved.storyboardPanels[1].subjectAssetIds).toEqual([asset.id]);

  await inspector.getByRole('button', { name: 'Panels', exact: true }).click();
  await inspector.getByRole('tab', { name: 'Panel 1: Opening wide' }).click();
  await renamePanel(1, 'Opening close-up');
  await expect(inspector.getByRole('tab', { name: 'Panel 1: Opening close-up' })).toHaveAttribute('aria-selected', 'true');
  await cancel.click();
  await expect(inspector.getByRole('tab', { name: 'Panel 1: Opening wide' })).toHaveAttribute('aria-selected', 'true');
  await inspector.getByRole('tab', { name: 'Panel 1: Opening wide' }).click();
  await inspector.getByRole('button', { name: 'Actions for panel 1', exact: true }).press('Enter');
  await page.getByRole('menuitem', { name: 'Duplicate panel' }).click();
  await expect(inspector.getByRole('tab', { name: 'Panel 2: Opening wide (Copy)', exact: true })).toBeVisible();
  await inspector.getByRole('button', { name: 'Actions for panel 2', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Delete panel' }).click();
  await expect(inspector.getByRole('tab', { name: 'Panel 2: Opening wide (Copy)', exact: true })).toHaveCount(0);
  await expect(apply).toBeDisabled();

  await inspector.getByRole('tab', { name: 'Panel 1: Opening wide' }).click({ position: { x: 20, y: 20 } });
  await expect(inspector.getByText('No frame yet')).toBeVisible();
  const frameModelButton = inspector.getByRole('button', { name: 'Model for frame generation' });
  await frameModelButton.click();
  await page.getByRole('menuitemradio', { name: 'Final Image' }).click();
  await frameModelButton.click();
  await page.getByRole('menuitemradio', { name: 'Cinematic frame' }).click();
  const frameRequest = page.waitForRequest((req) => req.url().endsWith('/frames') && req.method() === 'POST');
  await page.route('**/storyboard-panels/*/frames', (route) =>
    route.fulfill({ status: 502, json: { error: 'Test frame generation stopped.' } }));
  await inspector.getByRole('button', { name: 'Generate Frame' }).click();
  expect((await frameRequest).postDataJSON()).toMatchObject({
    providerId: 'test-image', modelId: 'final', style: 'cinematic_frame',
  });
  await expect(inspector.getByRole('alert').filter({ hasText: 'Test frame generation stopped.' })).toBeVisible();
  const upload = inspector.getByLabel('Upload frame for panel 1');
  await upload.focus();
  await expect(upload).toBeFocused();
  const chooser = page.waitForEvent('filechooser');
  await upload.press('Space');
  await (await chooser).setFiles({
    name: 'frame.png',
    mimeType: 'image/png',
    buffer: Buffer.from(png, 'base64'),
  });
  await expect(inspector.getByRole('img', { name: 'Opening wide' })).toBeVisible();
  await expect(inspector.getByRole('region', { name: 'Storyboard playback' })).toHaveCount(0);

  await inspector.getByTitle('Close', { exact: true }).click();
  await expect(card.getByRole('img', { name: 'Opening wide' })).toBeVisible();
  await expect(card.getByText(/Panel \d+ of \d+/)).toHaveCount(0);
  const cardImage = await card.getByRole('img', { name: 'Opening wide' }).boundingBox();
  const cardNext = card.getByRole('button', { name: 'Next panel', exact: true });
  const nextButton = await cardNext.boundingBox();
  expect(nextButton!.y).toBeGreaterThan(cardImage!.y);
  expect(nextButton!.x + nextButton!.width).toBeLessThan(cardImage!.x + cardImage!.width);
  await cardNext.click();
  await expect(card.getByText('Close on hands', { exact: true })).toBeVisible();
  const progress = card.getByRole('progressbar', { name: 'Animatic progress' });
  await expect(progress).toHaveAttribute('aria-valuenow', '3.5');
  await card.getByRole('button', { name: 'Play Animatic', exact: true }).click();
  await expect.poll(async () => Number(await progress.getAttribute('aria-valuenow'))).toBeGreaterThan(3.5);
  await card.getByRole('button', { name: 'Pause Animatic', exact: true }).click();
  await expect(card.getByText('Close on hands', { exact: true })).toBeVisible();
  await card.getByRole('button', { name: 'Previous panel', exact: true }).click();
  await expect(progress).toHaveAttribute('aria-valuenow', '0');

  const plus = card.getByRole('button', { name: 'Add Previs' });
  const port = await plus.boundingBox();
  expect(port).not.toBeNull();
  const x = port!.x + port!.width / 2;
  const y = port!.y + port!.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 75, y - 70, { steps: 10 });
  await page.mouse.up();
  await page.getByTestId('canvas-node-drop-menu').getByRole('button', { name: 'Close on hands' }).click();
  await expect.poll(async () => (await savedBoard()).storyboardPanels[1].linkedPrevisId).toBeTruthy();
  const previousPanels = (await savedBoard()).storyboardPanels;
  await card.getByRole('button', { name: 'Open in panel', exact: true }).press('Enter');
  await inspector.getByRole('button', { name: 'Insert between panels 1 and 2' }).click();
  const insert = page.getByRole('dialog', { name: 'Insert storyboard panel' });
  await insert.getByRole('textbox').fill('Hold on the door.');
  await insert.getByRole('button', { name: 'Panel aspect ratio' }).click();
  await page.getByRole('menuitemradio', { name: '9:16', exact: true }).click();
  await page.route(skillRoute, (route) => {
    expect(route.request().postDataJSON().input).toMatchObject({
      targetPanels: 1, aspectRatio: '9:16', instruction: 'Hold on the door.',
      insertion: { previous: { id: previousPanels[0].id }, next: { id: previousPanels[1].id } },
    });
    return route.fulfill({ json: { result: { panels: [{ id: previousPanels[0].id, label: 'Door insert', beat: 'Hold on the door.', notes: '', duration: 2 }] } } });
  });
  await insert.getByRole('button', { name: 'Draft panel', exact: true }).click();
  await expect(inspector.getByRole('tab', { name: 'Panel 2: Door insert' })).toHaveAttribute('aria-selected', 'true');
  await apply.click();
  await expect(apply).toBeDisabled();
  const resultPanels = (await savedBoard()).storyboardPanels;
  expect(resultPanels[1]).toMatchObject({ label: 'Door insert', aspectRatio: '9:16' });
  expect(resultPanels[1].id).not.toBe(previousPanels[0].id);
  expect([resultPanels[0], resultPanels[2]]).toEqual(previousPanels);

});
