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
const button = (room: Locator, name: string) => room.getByRole('button', { name, exact: true });

test('Take: what is asked for is what is sent, a failed try loses no words, and the take that is used leads on', async ({ page, request, project, ports }) => {
  test.setTimeout(90_000);
  const provider = await fakeVideoProvider(ports.comfy, clip(120, 3));
  try {
    const call = caller(request);
    const film = await seedEditFilm(call, project);
    await useFakeProvider(call, film.base);
    await open(page, project.id);
    await openShot(page, 1, 2);
    const room = roomOf(page);

    // The words for every take stand under those for the next one.
    await button(room, 'Add words for every take').click();
    await room.getByRole('textbox', { name: 'For every take' }).fill('She is tired, not sad.');
    await button(room, 'Done').click();
    await expect(room.getByText('For every take: “She is tired, not sad.”')).toBeVisible();
    await room.getByLabel('What should be different?').fill('She moves more slowly.');
    await room.getByRole('checkbox', { name: /You came back/ }).check();
    await room.getByRole('spinbutton', { name: 'Seed' }).fill('7');

    // This workflow takes words only, and the step says so before anything is paid.
    const from = room.getByRole('region', { name: 'Made from' });
    await expect(from.getByRole('listitem').filter({ hasText: 'Frame' })).toContainText('not sent');
    await expect(from.getByRole('listitem').filter({ hasText: 'Camera' })).toContainText('in words');
    await expect(room.getByText(/runs on your own server/)).toBeVisible();
    await expect.poll(async () => (await film.read()).nodes[film.shots['p-face']].shotPerformanceBeatIds).toEqual(['pier_2']);
    await from.getByRole('button', { name: 'See all' }).click();
    const sent = room.getByRole('region', { name: 'What the model gets' });
    for (const words of ['Her face.', 'She is tired, not sad.', 'She moves more slowly.']) await expect(sent.getByRole('definition').filter({ hasText: words })).toBeVisible();
    await expect(sent.getByRole('definition').filter({ hasText: /You came back/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sent).toHaveCount(0);

    provider.refuseNext();
    await button(room, 'Make another take').click();
    await expect(room.getByRole('alert').filter({ hasText: 'The take was not made' })).toBeVisible();
    await expect(room.getByLabel('What should be different?')).toHaveValue('She moves more slowly.');
    expect(provider.prompts).toHaveLength(0);
    await button(room, 'Try again').click();
    await expect(room.getByRole('status').filter({ hasText: 'Making take 2' })).toBeVisible();
    await expect(button(room, 'Make another take')).toHaveCount(0);
    // What is typed meanwhile is for the take after it.
    await room.getByLabel('What should be different?').fill('Now faster.');
    await expect.poll(() => provider.prompts.length).toBe(1);
    for (const words of ['She is tired, not sad.', 'She moves more slowly.', 'You came back']) expect(provider.prompts[0]).toContain(words);
    expect(provider.seeds).toEqual([7]);
    provider.release();

    const takes = room.getByRole('group', { name: 'Takes of this shot' });
    await expect(takes.getByRole('button', { name: 'Take 2 of 2' })).toBeVisible({ timeout: 30_000 });
    await expect(room.getByLabel('What should be different?')).toHaveValue('Now faster.');
    await from.getByRole('button', { name: 'See all' }).click();
    await expect(sent.getByRole('term').filter({ hasText: 'New since take 2' }).locator('xpath=following-sibling::dd')).toHaveText('Now faster.');
    await button(room, 'Close').click();
    await button(room, 'More for this take').click();
    await page.getByRole('menuitem', { name: 'What this take was sent' }).click();
    await page.screenshot({ path: test.info().outputPath('take-sent.png') });
    const was = room.getByRole('region', { name: 'What take 2 was sent' });
    await expect(was.getByRole('definition').filter({ hasText: 'She moves more slowly.' })).toBeVisible();
    await expect(was.getByText('7', { exact: true })).toBeVisible();
    // A message leaves the main button free.
    await was.getByRole('button', { name: 'Copy all' }).click();
    const message = page.locator('[data-sonner-toast]').first();
    await expect(message).toBeVisible();
    await button(room, 'Close').click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: test.info().outputPath('take-message.png') });
    const told = (await message.boundingBox())!, main = (await button(room, 'Use take 2, go to shot 3').boundingBox())!;
    expect(told.y >= main.y + main.height || told.y + told.height <= main.y).toBe(true);

    // One list: show, rename, use, put away.
    await takes.getByRole('button', { name: 'Take 2 of 2' }).click();
    const list = page.getByRole('dialog', { name: 'Takes of this shot' });
    await list.getByRole('button', { name: 'More for Take 2' }).click();
    await page.getByRole('menuitem', { name: 'Rename' }).click();
    await list.getByRole('textbox', { name: 'Rename Take 2' }).fill('Slower');
    await page.keyboard.press('Enter');
    await expect(list.getByRole('listitem', { name: 'Slower' })).toContainText('Not in the film');
    await list.getByRole('button', { name: 'More for Take 1' }).click();
    await page.getByRole('menuitem', { name: 'Archive' }).click();
    await expect(list.getByRole('button', { name: 'Archived (1)' })).toBeVisible();
    await page.keyboard.press('Escape');
    await button(room, 'Use Slower, go to shot 3').click();
    await expect(room.getByRole('button', { name: 'The lantern goes out, shot menu' })).toBeVisible();
    const saved = (await film.read()).nodes;
    expect(saved[film.takes['p-face'][0]].videoTakeArchived).toBe(true);
    expect(saved[film.shots['p-face']].extraDirection).toBe('She is tired, not sad.');
  } finally {
    await provider.close();
  }
});

