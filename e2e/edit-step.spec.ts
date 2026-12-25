import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { clip, fakeVideoProvider, seedEditFilm, useFakeProvider, type Call } from './editFilm';

test.use({ actionTimeout: 15_000, viewport: { width: 1440, height: 870 } });

const caller = (request: APIRequestContext): Call => async (method, path, body) => {
  const response = await request.fetch(path, { method, ...(Buffer.isBuffer(body) ? { data: body, headers: { 'Content-Type': 'application/octet-stream' } } : { data: body }) });
  expect(response.ok(), `${method} ${path}: ${await response.text()}`).toBeTruthy();
  return response.json();
};

async function openEdit(page: Page, projectId: string, reducedMotion: 'reduce' | 'no-preference' = 'reduce') {
  await page.emulateMedia({ reducedMotion });
  await page.route('**/api/monitoring', (route) => route.fulfill({ json: { services: [] } }));
  await page.goto(`/?projectId=${projectId}&workspace=linear`);
  await page.getByRole('navigation', { name: 'Writing sections' }).getByRole('button', { name: 'Edit', exact: true }).click();
  const edit = page.locator('[data-section="edit"]');
  await expect(edit.getByRole('button', { name: 'Play', exact: true })).toBeEnabled({ timeout: 40_000 });
  return edit;
}

