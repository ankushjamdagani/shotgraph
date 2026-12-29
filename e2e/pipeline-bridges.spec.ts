import { test, expect } from './fixtures';

test.describe('External Production Tool Bridges (DaVinci & Blender)', () => {
  test('the header Export is the only export entry: three formats, no export buttons in the timeline', async ({ page, project }) => {
    await page.goto(`/?projectId=${project.id}&workspace=nodes`);
    await expect(page.getByTestId('timeline-editor-workspace')).toBeVisible({ timeout: 15000 });
    for (const name of ['Export MP4', 'Export sources', 'DaVinci handoff']) {
      await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0);
    }
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+e' : 'Control+e');
    const popover = page.getByRole('dialog', { name: 'Export' });
    await popover.getByRole('button', { name: 'Change', exact: true }).click();
    for (const name of ['Video file', 'DaVinci Resolve', 'Source package']) await expect(popover.getByRole('radio', { name })).toBeVisible();
    await popover.getByRole('radio', { name: 'DaVinci Resolve' }).click();
    await expect(popover).toContainText('FCPXML');
    await page.keyboard.press('Escape');
    await expect(popover).toHaveCount(0);
  });

  test('generates Blender scene assembly python script via API bridge', async ({ request, project }) => {
    const res = await request.post('/api/export/blender', {
      data: { projectId: project.id },
    });

    expect(res.ok()).toBeTruthy();
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.scriptContent).toContain('import bpy');
    expect(data.scriptContent).toContain('VS_Camera');
    expect(data.cliCommand).toContain('blender -b -P');
  });
});