test('Take: a start nobody can be sure of is not paid for again without a word', async ({ page, request, project, ports }) => {
  test.setTimeout(90_000);
  const provider = await fakeVideoProvider(ports.comfy, clip(120, 3));
  try {
    const call = caller(request);
    const film = await seedEditFilm(call, project);
    await useFakeProvider(call, film.base);
    await open(page, project.id);
    await openShot(page, 1, 2);
    const room = roomOf(page);
    provider.loseNext();
    // The words that are typed while the others are saved are not lost, and not taken for sent.
    await room.getByLabel('What should be different?').fill('Slower.');
    await button(room, 'Add words for every take').click();
    await page.route('**/shot-brief', async (route) => { if (route.request().method() === 'PATCH') await new Promise((done) => setTimeout(done, 1000)); await route.continue(); });
    await room.getByRole('textbox', { name: 'For every take' }).fill('Tired.');
    await button(room, 'Make another take').click();
    await room.getByLabel('What should be different?').fill('Much slower.');
    await expect(room.getByRole('alert').filter({ hasText: 'It is not clear whether the take was started' })).toBeVisible();
    await expect(button(room, 'Make another take')).toHaveCount(0);
    expect(provider.prompts).toHaveLength(0);
    await button(room, 'It is not there, make it').click();
    await expect.poll(() => provider.prompts.length).toBe(1);
    expect(provider.prompts[0]).toContain('Much slower.');
    expect(provider.prompts[0]).toContain('Tired.');
    provider.release();
    await expect(room.getByRole('group', { name: 'Takes of this shot' }).getByRole('button', { name: 'Take 2 of 2' })).toBeVisible({ timeout: 30_000 });
    await expect(room.getByLabel('What should be different?')).toHaveValue('');
    await expect(room.getByRole('alert')).toHaveCount(0);
  } finally {
    await provider.close();
  }
});

