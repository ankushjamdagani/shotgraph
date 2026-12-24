import fs from 'node:fs';
import path from 'node:path';
import { test, expect, writeScriptScenes } from './fixtures';

test.use({ actionTimeout: 15_000 });

test('Write navigates the whole film: script, film stage, shot room, film strip and cut', async ({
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
  await expect(page.getByRole('button', { name: 'Linear', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  // Retired Scroll tab is merged into Write.
  await expect(page.getByRole('button', { name: 'Scroll', exact: true })).toHaveCount(0);

  // 1. A scene's card scrolls up beside its script and stays in the list; the film strip leads to its row on the stage.
  const heading = page.locator(`[data-section="script"] [data-scene-index="${alleyIdx}"]`);
  const blocks = page.getByRole('navigation', { name: 'Scene blocks' });
  const gap = async () =>
    (await blocks.locator(`[data-scene-card="${alleyIdx}"]`).boundingBox())!.y - (await heading.boundingBox())!.y;
  await heading.evaluate((el) => el.scrollIntoView({ block: 'end' }));
  const main = page.getByRole('main', { name: 'Writing document' });
  await main.evaluate((el) => el.scrollBy(0, -el.clientHeight));
  // Its top edge runs on from the rule above the scene.
  await expect.poll(async () => Math.round(await gap())).toBe(-1);
  await heading.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await expect(blocks.locator('[data-scene-card="0"]')).toBeInViewport();
  await expect(blocks.locator(`[data-scene-card="${alleyIdx}"]`)).toBeInViewport();
  const lane = page.locator(`[data-lane-index="${alleyIdx}"]`);
  const stage = page.locator('[data-film-stage]');
  const strip = page.getByRole('navigation', { name: 'Film strip' });
  await strip.getByRole('button', { name: /Go to scene 5/ }).click();
  await expect(lane.getByRole('button', { name: /^Scene 5:/ })).toBeInViewport();
  // Reloading comes back to the same workspace.
  await page.reload();
  await expect(page.getByRole('button', { name: 'Linear', exact: true })).toHaveAttribute('aria-current', 'page');
  await strip.getByRole('button', { name: /Go to scene 5/ }).click();
  await capture('01-shots');

  // 2. A frame opens into the shot room, on the step where its next work is.
  const card = lane.getByRole('button', { name: /Open shot 1, Alley entrance/ });
  await expect(card).toBeInViewport();
  await card.click();
  const room = page.getByRole('region', { name: 'Shot room' });
  const step = (name: string) => room.getByRole('tab', { name, exact: true });
  await expect(step('Plan')).toHaveAttribute('aria-selected', 'true');
  await expect(room.getByRole('button', { name: /Alley entrance/ })).toBeVisible();
  await capture('02-room-plan');
  await room.getByRole('button', { name: /^Scene \d/ }).click();
  await expect(room.getByRole('textbox', { name: 'Weather' })).toBeVisible();
  await room.getByRole('button', { name: /^Scene \d/ }).click();

  // 3. Previs: approve the camera, then open the shot it creates, and go back again.
  await expect(step('Previs')).toHaveCount(0);
  await room.getByRole('button', { name: 'Set up the camera' }).click();
  await expect(room.getByRole('button', { name: 'Approve camera' })).toBeVisible();
  await capture('03-room-previs');
  const approvalResponse = page.waitForResponse(
    (res) => res.url().includes('/shots/plan-alley-wide/approve') && res.request().method() === 'POST',
  );
  await room.getByRole('button', { name: 'Approve camera' }).click();
  const approval = await approvalResponse;
  expect(approval.ok(), await approval.text()).toBeTruthy();
  await room.getByRole('button', { name: 'Go to shoot' }).click();
  await expect(step('Shoot')).toHaveAttribute('aria-selected', 'true');
  await expect(room.getByRole('region', { name: 'Guided by' })).toContainText('Approved camera');
  await capture('04-room-shoot');
  await step('Previs').click();
  await expect(step('Previs')).toHaveAttribute('aria-selected', 'true');
  await step('Previs').blur();

  // 4. The arrow keys run through the film, across the scene end; the strip follows and also switches shots.
  await page.keyboard.press('ArrowRight');
  await expect(room.getByText('Lantern close-up').first()).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(strip.getByRole('button', { name: /Scene 6, shot 1/ })).toHaveAttribute('aria-current', 'true');
  await strip.getByRole('button', { name: /Scene 5, shot 1/ }).click();
  await expect(strip.getByRole('button', { name: /Scene 5, shot 1/ })).toHaveAttribute('aria-current', 'true');

  // 5. Escape folds the room back into the frame it came from.
  await page.keyboard.press('Escape');
  await expect(room).toHaveCount(0);
  await expect(card).toBeFocused();
  await expect(card).toHaveAccessibleName(/Make a frame/);

  // 6. The same frame walks through the steps, and opens on the step it is showing.
  const sections = page.getByRole('complementary', { name: 'Writing sections' });
  await sections.getByRole('button', { name: 'Previs', exact: true }).click();
  await expect(stage).toHaveAttribute('data-film-stage', 'previs');
  await capture('05-previs');
  await card.click();
  await expect(step('Previs')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Escape');
  await expect(room).toHaveCount(0);
  await expect(stage).toHaveAttribute('data-film-stage', 'previs');
  // Its scene is planned, so Takes is open before any frame has been made.
  await sections.getByRole('button', { name: 'Takes', exact: true }).click();
  await expect(stage).toHaveAttribute('data-film-stage', 'takes');
  await expect(card).toHaveAccessibleName(/Make a frame/);

  // A card opens onto its scene's script, and leads back to it.
  await expect(lane.getByRole('region', { name: 'Script of scene 5' })).toHaveCount(0);
  await lane.getByRole('button', { name: /^Scene 5:/ }).click();
  await expect(lane.getByRole('region', { name: 'Script of scene 5' })).toContainText('A courier pauses');
  await lane.getByRole('button', { name: 'Edit scene 5 in the script' }).click();
  await expect(heading).toBeInViewport();

  // 7. The cut: the frames close up into one strip, and the editor under it takes the page. A clip opens its shot.
  await sections.getByRole('button', { name: 'Edit', exact: true }).click();
  const cut = page.locator('[data-section="edit"]');
  await expect(stage).toHaveAttribute('data-film-stage', 'cut');
  await expect(cut.getByTestId('timeline-editor-workspace')).toBeInViewport({ ratio: 0.95 });
  await capture('06-cut');
  await cut.getByRole('button', { name: /^Shot \d+, Rooftop skyline/ }).click();
  await cut.getByRole('tab', { name: /^Frame/ }).click();
  await cut.getByRole('button', { name: /in Shoot$/ }).click();
  await expect(step('Shoot')).toHaveAttribute('aria-selected', 'true');
  await expect(room.getByText('Rooftop skyline').first()).toBeVisible();
});

test('a small desktop starts with the sidebar collapsed and keeps the scene cards beside the script', async ({
  page,
  project,
}) => {
  await page.route('**/api/monitoring', (r) => r.fulfill({ json: { services: [] } }));
  await page.setViewportSize({ width: 1100, height: 800 });
  await page.goto(`/?projectId=${project.id}&workspace=linear`);
  const sections = page.getByRole('complementary', { name: 'Writing sections' });
  const card = page.getByRole('navigation', { name: 'Scene blocks' }).locator('[data-scene-card="0"]');
  await sections.getByRole('button', { name: 'Script', exact: true }).click();
  await expect(card.getByLabel('Scene heading')).toBeInViewport();

  // Open or collapsed, the page has one layout, and the choice outlives a reload.
  await sections.getByRole('button', { name: 'Expand sidebar' }).click();
  await expect(card.getByLabel('Scene heading')).toBeInViewport();
  await page.reload();
  await expect(sections.getByRole('button', { name: 'Collapse sidebar' })).toBeVisible();
  // It was never chosen for a wide window, but a choice counts everywhere.
  await sections.getByRole('button', { name: 'Collapse sidebar' }).click();
  await page.setViewportSize({ width: 1720, height: 900 });
  await expect(sections.getByRole('button', { name: 'Expand sidebar' })).toBeVisible();
});
