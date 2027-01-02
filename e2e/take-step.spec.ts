import { type Locator, type Page } from '@playwright/test';
import { caller, clip, fakeVideoProvider, seedEditFilm, useFakeProvider } from './editFilm';
import { expect, test } from './fixtures';
import { openShot } from './steps';

async function open(page: Page, projectId: string) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/monitoring', (route) => route.fulfill({ json: { services: [] } }));
  await page.goto(`/?projectId=${projectId}&workspace=linear`);
}

const roomOf = (page: Page) => page.getByRole('region', { name: 'Shot room' });
const button = (room: Locator, name: string | RegExp) => room.getByRole('button', { name, exact: true });

test('Take: words, lines and Leave out reach the provider, keeping words works, two at once with one refused retries only the missing one, and using a take puts it in the cut', async ({ page, request, project, ports }) => {
  test.setTimeout(120_000);
  const provider = await fakeVideoProvider(ports.comfy, clip(120, 3));
  try {
    const call = caller(request);
    const film = await seedEditFilm(call, project);
    await useFakeProvider(call, film.base);
    await open(page, project.id);
    await openShot(page, 1, 2);
    const room = roomOf(page);
    const takes = room.getByRole('region', { name: 'Takes' });

    // Switch to New take
    await takes.getByRole('button', { name: 'New take' }).click();
    await expect(room.getByRole('heading', { name: 'New take' })).toBeVisible();

    await room.getByLabel('What should be different?').fill('She moves more slowly.');
    await room.getByRole('checkbox', { name: 'Keep these words for later takes' }).check();
    await room.getByLabel('Leave out').fill('camera shake');
    await room.getByRole('checkbox', { name: /You came back/ }).check();

    // Words sent along shows the prompt parts before paying
    await room.getByText('Words sent along').click();
    await expect(room.getByRole('definition').filter({ hasText: 'She moves more slowly.' })).toBeVisible();
    await expect(room.getByRole('definition').filter({ hasText: 'camera shake' })).toBeVisible();
    await expect(room.getByRole('definition').filter({ hasText: /You came back/ })).toBeVisible();

    // Two at once with the first refused: Try again makes only the missing one
    await room.getByRole('radiogroup', { name: 'How many' }).getByRole('radio', { name: '2' }).click({ force: true });
    provider.refuseNext();
    await button(room, /^Make 2 takes/).click();

    await expect(room.getByRole('alert').filter({ hasText: '1 of 2 takes was not made' })).toBeVisible({ timeout: 20_000 });
    expect(provider.prompts).toHaveLength(1);
    expect(provider.prompts[0]).toContain('She moves more slowly.');
    expect(provider.prompts[0]).toContain('You came back');
    expect(provider.negativePrompts[0]).toContain('camera shake');

    provider.release();
    await expect(takes.getByRole('button', { name: 'Take 2' })).toBeVisible({ timeout: 30_000 });

    await button(room, 'Try again').click();
    await expect(takes.getByRole('button', { name: 'Take 3' })).toBeVisible({ timeout: 30_000 });
    expect(provider.prompts).toHaveLength(2);

    // Kept words remain in the New take field
    await takes.getByRole('button', { name: 'New take' }).click();
    await expect(room.getByLabel('What should be different?')).toHaveValue('She moves more slowly.');
    await expect(room.getByRole('checkbox', { name: 'Keep these words for later takes' })).toBeChecked();

    // Using Take 3 puts it in the cut and moves to shot 3
    await takes.getByRole('button', { name: 'Take 3' }).click();
    await button(room, 'Use take 3, go to shot 3').click();
    await expect(room.getByRole('button', { name: 'The lantern goes out, shot menu' })).toBeVisible();
    const saved = (await film.read()).nodes;
    expect(saved[film.shots['p-face']].extraDirection).toBe('She moves more slowly.');
    expect((await film.read()).timelines[film.timelineId].takes[film.shots['p-face']]).toBe(Object.keys(saved).find((id) => saved[id].title === 'Take 3'));
  } finally {
    await provider.close();
  }
});

test('Take: a lost take is not paid for again, and a note at a moment persists across reload and reaches the provider', async ({ page, request, project, ports }) => {
  test.setTimeout(120_000);
  const provider = await fakeVideoProvider(ports.comfy, clip(120, 3));
  try {
    const call = caller(request);
    const film = await seedEditFilm(call, project);
    await useFakeProvider(call, film.base);
    await open(page, project.id);
    await openShot(page, 1, 2);
    const room = roomOf(page);
    const takes = room.getByRole('region', { name: 'Takes' });

    // Add a note at a moment using N shortcut, verify it persists across reload, and send it
    await takes.getByRole('button', { name: 'Take 1' }).click();
    await room.getByRole('slider', { name: 'Time' }).focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('n');
    const noteBox = room.getByRole('textbox', { name: /^Note at / });
    await expect(noteBox).toBeFocused();
    await noteBox.fill('She blinks slower');
    await noteBox.blur();
    await expect.poll(async () => (await film.read()).nodes[film.takes['p-face'][0]].takeNotes?.length).toBe(1);

    await page.reload();
    await openShot(page, 1, 2);
    await expect(room.getByRole('textbox', { name: /^Note at / })).toHaveValue('She blinks slower');

    // A lost take shows the warning and never offers Try again
    provider.loseNext();
    await button(room, /^Make another take/).click();
    await expect(room.getByRole('alert').filter({ hasText: 'It is not clear whether the take was started' })).toBeVisible({ timeout: 20_000 });
    await expect(button(room, 'Try again')).toHaveCount(0);
    expect(provider.prompts).toHaveLength(0);

    await button(room, 'It is not there, make it').click();
    await expect.poll(() => provider.prompts.length).toBe(1);
    expect(provider.prompts[0]).toContain('She blinks slower');
    provider.release();
    await expect(takes.getByRole('button', { name: 'Take 2' })).toBeVisible({ timeout: 30_000 });
  } finally {
    await provider.close();
  }
});

