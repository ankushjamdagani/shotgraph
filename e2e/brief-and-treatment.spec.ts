import type { Locator, Page, Request } from '@playwright/test';
import { TONE_SUGGESTIONS } from '../client/src/components/canvas/hud/directionSuggestions';
import { test, expect } from './fixtures';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

async function startFilm(page: Page, name: string): Promise<string> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/monitoring', (route) => route.fulfill({ json: { success: true, services: [] } }));
  await page.goto('/projects/new');
  await page.getByLabel('Idea', { exact: true }).fill('A watchmaker discovers a clock that runs backward.');
  await page.getByLabel('Project name', { exact: true }).fill(`${name} ${Date.now()}`);
  const created = page.waitForResponse((res) => res.url().endsWith('/api/projects/create') && res.ok());
  await page.getByRole('button', { name: 'Start Writing', exact: true }).click();
  const { project } = await (await created).json();
  await page.getByRole('button', { name: 'Continue to story', exact: true }).click();
  await page.getByLabel(/^Opening: /).fill(
    'A watchmaker repairs a clock that runs backward. Each night it returns an hour she lost. She must choose which hour to keep before the spring finally breaks.',
  );
  return project.id;
}

async function startTreatment(page: Page) {
  await page.getByRole('button', { name: 'Start treatment', exact: true }).click();
}

const value = (group: Locator, field: string) => group.getByRole('button', { name: new RegExp(`^${field}: `) });

async function setBrief(group: Locator, field: string, text: string) {
  await value(group, field).click();
  const input = group.getByRole('textbox', { name: field, exact: true });
  await input.fill(text);
  await input.press('Enter');
  await expect(input).toHaveCount(0);
}

const isTreatmentSave = (request: Request) =>
  request.method() === 'PATCH' && /\/nodes\//.test(request.url()) && Boolean(request.postDataJSON()?.treatment);
const treatmentSaved = (page: Page) => page.waitForResponse((res) => isTreatmentSave(res.request()) && res.ok());

test("a Story follows the Idea's brief until it changes a field", async ({ page, request }) => {
  const id = await startFilm(page, 'Brief Inheritance');
  const idea = page.getByRole('group', { name: 'Creative brief', exact: true });
  const story = page.locator('[data-writing-editor="story"]');
  const storyBrief = page.getByRole('group', { name: 'Story brief', exact: true });
  const storyNode = async () => {
    const project = await (await request.get(`/api/projects/${id}`)).json();
    return (Object.values(project.nodes) as Array<{ stage: string; creativeBrief?: Record<string, unknown> }>)
      .find((node) => node.stage === 'story');
  };

  await setBrief(idea, 'Runtime', '45');
  await expect(value(idea, 'Runtime')).toHaveText('45-second');
  await expect(story).toContainText('Told in three acts. Same brief as the idea.');

  await story.getByRole('button', { name: 'Change for this story', exact: true }).click();
  await expect(value(storyBrief, 'Runtime')).toHaveText('45-second');
  await setBrief(storyBrief, 'Runtime', '1 min');
  // Done ends the sentence, on its last line.
  const done = story.getByRole('button', { name: 'Done', exact: true });
  const [last, end] = await Promise.all([value(storyBrief, 'Rules').boundingBox(), done.boundingBox()]);
  expect(end!.x).toBeGreaterThan(last!.x + last!.width);
  await done.click();
  await expect(story).toContainText('Same brief as the idea, except for 60-second.');

  await setBrief(idea, 'Runtime', '90');
  await expect(story).toContainText('except for 60-second.');
  await story.getByRole('button', { name: '60-second', exact: true }).click();
  await story.getByRole('button', { name: 'Reset to 90-second', exact: true }).click();
  await done.click();
  await expect(story).toContainText('Told in three acts. Same brief as the idea.');
  await expect.poll(async () => (await storyNode())?.creativeBrief ?? {}).not.toHaveProperty('durationSec');

  await page.reload();
  await expect(value(idea, 'Runtime')).toHaveText('90-second');
  await expect(story).toContainText('Told in three acts. Same brief as the idea.');
});

