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
  return { projectId: project.id as string, stages, click, nav, toEnd };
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
  await expect(page.getByRole('button', { name: 'Write from scratch', exact: true })).toBeVisible();
  await click('Start treatment');
  await expect(page.getByRole('textbox', { name: 'Look details', exact: true })).toBeVisible();
  // The story it hangs on is still blank, so it still asks how to start.
  await expect(page.getByRole('button', { name: 'Generate story', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Generate script', exact: true })).toBeHidden();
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
  await click('Write from scratch');
  await expect(page.getByRole('alert')).toContainText('Write a full sentence first');
  await expect(premise).toBeFocused();
  await step('Edit').click();
  await expect(premise).toBeFocused();
  await expect(page.getByLabel(/^Opening: /)).toHaveCount(0);
  expect(await stages()).toEqual([]);

  await premise.fill('A keeper.');
  await click('Write from scratch');
  await expect(page.getByText('2 of 8 words')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Generate story', exact: true })).toBeDisabled();
  await premise.fill(PREMISE);
  await click('Write from scratch');
  const synopsis = page.getByLabel(/^Opening: /);
  await expect(synopsis).toBeFocused();
  await expect(step('Story')).toHaveAccessibleDescription('');
  await expect(page.getByRole('button', { name: /^Suggest: / })).toHaveCount(3);

  // The end of the page shows the next step, not an empty screen.
  await toEnd();
  await expect(page.getByRole('button', { name: 'Write from scratch', exact: true })).toBeInViewport();
  await click('Write from scratch');
  await expect(page.getByRole('alert')).toContainText('Write a few sentences first');
  await expect(synopsis).toBeFocused();
  expect(await stages()).toEqual(['ideation']);

  await synopsis.fill(SYNOPSIS);
  await click('Write from scratch');
  const names = await nav.locator('[data-nav-section]').evaluateAll((rows) => rows.map((row) => (row as HTMLElement).dataset.navSection));
  expect(names).toEqual(['idea', 'treatment', 'story', 'script', 'scene', 'previs', 'takes', 'edit']);
  expect(await stages()).toEqual(['ideation', 'story']);

  // A new scene is not scolded for being empty until its fields are left.
  const heading = page.getByLabel('Scene heading', { exact: true });
  await expect(heading).toBeFocused();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByText(/Replace the placeholder location/)).toHaveCount(0);
  await page.getByLabel('Action line 1', { exact: true }).click();
  await expect(page.getByText(/Replace the placeholder location/).first()).toBeVisible();
  await expect(page.getByText(/empty action line/)).toHaveCount(0);
  // Coming back to it takes the warning away until it is left again.
  await heading.click();
  await expect(page.getByText(/Replace the placeholder location/)).toHaveCount(0);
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
  await click('Write from scratch');
  await page.getByLabel(/^Opening: /).fill(SYNOPSIS);
  await click('Write from scratch');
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
  await click('Sharpen idea');
  await click(options[0]);
  await expect(page.getByText(/of 8 words/)).toHaveCount(0);
  await click('Write from scratch');
  await expect(page.getByLabel(/^Opening: /)).toBeFocused();
  expect(await written(premise)).toBe('A warm loaf waits.');
});

test('a script shows its controls while it is written, and every scene can be deleted', async ({ page, request, scratch }) => {
  const { projectId, click } = await openEmpty(page, request, scratch);
  const saved = async () => {
    const project = await (await request.get('/api/projects/' + projectId)).json();
    return project.nodes[project.activeScriptId]?.artifacts?.scenes?.length;
  };
  await page.getByLabel('Premise', { exact: true }).fill(PREMISE);
  await click('Write from scratch');
  await page.getByLabel(/^Opening: /).fill(SYNOPSIS);
  await click('Write from scratch');
  await page.getByLabel('Scene heading', { exact: true }).fill('EXT. LIGHTHOUSE - NIGHT');
  const line = page.getByLabel('Action line 1', { exact: true });
  await line.fill('The lamp turns.');
  await expect.poll(saved).toBe(1);

  // One scene fills the page beside its card, and the next can be added without looking for the button.
  const scene = page.locator('[data-scene-index="0"]');
  const card = page.getByRole('navigation', { name: 'Scene blocks' }).locator('[data-scene-card="0"]');
  const height = async (el: Locator) => (await el.boundingBox())!.height;
  await expect.poll(async () => Math.abs((await height(scene)) - (await height(card)))).toBeLessThan(4);
  await expect(page.getByRole('button', { name: 'Add scene', exact: true })).toHaveCSS('opacity', '1');

  // Writing a line shows what can be done with it, without pointing at it.
  const next = page.getByRole('button', { name: 'Insert cue at position 2' });
  const remove = page.getByRole('button', { name: 'Delete beat 1', exact: true });
  await line.focus();
  await page.mouse.move(0, 0);
  await expect(next.locator('..')).toHaveCSS('opacity', '1');
  await expect(remove).toHaveCSS('opacity', '1');
  await line.blur();
  await expect(next.locator('..')).toHaveCSS('opacity', '0');

  await line.focus();
  await next.click();
  await expect(page.getByLabel('Cue 2', { exact: true })).toBeFocused();
  await click('Delete beat 2');
  await expect(page.getByLabel('Cue 2', { exact: true })).toHaveCount(0);

  // A line's label changes what kind of line it is, keeps its words, and goes on to what is missing.
  await click('Type of beat 1: Action');
  await page.getByRole('menuitemradio', { name: 'Dialogue', exact: true }).click();
  await expect(page.getByLabel('Character name 1', { exact: true })).toBeFocused();
  await expect(page.getByLabel('Dialogue line 1', { exact: true })).toHaveValue('The lamp turns.');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await click('Type of beat 1: Dialogue');
  await page.getByRole('menuitemradio', { name: 'Action', exact: true }).click();
  await expect(line).toBeFocused();
  await expect(line).toHaveValue('The lamp turns.');

  await click('Delete scene 1');
  await expect(page.getByRole('button', { name: 'Add first scene', exact: true })).toBeVisible();
  await expect.poll(saved).toBe(0);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Generate script', exact: true })).toBeVisible();
});
