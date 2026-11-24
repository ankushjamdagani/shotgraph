import { test, expect } from './fixtures';
import fs from 'node:fs/promises';
import path from 'node:path';

async function hud(page: any, id: string, title: string) {
  await page.getByRole('button', { name: 'Find node', exact: true }).click();
  const find = page.getByRole('textbox', { name: 'Find node' }); await find.fill(title); await find.press('Enter'); await find.press('Escape');
  const button = page.locator(`.react-flow__node[data-id="${id}"]`).getByRole('button', { name: 'Open HUD', exact: true }); await button.focus(); await button.press('Enter');
  return page.getByRole('region', { name: 'Selected node inspector' });
}

test('Shot and Take prompts omit unverified style references and include verified bound assets', async ({ page, request, project, scratch }) => {
  const base = `/api/projects/${project.id}`;
  const invalid = await request.patch(base, { data: { masterStyleAnchorAssetUrl: 'assets/library/anya/three_quarter.png' } });
  // This field is managed by its dedicated endpoint; an unbound project must advertise nothing.
  expect([200, 400]).toContain(invalid.status());
  expect((await (await request.get(`${base}/nodes/node_shot_01/prompt-references`)).json()).references).toEqual([]);
  await page.goto('/?projectId=' + project.id);
  let inspector = await hud(page, 'node_shot_01', project.nodes.node_shot_01.title);
  await inspector.getByRole('button', { name: 'Prompt & Skills', exact: true }).click();
  await expect(inspector).not.toContainText('anya/three_quarter');
  await expect(inspector).toContainText('No verified style reference');
  await fs.mkdir(path.join(scratch, 'assets'), { recursive: true });
  await fs.writeFile(path.join(scratch, 'assets', 'anchor.png'), 'reference-fixture');
  const asset = project.nodes.node_asset_01;
  await request.patch(`${base}/nodes/${asset.id}`, { data: { artifacts: { mediaUrl: 'assets/anchor.png' } } });
  await request.patch(`${base}/nodes/node_shot_01`, { data: { boundAssetIds: [asset.id] } });
  expect((await (await request.get(`${base}/nodes/node_shot_01/prompt-references`)).json()).references).toEqual(['assets/anchor.png']);
  await page.reload(); inspector = await hud(page, 'node_footage_01', project.nodes.node_footage_01.title);
  await inspector.getByRole('button', { name: 'Prompt & AI', exact: true }).click();
  await expect(inspector).toContainText('--sref assets/anchor.png');
  await expect(inspector).not.toContainText('anya/three_quarter');
});