test('a brief value can be cancelled, is checked, and is kept when a save fails', async ({ page }) => {
  await startFilm(page, 'Brief editing');
  const idea = page.getByRole('group', { name: 'Creative brief', exact: true });
  const runtime = idea.getByRole('textbox', { name: 'Runtime', exact: true });
  await setBrief(idea, 'Runtime', '30');

  // The menu floats: opening it moves neither the words nor the page below.
  const premise = page.getByLabel('Premise', { exact: true });
  const places = async () => [await value(idea, 'Runtime').boundingBox(), await value(idea, 'Rules').boundingBox(), await premise.boundingBox()];
  const before = await places();
  await value(idea, 'Runtime').click();
  await expect(runtime).toBeFocused();
  expect(await places()).toEqual(before);
  await runtime.fill('75');
  await runtime.press('Escape');
  await expect(value(idea, 'Runtime')).toHaveText('30-second');
  await expect(value(idea, 'Runtime')).toBeFocused();

  await value(idea, 'Runtime').click();
  await runtime.fill('soon');
  await runtime.press('Enter');
  await expect(idea.getByRole('alert')).toContainText('45 seconds');
  await expect(runtime).toHaveValue('soon');
  await runtime.press('Escape');

  await value(idea, 'Format').click();
  await idea.getByRole('group', { name: 'Format', exact: true }).getByRole('button', { name: 'documentary', exact: true }).click();
  await expect(value(idea, 'Format')).toHaveText('documentary');

  // Clicking elsewhere saves too. The menu covers the middle of the premise, so click its start.
  await value(idea, 'Language').click();
  await idea.getByRole('textbox', { name: 'Language', exact: true }).fill('Hindi');
  await page.getByLabel('Premise', { exact: true }).click({ position: { x: 8, y: 12 } });
  await expect(value(idea, 'Language')).toHaveText('Hindi');

  let fail = true;
  await page.route('**/nodes/*', async (route) => {
    if (fail && route.request().method() === 'PATCH') await route.fulfill({ status: 500, json: { error: 'Disk full' } });
    else await route.fallback();
  });
  await value(idea, 'Genre').click();
  await idea.getByRole('textbox', { name: 'Genre', exact: true }).fill('Heist');
  await page.keyboard.press('Enter');
  await expect(idea).toContainText('Not saved');
  await expect(value(idea, 'Genre')).toHaveText('heist');
  fail = false;
  await idea.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(idea.getByText('Not saved')).toHaveCount(0);
  await page.reload();
  await expect(value(idea, 'Genre')).toHaveText('heist');
  await expect(value(idea, 'Format')).toHaveText('documentary');
  await expect(value(idea, 'Language')).toHaveText('Hindi');
});

test('Feel and Pace belong to the Story, and suggestions float over the page', async ({ page, request }) => {
  const id = await startFilm(page, 'Story tone');
  const story = page.locator('[data-writing-editor="story"]');
  const feel = story.getByRole('textbox', { name: 'Feel', exact: true });
  const pace = story.getByRole('textbox', { name: 'Pace', exact: true });
  const opening = page.getByLabel(/^Opening: /);
  await opening.scrollIntoViewIfNeeded();
  const before = await opening.boundingBox();
  await feel.focus();
  await expect(story.getByRole('button', { name: TONE_SUGGESTIONS[0], exact: true })).toBeVisible();
  expect(await opening.boundingBox()).toEqual(before);
  await story.getByRole('button', { name: TONE_SUGGESTIONS[0], exact: true }).click();
  await expect(feel).toHaveValue(TONE_SUGGESTIONS[0]);
  await pace.fill('Unhurried');
  await expect.poll(async () => {
    const project = await (await request.get(`/api/projects/${id}`)).json();
    const node = (Object.values(project.nodes) as Array<{ stage: string; artifacts: Record<string, unknown> }>)
      .find((item) => item.stage === 'story');
    return [node?.artifacts.feel, node?.artifacts.pace];
  }).toEqual([TONE_SUGGESTIONS[0], 'Unhurried']);
  await page.reload();
  await expect(feel).toHaveValue(TONE_SUGGESTIONS[0]);
  await expect(pace).toHaveValue('Unhurried');

  await startTreatment(page);
  const treatment = page.getByRole('region', { name: 'Treatment', exact: true });
  await expect(treatment.getByRole('textbox', { name: 'Look in your words', exact: true })).toBeVisible();
  await expect(treatment.getByRole('textbox', { name: 'Feel', exact: true })).toHaveCount(0);
});

