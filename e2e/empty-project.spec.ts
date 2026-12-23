import path from 'node:path';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';

const PREMISE = 'A lighthouse keeper hears the sea answer back one night.';
const SYNOPSIS =
  'A keeper signals an empty sea and something signals back. Each night it repeats her words, then finishes them. When the lamp fails, she must decide whether to answer.';

test.use({ actionTimeout: 8000 });

/** What a field holds, whether it is a text box or a rich editor. */
const written = (field: Locator) => field.evaluate((el) => (el as HTMLTextAreaElement).value ?? el.textContent);

async function openEmpty(page: Page, request: APIRequestContext, scratch: string) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/monitoring', (route) => route.fulfill({ json: { services: [] } }));
  const created = await request.post('/api/projects/create', {
    data: { basePresetId: 'naturalist_doc', name: 'Untitled', path: path.join(scratch, 'empty'), emptyDAG: true },
  });
  expect(created.ok(), await created.text()).toBeTruthy();
  const { project } = await created.json();
  await page.goto(`/?projectId=${project.id}&workspace=linear`);
  const stages = async () => {
    const saved = await (await request.get('/api/projects/' + project.id)).json();
    return (Object.values(saved.nodes) as { stage: string }[]).map((node) => node.stage).sort();
  };
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
  const nav = page.getByRole('complementary', { name: 'Writing sections' });
  const main = page.getByRole('main', { name: 'Writing document' });
  const toEnd = () => main.evaluate((el) => el.scrollTo({ top: el.scrollHeight, behavior: 'instant' }));
  return { stages, click, nav, toEnd };
}