test('the cut is trimmed, joined, reordered and split in its timeline', async ({ page, request, project }) => {
  test.setTimeout(150_000);
  const film = await seedEditFilm(caller(request), project);
  const edit = await openEdit(page, project.id);
  const cut = async () => (await film.read()).timelines[film.timelineId];
  const names = async () => (await cut()).sequence.map((entry: any) => entry.panelOrigin?.itemId).join(' ');
  const shot = (name: RegExp) => edit.getByRole('button', { name });
  const time = edit.getByLabel('Time', { exact: true });

  // It has the page to itself: the preview and the last track are in view together.
  await expect(edit.getByRole('group', { name: 'Dialogue track' })).toBeInViewport({ ratio: 1 });
  await expect(edit.getByRole('button', { name: 'More for the cut' })).toBeInViewport({ ratio: 1 });
  await expect(edit.getByRole('button', { name: 'Takes', exact: true })).toHaveCount(0);
  await expect(edit.getByText(/15\.0 s of \d+ s/)).toBeVisible();
  await expect(edit.getByRole('button', { name: '3 shots need a take' })).toBeVisible();

  // Dragging an end shows both sides of the cut, and is one step to undo.
  await shot(/^Shot 1, Mara waits, 3\.0 seconds$/).click();
  const grip = (await edit.getByRole('slider', { name: 'Trim end of shot 1' }).boundingBox())!;
  const at = { x: grip.x + grip.width / 2, y: grip.y + 20 };
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x - 40, at.y, { steps: 4 });
  await expect(edit.getByText('1 ends here')).toBeVisible();
  await expect(edit.getByText('2 starts here')).toBeVisible();
  await page.waitForTimeout(300);
  await page.screenshot({ path: test.info().outputPath('trim.png') });
  await page.mouse.move(at.x - 80, at.y, { steps: 4 });
  await page.mouse.up();
  await expect(edit.getByText('1 ends here')).toHaveCount(0);
  await expect(shot(/^Shot 1, Mara waits, [12]\.\d seconds$/)).toBeVisible();
  await expect.poll(async () => (await cut()).sequence[0].frames).toBeLessThan(75);
  const undo = page.getByRole('toolbar', { name: 'Tools', exact: true }).getByRole('button', { name: /^(Undo: |Nothing to undo)/ });
  await expect(undo).toHaveAccessibleName('Undo: edited a shot in the cut');
  await undo.click();
  await expect(shot(/^Shot 1, Mara waits, 3\.0 seconds$/)).toBeVisible();
  await expect(undo).toHaveAttribute('aria-disabled', 'true');
  await expect.poll(async () => (await cut()).sequence[0].frames).toBe(90);

  // Between two shots.
  await edit.getByRole('button', { name: 'From shot 1 to 2: Cut' }).click();
  await page.getByRole('menuitemradio', { name: 'Dissolve' }).click();
  await expect(edit.getByRole('button', { name: 'From shot 1 to 2: Dissolve' })).toBeVisible();
  await expect.poll(async () => (await cut()).sequence[0].transition).toEqual({ kind: 'dissolve', frames: 15 });
  await page.keyboard.press('Escape');

  // The playhead goes with the shot it is on.
  await shot(/^Shot 3, /).click();
  await expect(edit.getByRole('heading', { name: '3 The lantern goes out' })).toBeVisible();
  await shot(/^Shot 3, /).press('Alt+ArrowLeft');
  await expect(edit.getByRole('heading', { name: '2 The lantern goes out' })).toBeVisible();
  await expect.poll(names).toBe('p-wait p-lantern p-face p-rope p-away');
  const from = (await shot(/^Shot 2, /).boundingBox())!, to = (await shot(/^Shot 3, /).boundingBox())!;
  // Clear of the button of the dissolve, which lies over the start of the shot.
  await page.mouse.move(from.x + from.width / 2, from.y + 50);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width - 20, to.y + 50, { steps: 6 });
  await page.mouse.up();
  await expect.poll(names).toBe('p-wait p-face p-lantern p-rope p-away');

  // Splitting needs a place inside the shot.
  await shot(/^Shot 2, /).click();
  await expect(edit.getByRole('button', { name: 'Split' })).toBeDisabled();
  const before = await time.textContent();
  await edit.getByLabel('Place in the film').fill('4');
  await expect(time).not.toHaveText(before!);
  await edit.getByRole('button', { name: 'Split' }).click();
  await expect(shot(/^Shot \d, Her face/)).toHaveCount(2);
  await expect.poll(async () => (await cut()).sequence.length).toBe(6);
  await expect(edit.getByRole('heading', { name: '3 Her face' })).toBeVisible();

  // Space plays from the timeline.
  await shot(/^Shot 1, /).click();
  await page.keyboard.press('Space');
  await expect(edit.getByRole('button', { name: 'Pause' })).toBeVisible();
  await expect(time).not.toContainText('0:00:00 /');
  await page.keyboard.press('Space');
  await expect(edit.getByRole('button', { name: 'Play', exact: true })).toBeVisible();

  // A sound takes the panel until it is closed.
  await edit.getByRole('button', { name: 'waves.wav', exact: true }).click();
  await expect(edit.getByRole('tablist')).toHaveCount(0);
  await expect(edit.getByRole('heading', { name: 'waves.wav' })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('sound.png') });
  await edit.getByRole('button', { name: 'Back to the shot' }).click();
  await expect(edit.getByRole('tablist')).toBeVisible();
});

