import { test, expect } from './fixtures';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

test('Take media is normalized to H.264 and plan changes stay separate from media metadata', async ({ request, project, scratch }) => {
  const take = project.nodes.node_footage_01;
  const base = `/api/projects/${project.id}`;
  const source = path.join(scratch, 'prores.mov');
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=320x240:r=25:d=2', '-c:v', 'prores_ks', '-profile:v', '2', '-pix_fmt', 'yuv422p10le', '-threads', '1', source]);
  const imported = await request.post(`${base}/nodes/${take.id}/media?filename=prores.mov&start=0&duration=1.2`, { headers: { 'Content-Type': 'application/octet-stream' }, data: await fs.readFile(source) });
  expect(imported.ok(), await imported.text()).toBeTruthy();
  const { node } = await imported.json();
  expect(node.artifacts.metadata.video).toMatchObject({ codec: 'h264', width: 320, height: 240, fps: 25 });
  const planned = await request.patch(`${base}/nodes/${take.id}`, { data: { plannedDurationSec: 8 } });
  expect(planned.ok(), await planned.text()).toBeTruthy();
  const saved = (await (await request.get(base)).json()).nodes[take.id];
  expect(saved.plannedDurationSec).toBe(8);
  expect(saved.artifacts.metadata.durationSec).toBeCloseTo(1.2, 1);
  expect(saved.artifacts.metadata.video.durationSec).toBeCloseTo(1.2, 1);
});
