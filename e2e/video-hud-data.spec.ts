import { test, expect } from './fixtures';
import fs from 'node:fs/promises';
import path from 'node:path';

async function hud(page: any, id: string, title: string) {
  await page.getByRole('button', { name: 'Find node', exact: true }).click();
  const find = page.getByRole('textbox', { name: 'Find node' }); await find.fill(title); await find.press('Enter'); await find.press('Escape');
  const button = page.locator(`.react-flow__node[data-id="${id}"]`).getByRole('button', { name: 'Open in panel', exact: true }); await button.focus(); await button.press('Enter');
  return page.getByRole('region', { name: 'Selected node inspector' });
}

test('Video HUD shows real timeline data instead of sample scene names or fake coverage', async ({ page, project }, info) => {
  await page.goto('/?projectId=' + project.id);
  const inspector = await hud(page, project.activeWorkingCutId, project.nodes[project.activeWorkingCutId].title);
  await expect(inspector).toContainText('placements');
  await expect(inspector).not.toContainText('BIOMETRIC');
  await expect(inspector).not.toContainText('100% Pipeline Coverage');
  await expect(inspector.getByRole('button', { name: 'Play Sequence', exact: true })).toHaveCount(0);
  await expect(inspector.getByRole('button', { name: 'Play in Video timeline', exact: true })).toBeVisible();
  for (const theme of ['dark', 'light']) {
    await expect(inspector).toContainText('720 × 1280');
    await page.screenshot({ path: info.outputPath(`video-hud-${theme}.png`) });
    if (theme === 'dark') await page.getByTestId('theme-toggle').click();
  }
  await inspector.getByRole('button', { name: 'Play in Video timeline', exact: true }).click();
  await expect(inspector).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Assembly timeline' })).toBeVisible();
});
