import { expect, test } from './fixtures';
import { expectProse } from './prose';

const OPENING = 'Four in the morning. Mara unlocks the bakery and finds one loaf on the counter, still warm.';
const MIDDLE = 'The next night she sets out a second loaf and waits in the dark. Small feet come down the stairs.';
const endings = ['He breaks the loaf and holds out half.', 'She hands him an apron.', 'He runs.'];
const directions = [
  { title: 'Two Loaves', story: `${OPENING}\n\n${MIDDLE}`, payoff: endings[0], angle: 'Told by sound' },
  { title: 'The Night Shift', story: 'A boy learns to bake.\n\nHe is slow.', payoff: endings[1] },
];

for (const layout of ['above', 'under'] as const) {
  test(`a story is written in three parts with the curve ${layout} the text`, async ({ page, request, project }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.addInitScript((value) => localStorage.setItem('shotgraph:story-layout', value), layout);
    await page.route('**/ai/models?output=*', (route) => route.fulfill({
      json: { defaultId: 'engine:codex-cli', models: [{ id: 'engine:codex-cli', available: true, label: 'Test', location: 'local' }] },
    }));
    const asked: { alreadyOffered: string[]; story: string }[] = [];
    await page.route('**/writing/idea-options', (route) => {
      asked.push(JSON.parse(route.request().postDataJSON().context));
      return route.fulfill({ json: { options: endings } });
    });
    const avoided: unknown[] = [];
    await page.route('**/api/ai/story-directions', (route) => {
      avoided.push(route.request().postDataJSON().avoid);
      return route.fulfill({ json: { success: true, directions } });
    });
    const saved = async () => {
      const latest = await (await request.get(`/api/projects/${project.id}`)).json();
      return (Object.values(latest.nodes) as { stage: string; title: string; artifacts: Record<string, string> }[]).filter((node) => node.stage === 'story');
    };

    await page.goto(`/?projectId=${project.id}&workspace=linear`);
    await page.getByLabel('Premise', { exact: true }).fill('A night baker finds one loaf still warm, though the ovens are cold.');
    const story = page.locator('[data-writing-editor="story"]');
    if (!(await story.isVisible())) await page.getByRole('button', { name: 'Continue to story', exact: true }).click();
    const opening = page.getByLabel(/^Opening: /);
    const middle = page.getByLabel(/^Middle: /);
    const ending = page.getByLabel(/^Ending: /);
    await opening.fill('');
    await middle.fill('');
    await expect(story).toContainText('The ending comes last.');

    // Suggested stories fill the unwritten one, and asking again asks for others.
    await story.getByRole('button', { name: 'Suggest stories' }).click();
    await story.getByRole('button', { name: 'More stories' }).click();
    await expect.poll(() => avoided.length).toBe(2);
    expect(avoided[1]).toEqual(['Two Loaves', 'The Night Shift']);
    await story.getByRole('button', { name: 'Start from Two Loaves' }).click();
    await expectProse(opening, OPENING);
    await expectProse(middle, MIDDLE);
    await expectProse(ending, endings[0]);
    await expect(page.getByLabel('Story title')).toHaveValue('Two Loaves');
    expect(await saved()).toHaveLength(1);

    // Three columns, and the curve on the right side of them.
    const curve = page.getByTestId('story-curve');
    const box = async (target: typeof opening) => (await target.boundingBox())!;
    const [first, second, third, art] = await Promise.all([opening, middle, ending, curve].map(box));
    expect(second.x).toBeGreaterThan(first.x + first.width);
    expect(third.x).toBeGreaterThan(second.x + second.width);
    if (layout === 'above') {
      expect(first.y).toBeGreaterThan(art.y + art.height);
      expect(second.y).toBeCloseTo(first.y, 0);
    } else {
      expect(first.y + first.height).toBeLessThan(art.y + art.height);
      expect(second.y + second.height).toBeLessThan(first.y + first.height);
    }

    // The ending can be changed, and clearing it brings the question back.
    await story.getByRole('button', { name: 'Change ending' }).click();
    await story.getByRole('button', { name: 'Suggest endings' }).click();
    await story.getByRole('group', { name: 'Endings' }).getByRole('button', { name: endings[2] }).click();
    await expectProse(ending, endings[2]);
    expect(asked[0].story).toContain('second loaf');
    await ending.fill('');
    await expect(ending).toBeFocused();
    await opening.click();
    await expect(story.getByRole('heading', { name: 'How does it end?' })).toBeVisible();
    await expect(curve).toHaveAttribute('aria-label', /No ending yet/);
    await story.getByRole('button', { name: 'Write my own' }).click();
    await expect(ending).toBeFocused();
    await page.keyboard.type('She lights the ovens.');

    // One empty line in the opening moves on to the middle, with the cursor.
    await opening.click();
    await page.keyboard.press('ControlOrMeta+End');
    await page.keyboard.type(' The ovens are cold.');
    await page.keyboard.press('Enter');
    await expect(opening).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(middle).toBeFocused();
    await page.keyboard.type('She waits. ');
    await expectProse(opening, `${OPENING} The ovens are cold.`);
    await expectProse(middle, /^She waits\. /);

    // The structure renames the parts and keeps the words.
    await story.getByRole('button', { name: 'Structure: three acts' }).click();
    await page.getByRole('menuitemradio', { name: 'viral hook' }).click();
    await expect(page.getByLabel('Opening: Hook')).toBeVisible();
    await expectProse(opening, `${OPENING} The ovens are cold.`);
    await expect.poll(async () => (await saved())[0].artifacts).toMatchObject({
      structure: 'viral_hook', payoff: 'She lights the ovens.', angle: 'Told by sound',
      synopsis: expect.stringMatching(/The ovens are cold\.\n\nShe waits\. /),
    });
    await page.reload();
    await expectProse(opening, `${OPENING} The ovens are cold.`);
    await expectProse(middle, /^She waits\. /);

    await page.setViewportSize({ width: 390, height: 844 });
    const [top, bottom] = await Promise.all([opening, middle].map(box));
    expect(bottom.y).toBeGreaterThan(top.y + top.height);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
}

test('a branch made from the middle edits the middle', async ({ page, request, project }) => {
  await page.goto(`/?projectId=${project.id}&workspace=linear`);
  await page.getByLabel('Premise', { exact: true }).fill('A night baker finds one loaf still warm, though the ovens are cold.');
  const middle = page.getByLabel(/^Middle: /);
  if (!(await middle.isVisible())) await page.getByRole('button', { name: 'Continue to story', exact: true }).click();
  await page.getByLabel(/^Opening: /).fill(OPENING);
  await middle.fill('She waits.');
  await middle.press('ControlOrMeta+a');
  await page.getByRole('button', { name: /alternatives/i }).first().click();
  await page.getByLabel('Alternative text').fill('She hides.');
  await page.getByRole('button', { name: 'Keep as branch' }).click();
  await page.getByLabel('New draft name').fill('Hiding');
  await page.getByRole('button', { name: 'Create branch' }).click();
  await expectProse(middle, 'She hides.');
  const latest = await (await request.get(`/api/projects/${project.id}`)).json();
  const texts = (Object.values(latest.nodes) as { stage: string; artifacts: { synopsis?: string } }[])
    .filter((node) => node.stage === 'story').map((node) => node.artifacts.synopsis);
  expect(texts.sort()).toEqual([`${OPENING}\n\nShe hides.`, `${OPENING}\n\nShe waits.`]);
});