test('Treatment fields save in place, can be unset, and each Treatment keeps its own', async ({ page }) => {
  await startFilm(page, 'Treatment fields');
  await startTreatment(page);
  const section = page.getByRole('region', { name: 'Treatment', exact: true });
  const grain = section.getByRole('combobox', { name: 'Grain', exact: true });
  const words = section.getByRole('textbox', { name: 'Look in your words', exact: true });
  const blackAndWhite = section.getByRole('button', { name: 'Black and white', exact: true });
  const look = section.getByRole('group', { name: 'Look', exact: true });
  const pickGrain = async (level: string) => {
    const saved = treatmentSaved(page);
    await grain.click();
    await page.getByRole('option', { name: level, exact: true }).click();
    await saved;
  };

  await expect(grain).toHaveText('Not set');
  await pickGrain('Heavy');
  let saved = treatmentSaved(page);
  await blackAndWhite.click();
  await saved;
  await page.reload();
  await expect(grain).toHaveText('Heavy');
  await expect(blackAndWhite).toHaveAttribute('aria-pressed', 'true');

  await pickGrain('Not set');
  saved = treatmentSaved(page);
  await look.getByRole('button', { name: 'Warm 35mm Film', exact: true }).click();
  await saved;
  await expect(grain).toHaveText('Subtle, from the look');
  await expect(section.getByText('Example', { exact: true })).toBeVisible();

  // Switching right after typing still saves.
  await words.fill('Sun-bleached');
  const nav = page.getByRole('complementary', { name: 'Writing sections' });
  await nav.getByRole('button', { name: 'New treatment', exact: true }).click();
  await expect(words).toHaveValue('');
  await expect(grain).toHaveText('Not set');
  await nav.getByRole('button', { name: 'Use treatment Warm 35mm Film', exact: true }).click();
  await expect(words).toHaveValue('Sun-bleached');
  await expect(blackAndWhite).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(words).toHaveValue('Sun-bleached');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('Treatment edits made around a slow or failed save are kept, and Generate uses the latest fields', async ({ page }) => {
  await startFilm(page, 'Slow saves');
  await startTreatment(page);
  const section = page.getByRole('region', { name: 'Treatment', exact: true });
  const words = section.getByRole('textbox', { name: 'Look in your words', exact: true });
  const first = treatmentSaved(page);
  await words.fill('Faded');
  await first;

  let fail = false;
  await page.route('**/nodes/*', async (route) => {
    if (!isTreatmentSave(route.request())) return route.fallback();
    if (fail) return route.fulfill({ status: 500, json: { error: 'Disk full' } });
    await new Promise((resolve) => setTimeout(resolve, 1200));
    await route.continue();
  });

  // Changed back while the first change is still being saved.
  const glossy = page.waitForRequest(isTreatmentSave);
  await words.fill('Glossy');
  await glossy;
  const faded = page.waitForResponse(
    (res) => isTreatmentSave(res.request()) && res.request().postDataJSON().treatment.lookWords === 'Faded' && res.ok(),
  );
  await words.fill('Faded');
  await faded;
  await page.reload();
  await expect(words).toHaveValue('Faded');

  fail = true;
  await words.fill('Hand-held');
  await expect(section).toContainText('Not saved');
  await expect(words).toHaveValue('Hand-held');
  fail = false;
  const retried = treatmentSaved(page);
  await section.getByRole('button', { name: 'Retry', exact: true }).click();
  await retried;
  await expect(section.getByText('Not saved')).toHaveCount(0);

  // Generate waits for the save, and sends the revision that includes it.
  const order: string[] = [];
  let savedRevision: number | undefined;
  let sentRevision: number | undefined;
  let sentCount: number | undefined;
  page.on('response', async (res) => {
    if (!isTreatmentSave(res.request())) return;
    savedRevision = (await res.json()).project.revision;
    order.push('saved');
  });
  await page.route('**/images/generate', async (route) => {
    order.push('generate');
    ({ revision: sentRevision, count: sentCount } = route.request().postDataJSON());
    await route.fulfill({ status: 202, json: { success: true } });
  });
  await section.getByRole('button', { name: 'Black and white', exact: true }).click();
  await section.getByRole('button', { name: 'Add image', exact: true }).click();
  await page.getByRole('combobox', { name: 'Number of images', exact: true }).click();
  await page.getByRole('option', { name: '×2', exact: true }).click();
  await page.getByRole('dialog', { name: 'Add image' }).getByRole('button', { name: 'Generate', exact: true }).click();
  await expect.poll(() => sentRevision).toBeDefined();
  expect(order).toEqual(['saved', 'generate']);
  expect(sentRevision).toBe(savedRevision);
  expect(sentCount).toBe(2);
});

test('reference images are one list whose order says what is sent', async ({ page }) => {
  await startFilm(page, 'References');
  await startTreatment(page);
  const section = page.getByRole('region', { name: 'Treatment', exact: true });
  const button = (name: string) => section.getByRole('button', { name, exact: true });
  const card = (place: number) => section.getByRole('group', { name: `Reference image ${place}`, exact: true });
  await section.locator('input[type="file"]').setInputFiles(
    ['one', 'two', 'three', 'four', 'five'].map((name) => ({ name: `${name}.png`, mimeType: 'image/png', buffer: PNG })),
  );
  await expect(card(5).getByRole('img', { name: 'five.png' })).toBeVisible();
  await expect(card(4)).not.toContainText('Not sent');
  await expect(card(5)).toContainText('Not sent');
  await expect(button('Move one.png earlier')).toBeDisabled();

  await button('Move five.png earlier').click();
  await expect(card(4).getByRole('img', { name: 'five.png' })).toBeVisible();
  await expect(card(5).getByRole('img', { name: 'four.png' })).toBeVisible();
  // The keyboard keeps its place on the image that moved.
  await expect(button('Move five.png earlier')).toBeFocused();

  await card(4).dragTo(card(1));
  await expect(card(1).getByRole('img', { name: 'five.png' })).toBeVisible();
  await expect(card(2).getByRole('img', { name: 'one.png' })).toBeVisible();

  await button('Delete five.png').click();
  await expect(card(1).getByRole('img', { name: 'one.png' })).toBeVisible();
  await expect(card(5)).toHaveCount(0);
});

test('the empty image card adds by upload, link or generation', async ({ page }) => {
  await startFilm(page, 'Image cards');
  await startTreatment(page);
  const section = page.getByRole('region', { name: 'Treatment', exact: true });
  const button = (name: string) => section.getByRole('button', { name, exact: true });
  const card = section.getByRole('group', { name: 'Reference image 1', exact: true });

  await button('Add image').click();
  await expect(page.getByRole('combobox', { name: 'Image model', exact: true })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Number of images', exact: true })).toHaveText('×4');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Upload images', exact: true }).click();
  await (await chooser).setFiles({ name: 'one.png', mimeType: 'image/png', buffer: PNG });
  await expect(card.getByRole('img')).toHaveCount(1);
  const [filled, empty] = await Promise.all([card.boundingBox(), button('Add image').boundingBox()]);
  expect(Math.abs(filled!.width - empty!.width)).toBeLessThan(1);

  // Add image is the last card, and stays in view however many images there are.
  await section.locator('input[type="file"]').setInputFiles(
    Array.from({ length: 9 }, (_, i) => ({ name: `more-${i}.png`, mimeType: 'image/png', buffer: PNG })),
  );
  await expect(section.getByRole('group', { name: 'Reference image 10', exact: true })).toBeInViewport();
  await section.getByRole('group', { name: 'Reference images in order' }).evaluate((list) => { list.scrollLeft = 0; });
  await expect(card).toBeInViewport();
  await expect(button('Add image')).toBeInViewport({ ratio: 0.99 });

  // The server refuses links into this computer's own network, and the link stays there to correct.
  await button('Add image').click();
  const link = page.getByRole('textbox', { name: 'Image link', exact: true });
  await link.fill('http://127.0.0.1:1/look.png');
  await page.keyboard.press('Enter');
  await expect(page.getByText('That link points to a private address.', { exact: false }).first()).toBeVisible();
  await expect(link).toHaveValue('http://127.0.0.1:1/look.png');
  await page.keyboard.press('Escape');
  await expect(link).toHaveCount(0);
  await expect(section.getByRole('group', { name: 'Reference image 11', exact: true })).toHaveCount(0);
});

test('a look brings its colours along until the palette is chosen by hand', async ({ page, request }) => {
  const id = await startFilm(page, 'Look colours');
  await startTreatment(page);
  const section = page.getByRole('region', { name: 'Treatment', exact: true });
  const look = section.getByRole('group', { name: 'Look', exact: true });
  const stored = async () => {
    const project = await (await request.get(`/api/projects/${id}`)).json();
    return (Object.values(project.nodes) as Array<{ stage: string; treatment?: Record<string, unknown> }>)
      .find((node) => node.stage === 'treatment')?.treatment ?? {};
  };
  const palette = async () => (await stored()).palette;

  await look.getByRole('button', { name: 'Warm 35mm Film', exact: true }).click();
  await expect.poll(palette).toHaveLength(3);
  const warm = await palette();
  await look.getByRole('button', { name: 'Atmospheric Neon & Haze', exact: true }).click();
  await expect(section.getByRole('heading', { name: 'Atmospheric Neon & Haze', exact: true })).toBeVisible();
  await expect.poll(async () => JSON.stringify(await palette())).not.toBe(JSON.stringify(warm));
  await expect.poll(palette).toHaveLength(3);

  await section.getByLabel('Colour 1', { exact: true }).fill('#123456');
  await expect.poll(async () => ((await palette()) as string[])[0]).toBe('#123456');
  const own = await palette();
  await look.getByRole('button', { name: 'Gritty 16mm', exact: true }).click();
  await expect.poll(async () => (await stored()).lookPresetId).toBe('gritty-16mm');
  await page.waitForTimeout(2000); // a late change of colours would be saved by now
  expect(await palette()).toEqual(own);
});

test('Light and Avoid are dropdowns that also take the user\'s own words', async ({ page, request }) => {
  const id = await startFilm(page, 'Treatment dropdowns');
  await startTreatment(page);
  const section = page.getByRole('region', { name: 'Treatment', exact: true });
  const light = section.getByRole('combobox', { name: 'Light', exact: true });
  const avoid = section.getByRole('combobox', { name: 'Avoid', exact: true });
  const option = (name: string) => page.getByRole('option', { name, exact: true });
  const stored = async (field: string) => {
    const project = await (await request.get(`/api/projects/${id}`)).json();
    return (Object.values(project.nodes) as Array<{ stage: string; treatment?: Record<string, unknown> }>)
      .find((node) => node.stage === 'treatment')?.treatment?.[field];
  };

  await expect(light).toHaveText('Not set');
  await light.click();
  await option('Soft diffused key').click();
  await expect(option('Soft diffused key')).toHaveCount(0);
  await expect(light).toHaveText('Soft diffused key');
  await light.click();
  await page.getByRole('textbox', { name: 'Write your own', exact: true }).fill('Candlelight');
  await page.keyboard.press('Enter');
  await expect(light).toHaveText('Candlelight');
  await expect.poll(() => stored('lighting')).toBe('Candlelight');

  // Avoid stays open while several are chosen, and closing it keeps what was typed.
  await avoid.click();
  await option('no rim light').click();
  await option('no plastic skin').click();
  await expect(option('no rim light')).toHaveAttribute('aria-selected', 'true');
  await option('no plastic skin').click();
  await page.getByRole('textbox', { name: 'Add your own', exact: true }).fill('lens flare');
  await section.getByRole('heading', { level: 3 }).first().click();
  await expect(avoid).toHaveText('no rim light, lens flare');
  await expect.poll(() => stored('avoid')).toEqual(['no rim light', 'lens flare']);

  await light.click();
  await option('Not set').click();
  await expect.poll(() => stored('lighting')).toBeUndefined();
  await page.reload();
  await expect(light).toHaveText('Not set');
  await expect(avoid).toHaveText('no rim light, lens flare');
});
