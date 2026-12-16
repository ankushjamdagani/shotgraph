import { execFileSync } from 'node:child_process';
import { test, expect } from './fixtures';

test('the Shot’s ★ take plays in the film timeline and previews', async ({ page, request, project }) => {
  const base = `/api/projects/${project.id}`;
  const shot = project.nodes.node_shot_01;
  const take = project.nodes.node_footage_01;
  const videoId = project.activeWorkingCutId;
  const video = execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=160x90:r=30:d=2',
    '-c:v', 'libx264', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4', 'pipe:1']);
  const imported = await request.post(`${base}/nodes/${take.id}/media?filename=take.mp4&start=0&duration=2`, {
    headers: { 'Content-Type': 'application/octet-stream' }, data: video,
  });
  expect(imported.ok(), await imported.text()).toBeTruthy();

  await page.goto(`/?projectId=${project.id}`);
  await page.locator(`.react-flow__node[data-id="${shot.id}"]`).getByRole('button', { name: 'Open in panel', exact: true }).press('Enter');
  const hud = page.getByRole('region', { name: 'Selected node inspector' });
  await hud.getByRole('button', { name: new RegExp(`^${take.title}`) }).click();
  // Preferring a take is what puts it in the timeline; the sample's only take may already be preferred.
  const prefer = hud.getByRole('button', { name: 'Prefer take', exact: true });
  if (await prefer.count()) await prefer.click();
  // The fixture's timeline holds bare scene clips, so this Shot has no placement yet.
  await hud.getByRole('button', { name: 'Add to timeline', exact: true }).click();
  await expect(hud.getByText('In timeline', { exact: true })).toBeVisible();
  const snapshot = async () => (await request.get(base)).json();
  await expect.poll(async () => (await snapshot()).timelines[videoId].sequence.some((clip: { sourceId?: string }) => clip.sourceId === take.id)).toBe(true);
  const timeline = (await snapshot()).timelines[videoId];
  const index = timeline.sequence.findIndex((clip: { sourceId?: string }) => clip.sourceId === take.id);
  const start = timeline.sequence.slice(0, index).reduce((sum: number, clip: { frames: number }) => sum + clip.frames, 0) / timeline.fps;
  await page.getByRole('slider', { name: 'Timeline playhead', exact: true }).fill(String(start));
  await expect.poll(() => page.frameLocator('iframe[title="Timeline composition preview"]').locator('video').evaluate((elm: HTMLVideoElement) => elm.videoWidth)).toBe(160);
});
