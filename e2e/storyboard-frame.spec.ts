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

  await page.goto(`/?projectId=${project.id}`);
  await page.getByRole('button', { name: 'Find node', exact: true }).click();
  const finder = page.getByRole('textbox', { name: 'Find node' });
  await finder.fill(node.title);
  await finder.press('Enter');
  await finder.press('Escape');
  const card = page.locator(`.react-flow__node[data-id="${node.id}"]`);
  await expect(card.getByText('No panels yet.', { exact: false })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Play Animatic', exact: true })).toHaveCount(0);
  await card.getByRole('button', { name: 'Open HUD', exact: true }).press('Enter');

  const inspector = page.getByRole('region', { name: 'Selected node inspector' });
  await expect(inspector.getByText(/Add a panel to start the storyboard/)).toBeVisible();
  const addPanel = inspector.getByRole('button', { name: 'Add panel', exact: true });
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

  await addPanel.click();
  await expect(inspector.getByLabel('Lens', { exact: true })).toHaveValue('35mm');
  await renamePanel(1, 'Opening wide');
  await addPanel.click();
  await expect(inspector.getByRole('heading', { name: 'Panel sequence' })).toBeInViewport();
  await expect(inspector.getByRole('button', { name: 'Panel 1: Opening wide' })).toHaveAttribute('aria-expanded', 'false');
  await renamePanel(2, 'Close on hands');
  const shotTab = inspector.getByRole('tab', { name: 'Shot', exact: true });
  const subjectsTab = inspector.getByRole('tab', { name: 'Subjects & reference' });
  await shotTab.press('ArrowRight');
  await expect(subjectsTab).toHaveAttribute('aria-selected', 'true');
  const duration = inspector.getByRole('spinbutton', { name: 'Panel 2 duration' });
  await expect(duration).toBeVisible();
  await duration.fill('5');
  const subject = inspector.getByRole('region', { name: 'Subjects in frame' })
    .getByRole('button', { name: 'Mara', exact: true });
  await subject.click();
  await expect(subject).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => subject.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await inspector.getByRole('button', { name: 'Panel 1: Opening wide' }).press('Enter');
  await expect(inspector.getByRole('button', { name: 'Panel 1: Opening wide' })).toHaveAttribute('aria-expanded', 'true');
  await inspector.getByRole('button', { name: 'Direction', exact: true }).click();
  await inspector.getByRole('textbox').first().fill('Cold');
  // Let the shared editor's autosave interval elapse while the HUD is dirty.
  await page.waitForTimeout(950);
  await inspector.getByTitle('Close', { exact: true }).click();
  await expect(inspector.getByRole('button', { name: 'Keep editing' })).toBeVisible();
  const original = await savedBoard();
  expect(original.storyboardPanels ?? []).toEqual([]);
  expect(original.direction?.mood).toBeUndefined();
  await inspector.getByRole('button', { name: 'Keep editing' }).click();
  await cancel.click();
  await expect(apply).toBeDisabled();
  await expect(inspector.getByRole('textbox').first()).toHaveValue('');
  await inspector.getByRole('button', { name: 'Panels', exact: true }).click();
  await expect(inspector.getByText(/Add a panel to start the storyboard/)).toBeVisible();

  await addPanel.click();
  await renamePanel(1, 'Opening wide');
  await addPanel.click();
  await renamePanel(2, 'Close on hands');
  await subjectsTab.click();
  await expect(duration).toHaveValue('3.5');
  await expect(subject).toHaveAttribute('aria-pressed', 'false');
  await subject.click();
  await inspector.getByRole('button', { name: 'Direction', exact: true }).click();
  await inspector.getByRole('textbox').first().fill('Cold');
  await apply.click();
  await expect(apply).toBeDisabled();
  const saved = await savedBoard();
  expect(saved.storyboardPanels.map((panel: any) => panel.label)).toEqual(['Opening wide', 'Close on hands']);
  expect(saved.direction.mood).toBe('Cold');
  expect(saved.storyboardPanels[1].subjectAssetIds).toEqual([asset.id]);

  await inspector.getByRole('button', { name: 'Panels', exact: true }).click();
  await renamePanel(1, 'Opening close-up');
  await expect(inspector.getByRole('button', { name: 'Panel 1: Opening close-up' })).toHaveAttribute('aria-expanded', 'false');
  await cancel.click();
  await expect(inspector.getByRole('button', { name: 'Panel 1: Opening wide' })).toHaveAttribute('aria-expanded', 'false');
  await inspector.getByRole('button', { name: 'Actions for panel 1', exact: true }).press('Enter');
  await page.getByRole('menuitem', { name: 'Duplicate panel' }).click();
  await expect(inspector.getByRole('button', { name: 'Panel 2: Opening wide (Copy)', exact: true })).toBeVisible();
  await inspector.getByRole('button', { name: 'Actions for panel 2', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Delete panel' }).click();
  await expect(inspector.getByRole('button', { name: 'Panel 2: Opening wide (Copy)', exact: true })).toHaveCount(0);
  await expect(apply).toBeDisabled();

  await inspector.getByRole('button', { name: 'Panel 1: Opening wide' }).click({ position: { x: 20, y: 20 } });
  await expect(inspector.getByText('No frame yet')).toBeVisible();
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
  await card.getByRole('button', { name: 'Next panel', exact: true }).click();
  await expect(card.getByText('Panel 2 of 2')).toBeVisible();
  const progress = card.getByRole('progressbar', { name: 'Animatic progress' });
  await expect(progress).toHaveAttribute('aria-valuenow', '3.5');
  await card.getByRole('button', { name: 'Play Animatic', exact: true }).click();
  await expect.poll(async () => Number(await progress.getAttribute('aria-valuenow'))).toBeGreaterThan(3.5);
  await card.getByRole('button', { name: 'Pause Animatic', exact: true }).click();
  await expect(card.getByText('Panel 2 of 2')).toBeVisible();
  await card.getByRole('button', { name: 'Previous panel', exact: true }).click();
  await expect(progress).toHaveAttribute('aria-valuenow', '0');

});
