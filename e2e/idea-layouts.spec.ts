import { expect, test } from './fixtures';
import { expectProse } from './prose';

const question = 'Who left the loaf?';
const options = ['Her old teacher.', 'A boy upstairs.', 'The new owner.'];

for (const layout of ['poster', 'card'] as const) {
  test(`the ${layout} layout keeps answers out of the premise and sends them to the story`, async ({ page, project }) => {
    test.setTimeout(90_000);
    await page.addInitScript((value) => {
      localStorage.setItem('shotgraph:idea-layout', value);
      if (value === 'card') localStorage.setItem('shotgraph:idea-questions', 'notes');
    }, layout);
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
    await page.getByRole('button', { name: options[1], exact: true }).click();
    const answers = page.getByRole('region', { name: 'Idea questions' });
    // The poster runs with answers as prose (the default), the card with answers as notes.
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

    const sent = page.waitForRequest((request) => request.url().endsWith('/api/skills/execute'));
    await page.route('**/api/skills/execute', (route) => route.fulfill({ json: { success: true } }));
    await page.getByRole('button', { name: 'Generate the story', exact: true }).click();
    expect((await sent).postDataJSON().input.idea).toMatchObject({
      pitch: 'A baker finds a cold loaf.',
      answers: [{ question, answer: options[1] }],
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
}