test('the frames of Takes land in the one timeline, which opens around them', async ({ page, request, project }) => {
  test.setTimeout(120_000);
  await seedEditFilm(caller(request), project);
  // With reduced motion the frames would go straight to their clips.
  const edit = await openEdit(page, project.id, 'no-preference');
  // The cut has its own order, so the frames cannot go by the order of the scenes.
  await edit.getByRole('button', { name: /^Shot 1, Mara waits/ }).press('Alt+ArrowRight');
  await expect(edit.getByRole('button', { name: /^Shot 2, Mara waits/ })).toBeVisible();

  const main = page.getByRole('main', { name: 'Writing document' });
  const stage = page.locator('[data-film-stage]');
  const end = await main.evaluate((el) => el.scrollHeight - el.clientHeight);
  const anchor = await page.locator('[data-step-anchor="edit"]').evaluate((el) => ({
    top: el.getBoundingClientRect().top - el.closest('main')!.getBoundingClientRect().top + el.closest('main')!.scrollTop,
    turn: Number((el as HTMLElement).dataset.turn),
  }));
  expect(end).toBeGreaterThanOrEqual(anchor.top);
  const scrollTo = (progress: number) => main.evaluate((el, top) => el.scrollTo({ top, behavior: 'instant' }), anchor.top - anchor.turn * (1 - progress));

  // Before they leave, the stage has the page to itself and can be worked on.
  await scrollTo(-0.1);
  await expect(edit).toBeHidden();
  await expect(stage).toHaveAttribute('data-film-stage', 'takes');
  await page.getByRole('button', { name: /^Open shot 1, Mara waits/ }).click({ trial: true });

  // Landed, every frame covers its own clip.
  await scrollTo(0.74);
  await expect.poll(() => page.evaluate(() => {
    const clips = [...document.querySelectorAll<HTMLElement>('[data-clip-plan]')];
    const far = clips.map((clip) => {
      const frame = document.querySelector(`[data-shot-frame="${clip.dataset.clipPlan}"]`)!.closest('button')!.getBoundingClientRect();
      const to = clip.getBoundingClientRect();
      return Math.max(Math.abs(frame.x - to.x), Math.abs(frame.y - to.y), Math.abs(frame.width - to.width), Math.abs(frame.height - to.height));
    });
    return clips.length === 5 ? Math.max(...far) : Infinity;
  })).toBeLessThan(1.5);

  // At the end only the editor is left, and it is where it was all along.
  await scrollTo(1);
  await expect(edit.getByRole('button', { name: 'Play', exact: true })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('button', { name: /^Open shot 1, Mara waits/ })).toBeHidden();
  const top = () => edit.evaluate((el) => Math.round(el.getBoundingClientRect().top - el.closest('main')!.getBoundingClientRect().top));
  expect(await top()).toBe(0);

  await page.getByRole('navigation', { name: 'Writing sections' }).getByRole('button', { name: 'Takes', exact: true }).click();
  await expect(edit).toBeHidden();
  await expect(stage).toHaveAttribute('data-film-stage', 'takes');
});