test('Treatment comes before the story, once the premise is written, and is optional', async ({ page, request, scratch }) => {
  const { stages, click, nav } = await openEmpty(page, request, scratch);
  const premise = page.getByLabel('Premise', { exact: true });
  const treatment = nav.getByRole('button', { name: 'Treatment', exact: true });
  const start = page.getByRole('button', { name: 'Start treatment', exact: true });

  await treatment.click();
  await expect(page.getByRole('alert')).toContainText('Write a full sentence first');
  await expect(premise).toBeFocused();
  await expect(start).toBeHidden();

  await premise.fill(PREMISE);
  await treatment.click();
  await expect(start).toBeInViewport();
  // The story is still the next step to write.
  await expect(page.getByRole('button', { name: 'Continue to story', exact: true })).toBeVisible();
  await click('Start treatment');
  await expect(page.getByRole('textbox', { name: 'Look in your words', exact: true })).toBeVisible();
  await expect(page.getByLabel(/^Opening: /)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue to script', exact: true })).toBeVisible();
  expect(await stages()).toEqual(['ideation', 'story', 'treatment']);
  const order = await page.locator('[data-section]').evaluateAll((sections) => sections.map((el) => (el as HTMLElement).dataset.section));
  expect(order).toEqual(['idea', 'treatment', 'story', 'script', 'scene', 'edit']);
});

test('each step opens only once the one before it is written', async ({ page, request, scratch }) => {
  const { stages, click, nav, toEnd } = await openEmpty(page, request, scratch);
  const premise = page.getByLabel('Premise', { exact: true });
  const step = (name: string) => nav.getByRole('button', { name, exact: true });

  // A new project starts at the premise, with every later step listed and closed.
  await expect(premise).toBeFocused();
  await expect(page.getByRole('group', { name: 'Creative brief' })).toContainText('A film of any length and any genre, in any language.');
  await expect(step('Story')).toHaveAccessibleDescription('Needs a premise');
  await expect(step('Treatment')).toHaveAccessibleDescription('Needs a premise');
  await expect(step('Edit')).toHaveAccessibleDescription('Needs a shot');

  // Too early: it says what is missing, goes there, and saves nothing.
  await click('Continue to story');
  await expect(page.getByRole('alert')).toContainText('Write a full sentence first');
  await expect(premise).toBeFocused();
  await step('Edit').click();
  await expect(premise).toBeFocused();
  await expect(page.getByLabel(/^Opening: /)).toHaveCount(0);
  expect(await stages()).toEqual([]);

  await premise.fill('A keeper.');
  await click('Continue to story');
  await expect(page.getByText('2 of 8 words')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Draft with AI' })).toHaveCount(0);
  await premise.fill(PREMISE);
  await click('Continue to story');
  const synopsis = page.getByLabel(/^Opening: /);
  await expect(synopsis).toBeFocused();
  await expect(step('Story')).toHaveAccessibleDescription('');
  await expect(page.getByRole('button', { name: 'Suggest endings' })).toHaveCount(0);

  // The end of the page shows the next step, not an empty screen.
  await toEnd();
  await expect(page.getByRole('button', { name: 'Continue to script', exact: true })).toBeInViewport();
  await click('Continue to script');
  await expect(page.getByRole('alert')).toContainText('Write a few sentences first');
  await expect(synopsis).toBeFocused();
  expect(await stages()).toEqual(['ideation']);

  await synopsis.fill(SYNOPSIS);
  await click('Continue to script');
  const names = await nav.locator('[data-nav-section]').evaluateAll((rows) => rows.map((row) => (row as HTMLElement).dataset.navSection));
  expect(names).toEqual(['idea', 'treatment', 'story', 'script', 'scene', 'previs', 'takes', 'edit']);
  await toEnd();
  await expect(page.getByRole('button', { name: 'Add first scene', exact: true })).toBeInViewport();
  expect(await stages()).toEqual(['ideation', 'story']);

  // A new scene is not scolded for being empty until its fields are left.
  await click('Add first scene');
  const heading = page.getByLabel('Scene heading', { exact: true });
  await expect(heading).toBeFocused();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByText(/Replace the placeholder location/)).toHaveCount(0);
  await page.getByLabel('Action line 1', { exact: true }).click();
  await expect(page.getByText(/Replace the placeholder location/).first()).toBeVisible();
  await expect(page.getByText(/empty action line/)).toHaveCount(0);
  await expect(step('Scenes')).toHaveAccessibleDescription('Needs a written scene');
  await heading.fill('EXT. LIGHTHOUSE - NIGHT');
  await page.getByLabel('Action line 1', { exact: true }).fill('The lamp turns. Far out, a light answers.');
  await expect(step('Scenes')).toHaveAccessibleDescription('');
  await expect(step('Previs')).toHaveAccessibleDescription('Needs a described shot');
  await expect(step('Edit')).toHaveAccessibleDescription('Needs a shot');

  // Reaching the end of the page doesn't open an editor or save a cut for it.
  await toEnd();
  await page.waitForTimeout(800);
  expect(await stages()).toEqual(['ideation', 'previs', 'scene', 'script', 'story']);

  // Shortening the premise later keeps everything that was built on it.
  await premise.fill('A keeper.');
  await expect(page.getByText('This story stays open')).toBeVisible();
  await expect.poll(() => written(synopsis)).toBe(SYNOPSIS);
  await page.reload();
  await expect.poll(() => written(synopsis)).toBe(SYNOPSIS);
  await expect(step('Scenes')).toHaveAccessibleDescription('');
});

test('a shot is described before its camera is set up', async ({ page, request, scratch }) => {
  const { click, nav } = await openEmpty(page, request, scratch);
  await page.getByLabel('Premise', { exact: true }).fill(PREMISE);
  await click('Continue to story');
  await page.getByLabel(/^Opening: /).fill(SYNOPSIS);
  await click('Continue to script');
  await click('Add first scene');
  await page.getByLabel('Scene heading', { exact: true }).fill('EXT. LIGHTHOUSE - NIGHT');
  await page.getByLabel('Action line 1', { exact: true }).fill('The lamp turns.');
  const step = (name: string) => nav.getByRole('button', { name, exact: true });
  await expect(step('Scenes')).toHaveAccessibleDescription('');

  // Asking for a later step explains the first thing missing.
  await step('Takes').click();
  await expect(page.getByText('Plan a shot first and describe what it shows.')).toBeVisible();

  await page.getByRole('navigation', { name: 'Film strip' }).getByRole('button').last().click();
  await click('Add a blank shot');
  await expect(step('Edit')).toHaveAccessibleDescription('');
  await expect(step('Previs')).toHaveAccessibleDescription('Needs a described shot');
  await page.getByRole('group', { name: 'Scene 1 settings' }).getByRole('button', { name: 'Close' }).click();
  await page.locator('[data-shot-shelf="0"] button').first().click();
  const room = page.getByRole('region', { name: 'Shot room' });
  await room.getByRole('tab', { name: 'Plan' }).click();
  await room.getByRole('button', { name: 'Set up the camera' }).click();
  await expect(room.getByRole('alert')).toContainText('Describe what this shot shows first.');
  await expect(room.getByLabel('What we see')).toBeFocused();
  await room.getByRole('tab', { name: 'Previs' }).click();
  await expect(room.getByLabel('What we see')).toBeVisible();
  await room.getByRole('tab', { name: 'Shoot' }).click();
  await expect(room.getByRole('button', { name: 'Shoot without previs' })).toHaveCount(0);
  await room.getByRole('tab', { name: 'Plan' }).click();
  await room.getByLabel('What we see').fill('The keeper leans into the glass.');
  await room.getByRole('button', { name: 'Set up the camera' }).click();
  await expect(room.getByRole('region', { name: 'Previs viewport' }).or(room.getByLabel('Previs viewport')).first()).toBeVisible();
});

test('an answer counts towards the words that open the story', async ({ page, request, scratch }) => {
  await page.route('**/ai/models?output=*', (route) => route.fulfill({
    json: { defaultId: 'codex-cli', models: [{ id: 'codex-cli', available: true, label: 'Test', location: 'local' }] },
  }));
  const options = ['A boy who sleeps upstairs left it.', 'Her teacher left it.', 'Nobody knows.'];
  await page.route('**/writing/next-question', (route) => route.fulfill({
    json: { question: route.request().postDataJSON().history.length ? 'How does it end?' : 'Who left it?', options },
  }));
  const { click } = await openEmpty(page, request, scratch);
  const premise = page.getByLabel('Premise', { exact: true });
  await premise.fill('A warm loaf waits.');
  await expect(page.getByText('4 of 8 words')).toBeVisible();
  await click('Explore idea');
  await click(options[0]);
  await expect(page.getByText(/of 8 words/)).toHaveCount(0);
  await click('Continue to story');
  await expect(page.getByLabel(/^Opening: /)).toBeFocused();
  expect(await written(premise)).toBe('A warm loaf waits.');
});
