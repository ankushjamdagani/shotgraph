import { cameraOf } from './cameras';
import fs from 'node:fs';
import path from 'node:path';
import { activePrevis } from '../server/src/domain/activeChoices';
import type { FilmProject } from '../client/src/types';
import { resolveMediaPreviewSrc } from '../client/src/utils/storyboardPreview';
import { sceneTool } from './steps';
import { test, expect, writeScriptScenes } from './fixtures';

test.use({ actionTimeout: 15_000 });

test('Write navigates the whole film: script, film stage, shot room and cut', async ({
  page,
  request,
  project,
}) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/monitoring', (r) => r.fulfill({ json: { services: [] } }));

  const captureDir = process.env.WRITE_FLOW_CAPTURE;
  const capture = async (name: string) => {
    if (!captureDir) return;
    fs.mkdirSync(captureDir, { recursive: true });
    await page.screenshot({ path: path.join(captureDir, `${name}.png`), fullPage: false });
  };

  const base = `/api/projects/${project.id}`;
  const script = Object.values(project.nodes).find((n: any) => n.stage === 'script') as any;
  const createdScenes = await writeScriptScenes(request, base, script.id, [
    { id: 'sc_alley', name: 'A courier pauses beneath a flickering streetlamp.' },
    { id: 'sc_roof', name: 'She climbs onto the rain-slick rooftop.' },
  ]);
  const alleyScene = createdScenes.sc_alley;
  const roofScene = createdScenes.sc_roof;
  const alleyIdx = 4; // appended after the 4 sample scenes in project fixture

  const savedPlan1 = await request.patch(`${base}/nodes/${alleyScene.id}`, {
    data: {
      shotList: [
        {
          id: 'plan-alley-wide',
          label: 'Alley entrance',
          shotType: 'WS',
          action: 'Mara enters the wet cobblestone alley.',
          notes: '',
          duration: 4.5,
        },
        {
          id: 'plan-alley-cu',
          label: 'Lantern close-up',
          shotType: 'CU',
          action: 'The lantern flickers in her wet eyes.',
          notes: '',
          duration: 2.5,
        },
      ],
    },
  });
  expect(savedPlan1.ok(), await savedPlan1.text()).toBeTruthy();

  const savedPlan2 = await request.patch(`${base}/nodes/${roofScene.id}`, {
    data: {
      shotList: [
        {
          id: 'plan-roof-wide',
          label: 'Rooftop skyline',
          shotType: 'WS',
          action: 'City lights stretch across the horizon.',
          notes: '',
          duration: 5.0,
        },
      ],
    },
  });
  expect(savedPlan2.ok(), await savedPlan2.text()).toBeTruthy();

  await page.goto(`/?projectId=${project.id}&workspace=nodes`);
  await page.locator('header.studio-header').getByRole('button', { name: 'Linear', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Nodes', exact: true })).toBeVisible();
  // Retired Scroll tab is merged into Write.
  await expect(page.getByRole('button', { name: 'Scroll', exact: true })).toHaveCount(0);

  // 1. A scene's card scrolls up beside its script and stays in the list; its line stands on the board.
  const heading = page.locator(`[data-section="script"] [data-scene-index="${alleyIdx}"]`);
  const blocks = page.getByRole('navigation', { name: 'Scene blocks' });
  const gap = async () =>
    (await blocks.locator(`[data-scene-card="${alleyIdx}"]`).boundingBox())!.y - (await heading.boundingBox())!.y;
  await heading.evaluate((el) => el.scrollIntoView({ block: 'end' }));
  const main = page.getByRole('main', { name: 'Writing document' });
  await main.evaluate((el) => el.scrollBy(0, -el.clientHeight));
  // Its top edge runs on from the rule above the scene.
  await expect.poll(async () => Math.round(await gap())).toBe(-1);
  await heading.evaluate((el) => el.scrollIntoView({ block: 'end' }));
  await expect(blocks.locator('[data-scene-card="0"]')).toBeInViewport();
  await expect(blocks.locator(`[data-scene-card="${alleyIdx}"]`)).toBeInViewport();
  const lane = page.locator(`[data-lane-index="${alleyIdx}"]`);
  const stage = page.locator('[data-film-stage]');
  await page.getByRole('navigation', { name: 'Writing sections' }).getByRole('button', { name: 'Shots', exact: true }).click();
  await lane.getByRole('button', { name: /^Scene 5:/ }).scrollIntoViewIfNeeded();
  await expect(lane.getByRole('button', { name: /^Scene 5:/ })).toBeInViewport();
  // Reloading comes back to the same workspace.
  await page.reload();
  await expect(page.getByRole('button', { name: 'Nodes', exact: true })).toBeVisible();
  await page.getByRole('navigation', { name: 'Writing sections' }).getByRole('button', { name: 'Shots', exact: true }).click();
  await lane.getByRole('button', { name: /^Scene 5:/ }).scrollIntoViewIfNeeded();
  await expect(stage.getByRole('heading', { name: 'Shots', exact: true })).toBeInViewport({ ratio: 1 });
  await capture('01-shots');

  // 2. A frame opens into the shot room, on the step where its next work is.
  const card = lane.getByRole('button', { name: /Open shot 1, Alley entrance/ });
  await expect(card).toBeInViewport();
  await card.click();
  const room = page.getByRole('region', { name: 'Shot room' });
  const step = (name: string) => room.getByRole('tab', { name, exact: true });
  await expect(step('Plan')).toHaveAttribute('aria-selected', 'true');
  await expect(room.getByRole('button', { name: 'Alley entrance, shot menu' })).toBeVisible();
  await capture('02-room-plan');
  await room.getByRole('button', { name: /^Scene \d/ }).click();
  await expect(room.getByRole('textbox', { name: 'Weather' })).toBeVisible();
  await room.getByRole('button', { name: /^Scene \d/ }).click();

  // 3. Previs: approve the camera, then open the shot it creates, and go back again.
  await expect(step('Camera')).toHaveAttribute('aria-disabled', 'true');
  await room.getByRole('button', { name: 'Set up the camera' }).click();
  await expect(room.getByRole('button', { name: 'Approve camera' })).toBeVisible();
  await capture('03-room-previs');
  const approvalResponse = page.waitForResponse(
    (res) => /\/shots\/plan-alley-wide\/cameras\/[^/]+\/approve/.test(res.url()) && res.request().method() === 'POST',
  );
  await room.getByRole('button', { name: 'Approve camera' }).click();
  const approval = await approvalResponse;
  expect(approval.ok(), await approval.text()).toBeTruthy();
  await room.getByRole('button', { name: 'Go to the frame' }).click();
  await expect(step('Frame')).toHaveAttribute('aria-selected', 'true');
  await room.getByText('What the model receives').click();
  await expect(room.getByRole('region', { name: 'Guided by' })).toContainText('Approved camera');
  await capture('04-room-shoot');
  await step('Camera').click();
  await expect(step('Camera')).toHaveAttribute('aria-selected', 'true');
  await step('Camera').blur();

  // 4. The arrow keys run through the film, across the scene end.
  await page.keyboard.press('ArrowRight');
  await expect(room.getByText('Lantern close-up').first()).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(room.getByRole('button', { name: /^Scene 6/ })).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect(room.getByRole('button', { name: /^Scene 5/ })).toBeVisible();

  // 5. Escape folds the room back into the frame it came from.
  await page.keyboard.press('Escape');
  await expect(room).toHaveCount(0);
  await expect(card).toBeFocused();
  await expect(card).toHaveAccessibleName(/Make a frame/);

  // 6. The same frame now shows the saved camera and opens where the frame can be made.
  const sections = page.getByRole('navigation', { name: 'Writing sections' });
  await expect(stage).toHaveAttribute('data-film-stage', 'shots');
  await expect(stage.getByRole('heading', { name: 'Shots', exact: true })).toBeInViewport({ ratio: 1 });
  const saved: FilmProject = await (await request.get(base)).json();
  const start = cameraOf(activePrevis(saved, alleyScene.id)?.previsShots?.['plan-alley-wide'])?.approvedRehearsal?.frames?.startUrl;
  expect(start).toBeTruthy();
  await expect(card.locator('img')).toHaveAttribute('src', resolveMediaPreviewSrc(project.id, start)!);
  await expect(card).toHaveAccessibleName(/camera ready, take missing/);
  await capture('05-shots');
  await card.click();
  await expect(step('Frame')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Escape');
  await expect(room).toHaveCount(0);
  await expect(stage).toHaveAttribute('data-film-stage', 'shots');
  await expect(card).toHaveAccessibleName(/Make a frame/);

  // A card opens onto its scene's script, and leads back to it.
  await expect(lane.getByRole('region', { name: 'Script of scene 5' })).toHaveCount(0);
  await lane.getByRole('button', { name: /^Scene 5:/ }).click();
  await expect(lane.getByRole('region', { name: 'Script of scene 5' })).toContainText('A courier pauses');
  await sceneTool(page, 5, 'Edit in the script');
  await expect(heading).toBeInViewport();

  // 7. The cut: the frames close up into one strip, and the editor under it takes the page. A clip opens its shot.
  await sections.getByRole('button', { name: 'Edit', exact: true }).click();
  const cut = page.locator('[data-section="edit"]');
  await expect(stage).toHaveAttribute('data-film-stage', 'cut');
  await expect(cut.getByTestId('timeline-editor-workspace')).toBeInViewport({ ratio: 0.95 });
  await capture('06-cut');
  await cut.getByRole('button', { name: /^Shot \d+, Rooftop skyline/ }).click();
  await cut.getByRole('tab', { name: /^Frame/ }).click();
  await cut.getByRole('button', { name: /^(Open the frame|Make a frame)$/ }).click();
  await expect(step('Frame')).toHaveAttribute('aria-selected', 'true');
  await expect(room.getByText('Rooftop skyline').first()).toBeVisible();
});

test('a small desktop keeps every step in the outline and the scene cards beside the script', async ({ page, project }) => {
  await page.route('**/api/monitoring', (r) => r.fulfill({ json: { services: [] } }));
  await page.setViewportSize({ width: 1100, height: 800 });
  await page.goto(`/?projectId=${project.id}&workspace=linear`);
  const sections = page.getByRole('navigation', { name: 'Writing sections' });
  const card = page.getByRole('navigation', { name: 'Scene blocks' }).locator('[data-scene-card="0"]');
  for (const button of await sections.getByRole('button').all()) await expect(button).toBeInViewport({ ratio: 1 });
  await sections.getByRole('button', { name: 'Script', exact: true }).click();
  await expect(card.getByLabel('Scene heading')).toBeInViewport();
});