test('Take: a second take arriving while the first is looked at, Compare by keyboard and sound, playing with shots around it, and moving a moment', async ({ page, request, project, ports }) => {
  test.setTimeout(120_000);
  const provider = await fakeVideoProvider(ports.comfy, clip(120, 3));
  try {
    const call = caller(request);
    const film = await seedEditFilm(call, project);
    await useFakeProvider(call, film.base);
    // Moments come from the camera a take was made with; the seeded takes have none.
    await page.route(`**/api/projects/${project.id}`, async (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      const response = await route.fetch(), body = await response.json();
      const take = (body.project ?? body).nodes?.[film.takes['p-wait'][0]];
      if (take) take.actionMarks = [{ id: 'm1', label: 'Turns', atSec: 1.5, atGeneratedSec: 1.5 }];
      await route.fulfill({ response, json: body });
    });

    await open(page, project.id);
    await openShot(page, 1, 1);
    const room = roomOf(page);
    const takes = room.getByRole('region', { name: 'Takes' });

    // Compare by keyboard and sound
    await button(room, 'Compare').click();
    const wipe = room.getByRole('slider', { name: 'Move the line' });
    await expect(wipe).toBeVisible();
    await wipe.focus();
    await page.keyboard.press('ArrowRight');
    await expect(wipe).toHaveAttribute('aria-valuenow', '52');
    // Arrow keys on CompareLine must not change the shot
    await expect(room.getByRole('button', { name: 'Mara waits, shot menu' })).toBeVisible();

    const left = room.locator('video[aria-label^="Take 2"]');
    const right = room.locator('video[aria-label="Take 1"]');
    expect(await right.evaluate((v: HTMLVideoElement) => v.muted)).toBe(false);
    expect(await left.evaluate((v: HTMLVideoElement) => v.muted)).toBe(true);
    await button(room, 'Hear take 2').click();
    expect(await left.evaluate((v: HTMLVideoElement) => v.muted)).toBe(false);
    expect(await right.evaluate((v: HTMLVideoElement) => v.muted)).toBe(true);
    // Space plays both, in step.
    await page.keyboard.press('Escape');
    await expect(wipe).toHaveCount(0);
    await button(room, 'Compare').click();
    await button(room, 'Play').click();
    await expect.poll(() => left.evaluate((v: HTMLVideoElement) => !v.paused && v.currentTime > 0.4)).toBe(true);
    const apart = await page.evaluate(() => { const [a, b] = [...document.querySelectorAll<HTMLVideoElement>('[data-wipe] video')]; return Math.abs(a.currentTime - b.currentTime); });
    expect(apart).toBeLessThan(0.25);
    await page.locator('body').press(' ');
    await button(room, 'Done').click();

    // Move a moment flag by keyboard
    const flag = room.getByRole('slider', { name: 'Turns' });
    await flag.focus();
    await page.keyboard.press('Shift+ArrowRight');
    await expect.poll(async () => (await film.read()).nodes[film.takes['p-wait'][0]].actionAlignment?.takeSec).toBeGreaterThan(1.5);

    // Play with the shots around it (shot 1.1 only has 1.2 after it)
    const aroundBtn = button(room, 'Play with 1.2');
    await expect(aroundBtn).toBeVisible();
    await aroundBtn.click();
    await expect(aroundBtn).toHaveAttribute('aria-pressed', 'true');
    // After this take comes the start of the next shot, and then it begins again.
    await expect(room.getByText('Shot 1.2', { exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(room.getByText('Shot 1.2', { exact: true })).toHaveCount(0, { timeout: 10_000 });
    await aroundBtn.click();
    await expect(aroundBtn).toHaveAttribute('aria-pressed', 'false');

    // A second take arriving while looking at Take 1 stays on Take 1
    await takes.getByRole('button', { name: 'New take' }).click();
    await button(room, /^Make the take/).click();
    await expect.poll(() => provider.prompts.length).toBe(1);
    await takes.getByRole('button', { name: 'Take 1' }).click();
    provider.release();
    await expect(takes.getByRole('button', { name: 'Take 3' })).toBeVisible({ timeout: 30_000 });
    await expect(takes.getByRole('button', { name: 'Take 1' })).toHaveAttribute('aria-pressed', 'true');
  } finally {
    await provider.close();
  }
});

test('Take: no video model connected shows settings button', async ({ page, request, project }) => {
  test.setTimeout(90_000);
  const call = caller(request);
  const film = await seedEditFilm(call, project);
  await open(page, project.id);
  await openShot(page, 1, 2);
  const room = roomOf(page);
  await room.getByRole('region', { name: 'Takes' }).getByRole('button', { name: 'New take' }).click();
  await expect(room.getByText('No video model is connected, so no take can be made.')).toBeVisible();
  await expect(button(room, 'Open settings')).toBeVisible();
});
