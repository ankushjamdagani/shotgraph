import { expect, test } from './fixtures';
import { expectProse } from './prose';

const question = 'Who left the loaf?';
const options = ['Her old teacher.', 'A boy upstairs.', 'The new owner.'];

for (const layout of ['poster', 'card'] as const) {
  test(`the ${layout} layout keeps answers out of the premise and sends them to the story`, async ({ page, project }) => {
    test.setTimeout(90_000);
    await page.addInitScript((value) => localStorage.setItem('shotgraph:idea-layout', value), layout);
    await page.route('**/ai/models?output=*', (route) => route.fulfill({
      json: { defaultId: 'engine:codex-cli', models: [{ id: 'engine:codex-cli', available: true, label: 'Test', location: 'local' }] },
    }));
    await page.route('**/writing/next-question', (route) => {
      const asked = route.request().postDataJSON().history.length;
      return route.fulfill({ json: { question: asked ? 'How does it end?' : question, options } });
    });
    await page.goto(`/?projectId=${project.id}&workspace=linear`);
    const premise = page.getByLabel('Premise', { exact: true });
    await premise.fill('A baker finds a warm loaf.');

    const addCover = page.getByRole('button', { name: 'Add cover', exact: true });
    const emptyBox = await addCover.locator('..').boundingBox();
    await addCover.click();
    await page.getByRole('button', { name: 'Dusk', exact: true }).click();
    const cover = page.getByTestId('idea-cover');
    await expect(cover).toBeVisible();
    const [coverBox, titleBox, premiseBox] = await Promise.all(
      [cover, page.getByLabel('Project title', { exact: true }), premise].map((part) => part.boundingBox()));
    expect(coverBox!.width).toBeCloseTo(emptyBox!.width, 0);
    expect(coverBox!.height).toBeCloseTo(emptyBox!.height, 0);
    if (layout === 'poster') {
      expect(coverBox!.height / coverBox!.width).toBeCloseTo(1.5, 1);
      expect(titleBox!.x).toBeGreaterThan(coverBox!.x + coverBox!.width);
    } else {
      expect(titleBox!.y).toBeGreaterThan(coverBox!.y);
      expect(titleBox!.y + titleBox!.height).toBeLessThan(coverBox!.y + coverBox!.height);
      expect(premiseBox!.y).toBeGreaterThan(coverBox!.y + coverBox!.height);
    }

    // The brief's menu is not cut off by the cover.
    await page.getByRole('group', { name: 'Creative brief' }).getByRole('button', { name: /^Genre: / }).click();
    await page.getByRole('textbox', { name: 'Genre' }).click();
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Sharpen idea', exact: true }).click();
    const answers = page.getByRole('region', { name: 'Idea questions' });
    await answers.getByRole('button', { name: 'Next answer' }).click();
    await expect(answers.getByRole('button', { name: options[1] })).toBeVisible();
    await answers.getByRole('button', { name: 'Use this answer' }).click();
    await expect(answers.getByRole('button', { name: `Change: ${question}` })).toContainText(options[1]);
    await expect(answers.getByRole('heading', { name: 'How does it end?' })).toBeVisible();
    await expectProse(premise, 'A baker finds a warm loaf.');

    // The notice is about the saved premise, so it is still there after a reload.
    await premise.fill('A baker finds a cold loaf.');
    const notice = page.getByText('You changed the premise. Do these answers still fit?');
    await expect(notice).toBeVisible();
    await page.waitForTimeout(1200);
    await page.reload();
    await expect(notice).toBeVisible();
    await page.getByRole('button', { name: 'Yes, keep them' }).click();
    await expect(notice).toHaveCount(0);

    const sent = page.waitForRequest((request) => request.url().endsWith('/api/ai/story-directions'));
    await page.route('**/api/ai/story-directions', (route) => route.fulfill({ json: { success: true, directions: [{ title: 'Warm', story: 'One.', payoff: 'Two.' }] } }));
    await page.getByRole('button', { name: 'Choose the story', exact: true }).click();
    expect((await sent).postDataJSON().idea).toMatchObject({
      pitch: 'A baker finds a cold loaf.',
      answers: [{ question, answer: options[1] }],
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
}

test('a question shows one answer at a time, which can be copied, and can be put away', async ({ page, project, context }, info) => {
  test.setTimeout(90_000);
  const more = ['He owes it a fish.', 'It is his own cat, grown. '.repeat(6).trim()];
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.route('**/ai/models?output=*', (route) => route.fulfill({
    json: { defaultId: 'engine:codex-cli', models: [{ id: 'engine:codex-cli', available: true, label: 'Test', location: 'local' }] },
  }));
  await page.route('**/writing/next-question', async (route) => {
    const { history, more: again } = route.request().postDataJSON();
    if (again) await held;
    await route.fulfill({ json: { question: history.length && !again ? 'How does it end?' : question, options: again ? more : options } });
  });
  await page.goto(`/?projectId=${project.id}`);
  await page.getByLabel('Premise', { exact: true }).fill('A boy runs from a cat.');
  await page.getByRole('button', { name: 'Sharpen idea', exact: true }).click();
  const card = page.getByRole('group', { name: question });
  await expect(card).toBeFocused();
  const shot = async (name: string) => info.attach(name, { body: await page.screenshot({ path: info.outputPath(`${name}.png`) }), contentType: 'image/png' });
  await shot('question');

  await card.getByRole('button', { name: options[0] }).click();
  await expect(card.getByText('Copied').first()).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(options[0]);

  // The arrow keys page through the answers, and the last one offers more where the arrow was.
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(card.getByText('3 / 3')).toBeVisible();
  await expect(card.getByRole('button', { name: 'Next answer' })).toHaveCount(0);
  await card.getByRole('button', { name: 'More answers', exact: true }).click();
  await expect(card.getByText('Finding more…')).toBeVisible();
  await expect(card.getByRole('button', { name: 'Use this answer' })).toBeDisabled();
  release();
  await expect(card.getByText('4 / 5')).toBeVisible();
  await expect(card.getByRole('button', { name: more[0] })).toBeVisible();

  // The buttons stay where they are, however long the answer.
  const use = card.getByRole('button', { name: 'Use this answer' });
  const before = await use.boundingBox();
  await card.getByRole('button', { name: 'Next answer' }).click();
  expect(await use.boundingBox()).toEqual(before);

  await card.getByRole('button', { name: 'Write my own' }).click();
  await expect(card.getByLabel('Your answer')).toBeFocused();
  await page.keyboard.type('He stole its sandwich.');
  await page.keyboard.press('Enter');
  const answers = page.getByRole('region', { name: 'Idea questions' });
  await expect(answers.getByRole('button', { name: `Change: ${question}` })).toContainText('He stole its sandwich.');
  await expect(answers.getByText('1 answered')).toBeVisible();

  const second = answers.getByRole('group', { name: 'How does it end?' });
  await expect(second).toBeVisible();
  await answers.getByRole('button', { name: 'That is enough' }).click();
  await expect(second).toHaveCount(0);
  await shot('answers');
  await answers.getByRole('button', { name: 'Next question', exact: true }).click();
  await expect(second).toBeVisible();
});

test('in the deck, one card is open and an earlier one can be pulled up and changed', async ({ page, project }, info) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => localStorage.setItem('shotgraph:idea-answers', 'deck'));
  await page.route('**/ai/models?output=*', (route) => route.fulfill({
    json: { defaultId: 'engine:codex-cli', models: [{ id: 'engine:codex-cli', available: true, label: 'Test', location: 'local' }] },
  }));
  const asked = [question, 'How long has this gone on?', 'How does it end?'];
  await page.route('**/writing/next-question', (route) =>
    route.fulfill({ json: { question: asked[route.request().postDataJSON().history.length] ?? 'What else?', options } }));
  // Changing an answer has the later ones checked, which would ask a real model.
  await page.route('**/writing/review-answers', (route) => route.fulfill({ json: { reviews: [] } }));
  await page.goto(`/?projectId=${project.id}`);
  await page.getByLabel('Premise', { exact: true }).fill('A baker finds a warm loaf.');
  await page.getByRole('button', { name: 'Sharpen idea', exact: true }).click();
  const deck = page.getByRole('region', { name: 'Idea questions' });
  const shot = async (name: string) => info.attach(name, { body: await page.screenshot({ path: info.outputPath(`${name}.png`) }), contentType: 'image/png' });
  for (const text of asked.slice(0, 2)) {
    await deck.getByRole('group', { name: text }).getByRole('button', { name: 'Use this answer' }).click();
  }
  const third = deck.getByRole('group', { name: asked[2] });
  await expect(third).toBeVisible();
  await third.getByRole('button', { name: 'Next answer' }).click();
  await shot('deck');

  // The waiting card goes down with the answer it was on.
  await deck.getByRole('button', { name: `Open: ${question} ${options[0]}` }).click();
  const first = deck.getByRole('group', { name: question });
  await expect(first).toBeFocused();
  await expect(third).toBeHidden();
  await page.waitForTimeout(350);
  await shot('deck-pulled');
  await first.getByRole('button', { name: 'Put it back' }).click();
  await expect(third.getByText('2 / 3')).toBeVisible();

  await deck.getByRole('button', { name: `Open: ${question} ${options[0]}` }).click();
  await first.getByRole('button', { name: 'Change the answer' }).click();
  await first.getByRole('button', { name: 'Next answer' }).click();
  await first.getByRole('button', { name: 'Use this answer' }).click();
  await expect(deck.getByRole('button', { name: `Open: ${question} ${options[1]}` })).toBeVisible();

  // With no question waiting, the last answer is the open card at the front.
  await deck.getByRole('button', { name: 'That is enough' }).click();
  await expect(third).toHaveCount(0);
  await expect(deck.getByRole('group', { name: asked[1] }).getByRole('button', { name: 'Change the answer' })).toBeVisible();
  await expect(deck.getByRole('button', { name: 'Put it back' })).toHaveCount(0);
  await page.waitForTimeout(350);
  await shot('deck-answered');
  await page.evaluate(() => localStorage.setItem('studio_theme', 'paper-ink'));
  await page.reload();
  await expect(third).toBeVisible();
  await shot('deck-light');
});

test('in the paragraph, answers read as text and the question under it lists every answer', async ({ page, project }, info) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => localStorage.setItem('shotgraph:idea-answers', 'paragraph'));
  await page.route('**/ai/models?output=*', (route) => route.fulfill({
    json: { defaultId: 'engine:codex-cli', models: [{ id: 'engine:codex-cli', available: true, label: 'Test', location: 'local' }] },
  }));
  const asked = [question, 'How long has this gone on?', 'How does it end?'];
  const more = ['It keeps the whole street awake, night after night, until somebody comes down to ask why.', 'Nobody will say.', 'It was never lit.', 'He dreams it.'];
  await page.route('**/writing/next-question', (route) => {
    const { history, more: again } = route.request().postDataJSON();
    return route.fulfill({ json: { question: asked[again ? history.length - 1 : history.length] ?? 'What else?', options: again ? more : options } });
  });
  // Changing an answer has the later ones checked, which would ask a real model.
  await page.route('**/writing/review-answers', (route) => route.fulfill({ json: { reviews: [] } }));
  await page.goto(`/?projectId=${project.id}`);
  await page.getByLabel('Premise', { exact: true }).fill('A baker finds a warm loaf.');
  await page.getByRole('button', { name: 'Sharpen idea', exact: true }).click();
  const area = page.getByRole('region', { name: 'Idea questions' });
  const shot = async (name: string) => info.attach(name, { body: await page.screenshot({ path: info.outputPath(`${name}.png`) }), contentType: 'image/png' });
  const box = (name: string) => area.getByRole('group', { name, exact: true });
  const pick = (name: string, answer: string) => box(name).getByRole('list', { name: 'Answers' }).getByRole('button', { name: answer, exact: true });

  // Every answer is in view at once, and picking one uses it.
  for (const text of options) await expect(pick(question, text)).toBeVisible();
  await pick(question, options[0]).click();
  await expect(box(asked[1])).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(pick(asked[1], options[1])).toBeFocused();
  await box(asked[1]).getByLabel('Your answer').fill('Three winters');
  await page.keyboard.press('Enter');
  const said = area.getByRole('group', { name: 'Your answers' });
  await expect(said).toContainText('Three winters.');

  // More answers scroll inside the box, and the actions under them stay where they are.
  const third = box(asked[2]);
  await expect(third).toBeVisible();
  await third.getByRole('button', { name: 'More answers', exact: true }).click();
  await expect(pick(asked[2], more[0])).toBeInViewport();
  const list = third.getByRole('list', { name: 'Answers' });
  expect(await list.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  await list.evaluate((el) => { el.scrollTop = 0; });
  await page.waitForTimeout(250);
  await shot('paragraph');

  // A sentence opens its question; what was typed for the waiting one is kept.
  await third.getByLabel('Your answer').fill('With an empty oven');
  await said.getByRole('button', { name: `Change: ${question} ${options[0]}` }).click();
  await expect(box(question)).toBeFocused();
  await expect(third).toBeHidden();
  await expect(pick(question, options[0])).toHaveAttribute('aria-pressed', 'true');
  await shot('paragraph-change');
  await page.keyboard.press('Escape');
  await expect(third.getByLabel('Your answer')).toHaveValue('With an empty oven');
  await said.getByRole('button', { name: `Change: ${question} ${options[0]}` }).press('Enter');
  await pick(question, options[1]).click();
  await expect(said).toContainText(options[1]);
  await expect(said).not.toContainText(options[0]);

  await third.getByRole('button', { name: 'That is enough' }).click();
  await expect(third).toHaveCount(0);
  await expect(area.getByRole('button', { name: 'Next question', exact: true })).toBeVisible();
  await area.getByRole('button', { name: 'Next question', exact: true }).click();
  await expect(third).toBeVisible();

  await page.evaluate(() => localStorage.setItem('studio_theme', 'paper-ink'));
  await page.reload();
  await expect(third).toBeVisible();
  await shot('paragraph-light');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await third.scrollIntoViewIfNeeded();
  await shot('paragraph-phone');
});
