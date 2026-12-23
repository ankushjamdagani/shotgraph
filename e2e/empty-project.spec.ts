import path from 'node:path';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { startScript, startStory, writeStory } from './steps';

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

test('the idea ends by setting a treatment, which ends by starting the story', async ({ page, request, scratch }) => {
  const { projectId, stages, click, nav } = await openEmpty(page, request, scratch);
  const premise = page.getByLabel('Premise', { exact: true });
  const treatment = nav.getByRole('button', { name: 'Treatment', exact: true });
  const set = page.getByRole('button', { name: 'Set the treatment', exact: true });

  await treatment.click();
  await expect(page.getByRole('alert')).toContainText('Write a full sentence first');
  await expect(premise).toBeFocused();

  await premise.fill(PREMISE);
  await treatment.click();
  await expect(set).toBeInViewport();
  await expect(page.getByRole('button', { name: 'Generate the story', exact: true })).toHaveCount(0);
  expect(await stages()).not.toContain('treatment');
  await set.click();
  await expect(page.getByRole('textbox', { name: 'Look details', exact: true })).toBeVisible();
  const saved = await (await request.get('/api/projects/' + projectId)).json();
  const node = (Object.values(saved.nodes) as { stage: string; treatment?: { lookPresetId?: string } }[]).find((each) => each.stage === 'treatment');
  expect(node?.treatment?.lookPresetId).toBeTruthy();
  // One way on, and no blank story under it.
  await expect(set).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Generate the story', exact: true })).toHaveCount(1);
  await expect(page.locator('[data-section="story"]')).toBeHidden();
  expect(await stages()).toEqual(['ideation', 'story', 'treatment']);
  await click('Write it myself');
  await expect(page.getByLabel(/^Opening: /)).toBeFocused();
  const order = await page.locator('[data-section]').evaluateAll((sections) => sections.map((el) => (el as HTMLElement).dataset.section));
  expect(order).toEqual(['idea', 'treatment', 'story', 'script', 'scene', 'edit']);
});

test('a story that cannot be written says why, and can be tried again or written by hand', async ({ page, request, scratch }) => {
  await page.route('**/ai/models?output=*', (route) => route.fulfill({
    json: { defaultId: 'engine:codex-cli', models: [{ id: 'engine:codex-cli', available: true, label: 'Test', location: 'local' }] },
  }));
  await page.route('**/api/skills/execute', (route) => route.fulfill({ status: 500, json: { success: false, error: 'The model stopped answering.' } }));
  const { click } = await openEmpty(page, request, scratch);
  await page.getByLabel('Premise', { exact: true }).fill(PREMISE);
  await click('Skip to the story');
  await click('Generate the story');
  await expect(page.getByRole('alert')).toContainText('The model stopped answering.');
  await expect(page.locator('[data-section="story"]')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Try again', exact: true })).toBeEnabled();
  await click('Write it myself');
  await expect(page.getByLabel(/^Opening: /)).toBeFocused();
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

  // Too early: it says what is missing, goes there, and saves nothing.
  await click('Set the treatment');
  await expect(page.getByRole('alert')).toContainText('Write a full sentence first');
  await expect(premise).toBeFocused();
  await step('Edit').click();
  await expect(premise).toBeFocused();
  await expect(page.getByLabel(/^Opening: /)).toHaveCount(0);
  expect(await stages()).toEqual([]);

  await premise.fill('A keeper.');
  await expect(page.getByText('2 of 8 words')).toBeVisible();
  await click('Skip to the story');
  await expect(page.getByRole('button', { name: 'Write it myself', exact: true })).toHaveCount(0);
  await premise.fill(PREMISE);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await startStory(page);
  const synopsis = page.getByLabel(/^Opening: /);
  await expect(synopsis).toBeFocused();
  await expect(step('Story')).toHaveAccessibleDescription('');
  await expect(page.getByRole('button', { name: /^Suggest: / })).toHaveCount(3);

  // The end of the page shows the next step, not an empty screen, and goes to the first part still missing.
  await toEnd();
  await expect(page.getByRole('button', { name: 'Generate the script', exact: true })).toBeInViewport();
  await click('Generate the script');
  await expect(page.getByRole('alert')).toContainText('Write how the story starts.');
  await expect(synopsis).toBeFocused();
  expect(await stages()).toEqual(['ideation']);
  await synopsis.fill(SYNOPSIS);
  await click('Write it myself');
  await expect(page.getByRole('alert')).toContainText('Write what gets harder');
  await expect(page.getByLabel(/^Middle: /)).toBeFocused();

  await writeStory(page, SYNOPSIS);
  await startScript(page);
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
  await expect(step('Scenes')).toHaveAccessibleDescription('Needs a written script');
  // Too early to plan it: the script says what it still needs.
  await click('Plan the shots');
  await expect(page.locator('[data-section="script"]').getByRole('alert').last()).toBeVisible();
  await heading.fill('EXT. LIGHTHOUSE - NIGHT');
  await page.getByLabel('Action line 1', { exact: true }).fill('The lamp turns. Far out, a light answers.');
  await expect.poll(async () => (await stages()).includes('scene')).toBe(true);
  // Scenes needs nothing more than the button, but stays off the page until it has a shot.
  await expect(step('Scenes')).toHaveAccessibleDescription('');
  await expect(page.locator('[data-film-stage]')).toBeHidden();
  await expect(step('Previs')).toHaveAccessibleDescription('Needs a planned scene');
  await expect(step('Edit')).toHaveAccessibleDescription('Needs a planned scene');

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
  await expect(step('Script')).toHaveAccessibleDescription('');
});

test('a shot is described before its camera is set up', async ({ page, request, scratch }) => {
  const { click, nav } = await openEmpty(page, request, scratch);
  await page.getByLabel('Premise', { exact: true }).fill(PREMISE);
  await startStory(page);
  await writeStory(page, SYNOPSIS);
  await startScript(page);
  await page.getByLabel('Scene heading', { exact: true }).fill('EXT. LIGHTHOUSE - NIGHT');
  await page.getByLabel('Action line 1', { exact: true }).fill('The lamp turns.');
  const step = (name: string) => nav.getByRole('button', { name, exact: true });

  // Asking for a later step goes to the action that opens the next one.
  await step('Takes').click();
  await expect(page.getByRole('button', { name: 'Plan the shots', exact: true })).toBeInViewport();

  // Written by hand, the first shot is described in its own frame.
  await click('Write it myself');
  await expect(step('Edit')).toHaveAccessibleDescription('Needs a planned scene');
  await expect(page.getByRole('textbox', { name: 'Describe shot 1 of scene 1' })).toBeFocused();
  await page.locator('[data-shot-shelf="0"] button').first().press('Enter');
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
  await startStory(page);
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
  await startStory(page);
  await writeStory(page, SYNOPSIS);
  await startScript(page);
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
  await expect(page.getByRole('button', { name: 'Generate the script', exact: true })).toBeVisible();
});
