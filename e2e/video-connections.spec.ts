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

  await page.goto(`/?projectId=${project.id}&workspace=nodes`);
  await page.locator(`.react-flow__node[data-id="${shot.id}"]`).getByRole('button', { name: 'Open in panel', exact: true }).press('Enter');
  const hud = page.getByRole('region', { name: 'Selected node inspector' });
  await expect(hud.getByRole('tablist')).toHaveCount(0);
  const takes = hud.getByRole('region', { name: 'Takes', exact: true });
  await expect(takes).toBeVisible();
  await expect(hud.getByRole('region', { name: 'Direction', exact: true })).toBeVisible();
  await expect(hud.getByRole('region', { name: 'Visual inputs', exact: true })).toBeVisible();
  await expect(hud.getByRole('button', { name: 'Visual inputs', exact: true })).toHaveAttribute('aria-expanded', 'false');
  await expect(hud.getByRole('button', { name: 'Start frame', exact: true })).toBeHidden();
  await expect(hud.getByRole('link', { name: 'Camera' })).toHaveCount(0);
  await expect(hud.getByRole('link', { name: 'Lighting' })).toHaveCount(0);
  await expect(hud.getByRole('button', { name: 'Camera' })).toHaveCount(0);
  await expect(hud.getByRole('button', { name: 'Lighting' })).toHaveCount(0);

  await takes.getByRole('button', { name: new RegExp(`^${take.title}`) }).click();
  const mainVideo = takes.locator(`video[aria-label="${take.title}"]`);
  await expect(mainVideo).toBeVisible();

  // Preferring a take lives in the Version actions menu; the sample's only take may already be preferred.
  const versionActions = takes.locator('summary[aria-label="Version actions"]');
  await versionActions.click();
  const prefer = takes.getByRole('button', { name: 'Prefer take', exact: true });
  if (await prefer.count()) await prefer.click();
  if (await takes.locator('details[open]').count()) await versionActions.click();

  // The fixture's timeline holds bare scene clips, so this Shot has no placement yet.
  await hud.getByRole('button', { name: 'Use in cut', exact: true }).click();
  await expect(takes.getByText('In cut', { exact: true })).toBeVisible();

  // Verify size switching and persistent selected video.
  await hud.getByRole('button', { name: 'Open full screen', exact: true }).click();
  await expect(hud.getByRole('button', { name: 'Exit full screen', exact: true })).toBeVisible();
  await expect(takes.getByRole('button', { name: '−1 frame', exact: true })).toBeVisible();
  await expect(mainVideo).toBeVisible();
  await hud.getByRole('button', { name: 'Exit full screen', exact: true }).click();
  await expect(hud.getByRole('button', { name: 'Open full screen', exact: true })).toBeVisible();
  await expect(takes.getByRole('button', { name: '−1 frame', exact: true })).toHaveCount(0);
  await expect(mainVideo).toBeVisible();

  // Open Frame direction via Visual inputs -> Start frame, then return via ← Shot with the selected video preserved.
  await hud.getByRole('button', { name: 'Visual inputs', exact: true }).click();
  await expect(hud.getByRole('button', { name: 'Visual inputs', exact: true })).toHaveAttribute('aria-expanded', 'true');
  await hud.getByRole('button', { name: 'Start frame', exact: true }).click();
  await expect(hud.getByRole('textbox', { name: 'Frame direction', exact: true })).toBeVisible();
  await expect(mainVideo).toHaveCount(0);
  await takes.getByRole('button', { name: '← Shot', exact: true }).click();
  await expect(hud.getByRole('textbox', { name: 'Frame direction', exact: true })).toHaveCount(0);
  await expect(mainVideo).toBeVisible();

  const snapshot = async () => (await request.get(base)).json();
  await expect.poll(async () => (await snapshot()).timelines[videoId].sequence.some((clip: { sourceId?: string }) => clip.sourceId === take.id)).toBe(true);
  const timeline = (await snapshot()).timelines[videoId];
  const index = timeline.sequence.findIndex((clip: { sourceId?: string }) => clip.sourceId === take.id);
  const start = timeline.sequence.slice(0, index).reduce((sum: number, clip: { frames: number }) => sum + clip.frames, 0) / timeline.fps;
  await page.getByRole('slider', { name: 'Timeline playhead', exact: true }).fill(String(start));
  await expect.poll(() => page.frameLocator('iframe[title="Timeline composition preview"]').locator('video').evaluate((elm: HTMLVideoElement) => elm.videoWidth)).toBe(160);
});
