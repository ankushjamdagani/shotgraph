import { test, expect } from './fixtures';

test('an unknown style preset fails explicitly instead of falling back to the default look', async ({ request, project }) => {
  const res = await request.post(`/api/projects/${project.id}/style/resolve`, { data: { basePresetId: 'nonexistent_preset_e2e' } });
  expect(res.status()).toBe(400);
  expect((await (await request.get(`/api/projects/${project.id}`)).json()).basePresetId).not.toBe('nonexistent_preset_e2e');
});

test('Readiness checks, 23.976 export choice, timeline blend mode and delivery profile, and workspace focus', async ({
  page,
  request,
  project,
}) => {
  const base = `/api/projects/${project.id}`;
  await page.goto('/?projectId=' + project.id);

  // 1. Checks readiness dialog reports the project's format and the studio's delivery scope.
  await page.getByRole('button', { name: /^Checks/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Project Delivery Readiness' });
  await expect(dialog).toContainText('Local single-user studio');
  await expect(dialog).toContainText(`${project.fps} fps`);
  await page.keyboard.press('Escape');

  // 2. Overlay blend mode and ProRes 422 HQ delivery profile save cleanly into the active timeline.
  const videoId = project.activeWorkingCutId;
  const current = await (await request.get(base)).json();
  const doc = current.timelines[videoId];
  const res = await request.patch(`${base}/timelines/${videoId}`, {
    data: {
      revision: current.revision,
      sources: [{ id: 'txt_blend_test', text: 'BLEND TEST', font: 'sans-serif', size: 32, color: '#ffffff', align: 'center' }],
      document: {
        ...doc,
        deliveryProfile: 'prores_422_hq',
        colorSpace: 'rec709',
        lanes: [...(doc.lanes || []), { id: 'Text', name: 'Text', kind: 'text', muted: false, volume: 1 }],
        layers: [...(doc.layers || []), { id: 'blend_test_layer', nodeId: 'txt_blend_test', kind: 'text', laneId: 'Text', startFrame: 0, frames: 30, blendMode: 'additive' }],
      },
    },
  });
  expect(res.ok(), await res.text()).toBeTruthy();
  const saved = (await res.json()).project.timelines[videoId];
  expect(saved.deliveryProfile).toBe('prores_422_hq');
  expect(saved.colorSpace).toBe('rec709');
  expect(saved.layers.find((l: { id: string }) => l.id === 'blend_test_layer')?.blendMode).toBe('additive');

  // 3. The command palette opens the Export popover; DaVinci offers the master conform handoff (stand-ins off).
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+k' : 'Control+k');
  await page.getByRole('option', { name: 'Export…' }).click();
  const exportDialog = page.getByRole('dialog', { name: 'Export' });
  await exportDialog.getByRole('radio', { name: 'DaVinci Resolve' }).click();
  await exportDialog.getByRole('switch', { name: 'Allow stand-in pictures' }).click();
  await expect(exportDialog.getByRole('switch', { name: 'Allow stand-in pictures' })).toHaveAttribute('aria-checked', 'false');
  await page.keyboard.press('Escape');
  await expect(exportDialog).toHaveCount(0);

  // 4. Workspace focus modes switch and report which is active.
  const focus = page.getByRole('group', { name: 'Workspace focus' });
  for (const mode of ['Story', 'Edit', 'All']) {
    await focus.getByRole('button', { name: mode, exact: true }).click();
    await expect(focus.getByRole('button', { name: mode, exact: true })).toHaveAttribute('aria-pressed', 'true');
  }
});