test('a shot is looked at level by level, and gets another take without leaving the cut', async ({ page, request, project, ports }) => {
  test.setTimeout(150_000);
  const provider = await fakeVideoProvider(ports.comfy, clip(120, 4));
  try {
    const call = caller(request);
    const film = await seedEditFilm(call, project);
    await useFakeProvider(call, film.base);
    const edit = await openEdit(page, project.id);
    const shotNode = async (id: string) => (await film.read()).nodes[film.shots[id]];
    const placed = async (index: number) => (await film.read()).timelines[film.timelineId].sequence[index].sourceId;
    const level = (name: string) => edit.getByRole('tab', { name: new RegExp(`^${name}`) });

    // Trimming a clip makes it the editor's own, so only choosing here changes its take.
    await edit.getByRole('button', { name: 'Shorter' }).click();
    await expect(edit.getByText('Take is 6.0 s long, 3.1 s left after the cut')).toBeVisible();
    await expect.poll(async () => (await film.read()).timelines[film.timelineId].sequence[0].frames).toBe(87);

    await edit.getByRole('button', { name: 'Take 2', exact: true }).click();
    await expect(edit.getByText('Trying take 2')).toBeVisible();
    expect(await placed(0)).toBe(film.takes['p-wait'][0]);
    await page.screenshot({ path: test.info().outputPath('try.png') });
    await edit.getByRole('button', { name: 'Back to the one in the cut' }).click();
    await expect(edit.getByText('Trying take 2')).toHaveCount(0);
    await edit.getByRole('button', { name: 'Take 2', exact: true }).click();
    await edit.getByRole('button', { name: 'Use take 2' }).click();
    await expect(edit.getByRole('button', { name: 'Take 2, in the cut' })).toBeVisible();
    await expect.poll(() => placed(0)).toBe(film.takes['p-wait'][1]);
    expect((await film.read()).timelines[film.timelineId].takes[(await shotNode('p-wait')).id]).toBe(film.takes['p-wait'][1]);
    expect((await film.read()).timelines[film.timelineId].sequence[0].frames).toBe(87);

    // Script and Camera explain the shot; changing them happens in their own places.
    await level('Script').click();
    await expect(edit.getByRole('tabpanel')).toContainText('Mara waits at the end of the pier.');
    await level('Frame').click();
    await expect(edit.getByText('Take 2, in the cut')).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('frame.png') });
    await level('Camera').click();
    await expect(edit.getByRole('tabpanel')).toContainText('35 mm');

    // The room opens on this shot, and closing it comes back to the same place.
    await edit.getByLabel('Place in the film').fill('4');
    await level('Camera').click();
    await edit.getByRole('button', { name: 'Open Previs' }).click();
    const room = page.getByRole('region', { name: 'Shot room' });
    await expect(room.getByRole('tab', { name: 'Previs', exact: true })).toHaveAttribute('aria-selected', 'true');
    await expect(room.getByText('Her face').first()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(room).toHaveCount(0);
    await expect(edit.getByRole('heading', { name: '2 Her face' })).toBeInViewport();
    await expect(edit.getByRole('group', { name: 'Dialogue track' })).toBeInViewport({ ratio: 1 });

    // Another take: said, priced, then made. The cut keeps its take until the new one is chosen.
    await level('Take').click();
    await edit.getByLabel('What should be different?').fill('She turns away more slowly.');
    await edit.getByRole('button', { name: 'Make another take' }).click();
    const confirm = edit.getByRole('group', { name: 'Make another take' });
    await expect(confirm).toContainText('it runs on your own server');
    expect(provider.prompts).toHaveLength(0);
    await page.screenshot({ path: test.info().outputPath('confirm.png') });
    await confirm.getByRole('button', { name: 'Make it' }).click();
    await expect(edit.getByText('Making it')).toBeVisible();
    await expect.poll(() => provider.prompts.length).toBe(1);
    expect(provider.prompts[0]).toContain('She turns away more slowly.');
    provider.release();
    await expect(edit.getByRole('button', { name: 'Take 2', exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(edit.getByText('Making it')).toHaveCount(0);
    expect(await placed(1)).toBe(film.takes['p-face'][0]);
    expect(JSON.stringify(await shotNode('p-face'))).not.toContain('She turns away more slowly.');

    // The summary leads to the next shot that has no take.
    await edit.getByRole('button', { name: '3 shots need a take' }).click();
    await expect(edit.getByRole('heading', { name: '3 The lantern goes out' })).toBeVisible();
    await expect(level('Frame')).toHaveAttribute('aria-selected', 'true');
    await expect(edit.getByRole('button', { name: 'Make a frame in Shoot' })).toBeVisible();
  } finally {
    await provider.close();
  }
});

test('Edit plays the cut, moves tools to its header without Cast, and lets another step pause it', async ({ page, request, project }) => {
  test.setTimeout(90_000);
  await seedEditFilm(caller(request), project);
  const edit = await openEdit(page, project.id);
  const tools = page.getByRole('toolbar', { name: 'Tools', exact: true });
  await expect(tools).toHaveCount(1);
  await expect(tools.getByRole('button', { name: 'Ask AI', exact: true })).toBeVisible();
  await expect(tools.getByRole('button', { name: /Play|Pause/ })).toHaveCount(0);
  await expect(page.getByRole('toolbar', { name: 'Cast and places' })).toHaveCount(0);

  await edit.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(edit.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();

  await page.getByRole('navigation', { name: 'Writing sections' }).getByRole('button', { name: 'Takes', exact: true }).click();
  await expect(page.getByRole('toolbar', { name: 'Cast and places' })).toBeVisible();
  await expect(tools).toHaveCount(1);
  await tools.getByRole('button', { name: 'Pause the cut' }).click();
  await expect(tools.getByRole('button', { name: /Play the cut|Pause the cut/ })).toHaveCount(0);
});