test('Take: two takes play in step and one of them sounds, and a take stands beside its frame', async ({ page, request, project }) => {
  test.setTimeout(90_000);
  const film = await seedEditFilm(caller(request), project);
  await open(page, project.id);
  await openShot(page, 1, 1);
  const room = roomOf(page);
  await expect(room.getByRole('status').filter({ hasText: 'In the film' })).toBeVisible();
  await expect(button(room, 'Go to shot 3')).toBeVisible();
  await button(room, 'Compare').click();
  const beside = room.getByRole('group', { name: 'Take 1 next to' });
  await expect(beside.getByRole('button')).toHaveText(['Take 2', 'Frame', 'Stop comparing']);
  const left = room.locator('video[aria-label="Take 1"]'), right = room.locator('video[aria-label="Beside it: Take 2"]');
  const muted = async () => [await left.evaluate((v: HTMLVideoElement) => v.muted), await right.evaluate((v: HTMLVideoElement) => v.muted)];
  expect(await muted()).toEqual([false, true]);
  const player = room.getByRole('group', { name: 'Player of Take 1' });
  await player.getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(() => right.evaluate((v: HTMLVideoElement) => !v.paused && v.currentTime > 0.3)).toBe(true);
  const apart = Math.abs(await left.evaluate((v: HTMLVideoElement) => v.currentTime) - await right.evaluate((v: HTMLVideoElement) => v.currentTime));
  expect(apart).toBeLessThan(0.5);
  await button(room, 'Hear Take 2').click();
  expect(await muted()).toEqual([true, false]);
  // Both go on: the change of sound does not count as another player.
  await expect(player.getByRole('button', { name: 'Pause' })).toBeVisible();
  await player.getByRole('button', { name: 'Sound off' }).click();
  expect(await muted()).toEqual([true, true]);
  await player.getByRole('button', { name: 'Pause' }).click();
  await expect.poll(() => right.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
  await player.getByRole('slider', { name: 'Time' }).fill('4');
  await expect.poll(() => right.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeCloseTo(4, 1);
  await beside.getByRole('button', { name: 'Frame' }).click();
  await expect(room.getByRole('img', { name: 'Frame' })).toBeVisible();
  await expect(room.getByRole('button', { name: /^Hear/ })).toHaveCount(0);
  await button(room, 'Stop comparing').click();
  await expect(beside).toHaveCount(0);
  expect(film.takes['p-wait']).toHaveLength(2);
});

test('Take: without a frame the words are kept, and a code animation has its own way on', async ({ page, request, project }) => {
  test.setTimeout(90_000);
  const film = await seedEditFilm(caller(request), project);
  // An imported take needs no frame, and may be taken away again.
  const lantern = film.shots['p-lantern'];
  const { node } = await caller(request)('POST', `${film.base}/nodes`, { stage: 'footage', parentId: lantern, source: 'code', title: 'Code take 1' });
  await open(page, project.id);
  await openShot(page, 1, 3);
  const room = roomOf(page);
  await room.getByRole('tab', { name: 'Take', exact: true }).click();
  await expect(room.getByRole('region', { name: 'Code animation' })).toBeVisible();
  await expect(button(room, 'Open the code animation')).toBeVisible();
  await room.getByRole('group', { name: 'Takes of this shot' }).getByRole('button').first().click();
  await page.getByRole('button', { name: /^More for / }).last().click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect.poll(async () => (await film.read()).nodes[node.id]).toBeUndefined();

  await room.getByRole('tab', { name: 'Take', exact: true }).click();
  await expect(room.getByText('A take starts from an approved frame.')).toBeVisible();
  await room.getByRole('textbox', { name: 'What happens?' }).fill('The light dies slowly.');
  await button(room, 'Go to the frame').click();
  await expect(room.getByRole('tab', { name: 'Frame', exact: true })).toHaveAttribute('aria-selected', 'true');
  await room.getByRole('tab', { name: 'Take', exact: true }).click();
  await expect(room.getByRole('textbox', { name: 'What happens?' })).toHaveValue('The light dies slowly.');
});
