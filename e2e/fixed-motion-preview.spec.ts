import { test, expect } from './fixtures';
import fs from 'node:fs/promises';
import path from 'node:path';

async function waitJob(request: any, url: string) {
  await expect.poll(async () => (await (await request.get(url)).json()).job?.status, { timeout: 90000 }).not.toBe('running');
  const result = await (await request.get(url)).json();
  expect(result.job?.status, JSON.stringify(result.job)).toBe('complete');
  return result;
}

test('fixed Motion preview keeps composition pixels at multiple dock sizes', async ({ page, request, project, scratch }) => {
  test.setTimeout(120000);
  const base = `/api/projects/${project.id}`;
  const created = await request.post(base + '/nodes', { data: { stage: 'motion_take', parentId: 'node_shot_01', title: 'Pixel viewport' } });
  const { node, project: first } = await created.json();
  const source = path.join(scratch, 'fixed-source'); await fs.mkdir(source);
  await fs.writeFile(path.join(source, 'index.html'), '<html><style>body{margin:0}#metrics{position:absolute;left:60px;top:100px;font-size:8vw}@media(max-width:500px){#metrics{font-size:10px}}</style><body><div id="metrics"></div><script>window.render=t=>document.querySelector("#metrics").textContent=innerWidth+"x"+innerHeight</script></body></html>');
  const imported = await request.post(`${base}/nodes/${node.id}/motion/import`, { data: { revision: first.revision, sourcePath: source, composition: { runtime: 'web', entry: 'index.html', durationSec: 1, fps: 2, width: 720, height: 1280, parameters: {} } } });
  expect(imported.ok(), await imported.text()).toBeTruthy();
  let current = (await imported.json()).project;
  const prepared = await request.post(`${base}/nodes/${node.id}/motion/prepare`, { data: { revision: current.revision } }); expect(prepared.ok()).toBeTruthy();
  await waitJob(request, `${base}/nodes/${node.id}/motion`);
  await page.goto('/?projectId=' + project.id);
  await page.getByRole('button', { name: 'Find node', exact: true }).click();
  const find = page.getByRole('textbox', { name: 'Find node' }); await find.fill(node.title); await find.press('Enter'); await find.press('Escape');
  await page.locator(`.react-flow__node[data-id="${node.id}"]`).click();
  const frame = page.frameLocator('iframe[title="Motion composition preview"]');
  for (const width of [1720, 1366, 1100]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(frame.locator('#metrics')).toHaveText('720x1280');
    const pixels = await frame.locator('#metrics').evaluate(element => ({ font: getComputedStyle(element).fontSize, left: element.getBoundingClientRect().left }));
    expect(parseFloat(pixels.font)).toBeCloseTo(57.6, 1);
    expect(pixels.left).toBe(60);
  }
  current = await (await request.get(base)).json();
  await request.post(`${base}/nodes/${node.id}/motion/render`, { data: { revision: current.revision } });
  await waitJob(request, `${base}/nodes/${node.id}/motion`);
  expect((await (await request.get(base)).json()).nodes[node.id].artifacts.metadata.video).toMatchObject({ width: 720, height: 1280 });
});
