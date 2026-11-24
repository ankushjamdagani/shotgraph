import { test, expect } from './fixtures';

for (const legacy of [false, true]) {
  test(`Shot ratio agrees across HUD, save, card and prompt${legacy ? ' with a legacy override' : ''}`, async ({ page, request, project }) => {
    const base = `/api/projects/${project.id}`;
    const initial = legacy ? '4:3' : '9:16';
    const chosen = legacy ? '2.39:1' : '16:9';
    const settings = await request.patch(base, { data: { aspectRatio: '9:16' } });
    expect(settings.ok()).toBeTruthy();
    if (legacy) {
      const patched = await request.patch(`${base}/nodes/node_shot_01`, { data: { shotContextOverrides: { aspectRatio: '4:3 Academy' } } });
      expect(patched.ok()).toBeTruthy();
    }
    async function open() {
      await page.getByRole('button', { name: 'Find node', exact: true }).click();
      const find = page.getByRole('textbox', { name: 'Find node' });
      await find.fill('Shot 1'); await find.press('Enter'); await find.press('Escape');
      const button = page.locator('.react-flow__node[data-id="node_shot_01"]').getByRole('button', { name: 'Open HUD', exact: true });
      await button.focus(); await button.press('Enter');
    }
    await page.goto('/?projectId=' + project.id);
    await open();
    const select = page.getByRole('combobox', { name: 'Shot aspect ratio', exact: true });
    const card = page.locator('.react-flow__node[data-id="node_shot_01"]');
    await expect(select).toHaveValue(initial);
    await expect(card).toContainText(initial + ' · Eye Level');
    await select.selectOption(chosen);
    await expect.poll(async () => (await (await request.get(base)).json()).nodes.node_shot_01.shotContextOverrides?.aspectRatio).toBe(chosen);
    await expect(card).toContainText(chosen + ' · Eye Level');
    const prompt = await request.post(`${base}/nodes/node_shot_01/synthesize-prompt`, { data: { targetPlatform: 'runway' } });
    expect(prompt.ok(), await prompt.text()).toBeTruthy();
    const { result } = await prompt.json();
    expect(result.technicalParameters.aspectRatio).toBe(chosen);
    expect(result.aspectRatioFlag).toBe('--ar ' + chosen);
    await page.reload(); await open();
    await expect(select).toHaveValue(chosen);
    await expect(card).toContainText(chosen + ' · Eye Level');
  });
}
