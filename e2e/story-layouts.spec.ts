import { expect, test } from './fixtures';
import { startStory } from './steps';
import { expectProse } from './prose';

const OPENING = 'Four in the morning. Mara unlocks the bakery and finds one loaf on the counter, still warm.';
const MIDDLE = 'The next night she sets out a second loaf and waits in the dark. Small feet come down the stairs.';
const endings = ['He breaks the loaf and holds out half.', 'She hands him an apron.', 'He runs.'];
const directions = [
  { title: 'Two Loaves', story: `${OPENING}\n\n${MIDDLE}`, payoff: endings[0], angle: 'Told by sound' },
  { title: 'The Night Shift', story: 'A boy learns to bake.\n\nHe is slow.', payoff: endings[1], angle: 'Told by the boy' },
  { title: 'Cold Ovens', story: 'The ovens never cool.\n\nShe counts the loaves.', payoff: endings[2], angle: 'Told backwards' },
];
const others = ['Flour', 'Salt', 'Yeast'].map((title) => ({ title, story: `${title} spills.\n\nNobody sweeps.`, payoff: 'Dawn.', angle: `About ${title.toLowerCase()}` }));
const models = { defaultId: 'engine:codex-cli', models: [{ id: 'engine:codex-cli', available: true, label: 'Test', location: 'local' }] };

for (const layout of ['above', 'under'] as const) {
  test(`a story is written in three parts with the curve ${layout} the text`, async ({ page, request, project, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const copied = () => page.evaluate(() => navigator.clipboard.readText());
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.addInitScript((value) => localStorage.setItem('shotgraph:story-layout', value), layout);
    await page.route('**/ai/models?output=*', (route) => route.fulfill({ json: models }));
    const asked: { field: string; context: { alreadyOffered: string[]; story: Record<string, string> } }[] = [];
    await page.route('**/writing/story-part', (route) => {
      const { field, context } = route.request().postDataJSON();
      asked.push({ field, context: JSON.parse(context) });
      return route.fulfill({ json: { options: field === 'payoff' ? endings : ['One.', 'Two.', 'Three.'].map((text) => `${field} ${text}`) } });
    });
    const requests: { avoid?: string[]; directive: string; current?: { story?: string } }[] = [];
    await page.route('**/api/ai/story-directions', (route) => {
      requests.push(route.request().postDataJSON());
      return route.fulfill({ json: { success: true, directions: requests.length === 1 ? directions : others } });
    });
    const saved = async () => {
      const latest = await (await request.get(`/api/projects/${project.id}`)).json();
      return (Object.values(latest.nodes) as { stage: string; title: string; artifacts: Record<string, string> }[]).filter((node) => node.stage === 'story');
    };

    await page.goto(`/?projectId=${project.id}&workspace=linear`);
    await page.getByLabel('Premise', { exact: true }).fill('A night baker finds one loaf still warm, though the ovens are cold.');
    const story = page.locator('[data-writing-editor="story"]');
    if (!(await story.isVisible())) await startStory(page);
    const opening = page.getByLabel(/^Opening: /);
    const middle = page.getByLabel(/^Middle: /);
    const ending = page.getByLabel(/^Ending: /);
    await opening.fill('');
    await middle.fill('');
    const list = story.getByRole('region', { name: 'Suggested stories' });
    const card = (title: string) => list.getByRole('button', { name: title, exact: true });

    // Three stories are there without asking, and are asked for once.
    await list.scrollIntoViewIfNeeded();
    for (const { title } of directions) await expect(card(title)).toBeVisible();
    // The list hangs from the line above the story.
    const line = (await page.locator('[data-section="story"]').boundingBox())!;
    expect((await list.boundingBox())!.y - line.y).toBeLessThanOrEqual(1);

    // A part can be suggested with nothing else written, and its suggestion shows in the part's own place.
    await story.getByRole('button', { name: 'Suggest: Setup' }).click();
    await expect(story.getByText('opening One.')).toBeVisible();
    await expect(opening).toBeHidden();
    await story.getByRole('button', { name: 'Next suggestion' }).click();
    await expect(story.getByText('2 of 3')).toBeVisible();
    await story.getByRole('button', { name: 'Use this', exact: true }).click();
    await expectProse(opening, 'opening Two.');
    await story.getByRole('button', { name: 'Undo: Setup' }).click();
    await expectProse(opening, /^How does it start\?\s*$/);

    // A few words in the middle leave the opening unwritten.
    await middle.fill('She waits.');
    await expect(story.getByText('Setup', { exact: true })).toHaveClass(/text-text-muted/);
    await expect(story.getByText('Confrontation', { exact: true })).toHaveClass(/text-text-primary/);
    await expect(story.getByRole('button', { name: 'Suggest: Resolution' })).toBeVisible();

    // Another set follows what is on the page now. The first stays a click away.
    await list.getByRole('button', { name: /^(More stories|Refresh)/ }).click();
    await expect(card('Flour')).toBeVisible();
    expect(requests).toHaveLength(2);
    expect(requests[1]).toMatchObject({ avoid: directions.map(({ title }) => title), current: { story: expect.stringContaining('She waits.') } });
    await list.getByRole('button', { name: 'Previous three stories' }).click();
    await expect(card('Two Loaves')).toBeVisible();
    await middle.fill('');
    await expect.poll(async () => (await saved())[0]?.artifacts.synopsis?.trim() ?? '').toBe('');

    // A suggested story is looked at in place before it fills the unwritten one.
    await card('Two Loaves').click();
    await expect(story.getByRole('button', { name: 'Copy: Setup' })).toHaveText(OPENING);
    // Its row opens on how it begins. The others show their titles.
    await expect(card('Two Loaves')).toContainText(OPENING);
    await expect(card(directions[1].title)).toHaveText(directions[1].title);
    await expect(opening).toBeHidden();
    await story.getByRole('button', { name: 'Copy: Resolution' }).click();
    await expect.poll(copied).toBe(endings[0]);
    await expect(story.getByText('Copied', { exact: true })).toBeVisible();
    await list.getByRole('button', { name: 'Copy story: Two Loaves' }).click();
    await expect.poll(copied).toBe(['Two Loaves', 'Told by sound', OPENING, MIDDLE, endings[0]].join('\n\n'));
    // Another set shows its own first story.
    await list.getByRole('button', { name: 'Next three stories' }).click();
    await expect(card('Flour')).toHaveAttribute('aria-pressed', 'true');
    await list.getByRole('button', { name: 'Previous three stories' }).click();
    await expect(card('Two Loaves')).toHaveAttribute('aria-pressed', 'true');
    await list.getByRole('button', { name: 'Hide' }).click();
    await expect(list).toHaveCount(0);
    await expectProse(opening, /^How does it start\?\s*$/);
    // Re-opening shows the kept stories and selects the first.
    await story.getByRole('button', { name: 'Suggest stories' }).click();
    await card('Two Loaves').click();
    await list.getByRole('button', { name: 'Select' }).click();
    await expect(list).toHaveCount(0);
    await expectProse(opening, OPENING);
    await expectProse(middle, MIDDLE);
    await expectProse(ending, endings[0]);
    await expect(page.getByLabel('Story title')).toHaveValue('Two Loaves');
    expect(await saved()).toHaveLength(1);
    await story.getByRole('button', { name: 'Suggest stories' }).click();
    await expect(card('Two Loaves')).toContainText('In your stories');
    await list.getByRole('button', { name: 'Hide' }).click();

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

    // A written part offers alternatives.
    await story.getByRole('button', { name: 'Alternatives: Resolution' }).click();
    await story.getByRole('button', { name: 'Previous suggestion' }).click();
    await story.getByRole('button', { name: 'Use this', exact: true }).click();
    await expectProse(ending, endings[2]);
    expect(asked.at(-1)).toMatchObject({ field: 'payoff', context: { story: { middle: MIDDLE } } });
    await ending.fill('');
    await expect(ending).toBeFocused();
    await expect(curve).toHaveAttribute('aria-label', /No ending yet/);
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
    // The stories stay as they are until the writer asks for ones that fit.
    await story.getByRole('button', { name: 'Suggest stories' }).click();
    await expect(card('Two Loaves')).toBeVisible();
    expect(requests).toHaveLength(2);
    await list.getByRole('button', { name: 'Refresh for a viral hook' }).click();
    await expect(card('Flour')).toBeVisible();
    expect(requests[2].directive).toContain('Structure: Viral Hook: the most striking moment comes first');
    await expect(list.getByRole('button', { name: 'More stories' })).toBeVisible();
    await expectProse(opening, `${OPENING} The ovens are cold.`);
    await expect.poll(async () => (await saved())[0].artifacts).toMatchObject({
      structure: 'viral_hook', payoff: 'She lights the ovens.', angle: 'Told by sound',
      synopsis: expect.stringMatching(/The ovens are cold\.\n\nShe waits\. /),
    });
    await page.reload();
    await expectProse(opening, `${OPENING} The ovens are cold.`);
    await expectProse(middle, /^She waits\. /);
    // Reloading a written story keeps the box closed until asked.
    await expect(list).toHaveCount(0);
    await story.getByRole('button', { name: 'Suggest stories' }).click();
    await expect(card('Flour')).toBeVisible();
    expect(requests).toHaveLength(3);
    await list.getByRole('button', { name: 'Hide' }).click();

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
  if (!(await middle.isVisible())) await startStory(page);
  await page.getByLabel(/^Opening: /).fill(OPENING);
  await middle.fill('She waits.');
  await middle.press('ControlOrMeta+a');
  await page.getByRole('button', { name: /alternatives$/i }).first().click();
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

test('suggested stories stay closed on a written story and open without hiding an empty one', async ({ page, request, project }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.route('**/ai/models?output=*', (route) => route.fulfill({ json: models }));
  let requests = 0;
  let release: (() => void) | undefined;
  await page.route('**/api/ai/story-directions', async (route) => {
    requests += 1;
    if (requests === 1) await new Promise<void>((resolve) => { release = resolve; });
    await route.fulfill({ json: { success: true, directions } });
  });

  await page.goto(`/?projectId=${project.id}&workspace=linear`);
  await page.getByLabel('Premise', { exact: true }).fill('A night baker finds one loaf still warm, though the ovens are cold.');
  const story = page.locator('[data-writing-editor="story"]');
  if (!(await story.isVisible())) await startStory(page);
  const opening = page.getByLabel(/^Opening: /);
  const middle = page.getByLabel(/^Middle: /);
  const list = story.getByRole('region', { name: 'Suggested stories' });

  // Empty story: box is open, first story is expanded when it arrives, while the writer's fields stay visible and typeable.
  await opening.fill('The baker wakes.');
  await expect(list).toBeVisible();
  await expect.poll(() => Boolean(release)).toBe(true);
  release!();
  const first = list.getByRole('button', { name: directions[0].title, exact: true });
  await expect(first).toHaveAttribute('aria-expanded', 'true');
  await expect(first).toHaveAttribute('aria-pressed', 'false');
  await expectProse(opening, 'The baker wakes.');
  await middle.fill('She checks the ovens.');
  await expect(list).toBeVisible();

  // Reload on a written story: box is closed and no request is made until asked.
  await expect.poll(async () => {
    const latest = await (await request.get(`/api/projects/${project.id}`)).json();
    return Object.values(latest.nodes).some((node: any) => node.stage === 'story' && node.artifacts?.synopsis?.includes('She checks the ovens.'));
  }).toBe(true);
  // Without the kept set, only an ask can bring stories back.
  await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('shotgraph:story-suggestions:')).forEach((key) => localStorage.removeItem(key)));
  await page.reload();
  await expectProse(opening, 'The baker wakes.');
  await expect(list).toHaveCount(0);
  expect(requests).toBe(1);

  // Opening via "Suggest stories" shows loading, then expands and previews the first story.
  release = undefined;
  let holdSecond: (() => void) | undefined;
  await page.unroute('**/api/ai/story-directions');
  await page.route('**/api/ai/story-directions', async (route) => {
    requests += 1;
    await new Promise<void>((resolve) => { holdSecond = resolve; });
    await route.fulfill({ json: { success: true, directions: others } });
  });
  await story.getByRole('button', { name: 'Suggest stories' }).click();
  await expect(list.getByRole('button', { name: /Writing three/ })).toBeVisible();
  await expect.poll(() => Boolean(holdSecond)).toBe(true);
  holdSecond!();
  const flour = list.getByRole('button', { name: 'Flour', exact: true });
  await expect(flour).toHaveAttribute('aria-expanded', 'true');
  await expect(flour).toHaveAttribute('aria-pressed', 'true');
  await expect(opening).toBeHidden();

  // Hide brings the writer's text back and closes the box; opening again reuses kept stories without a new request.
  await list.getByRole('button', { name: 'Hide' }).click();
  await expect(list).toHaveCount(0);
  await expectProse(opening, 'The baker wakes.');
  await story.getByRole('button', { name: 'Suggest stories' }).click();
  await expect(flour).toHaveAttribute('aria-expanded', 'true');
  await expect(flour).toHaveAttribute('aria-pressed', 'true');
  expect(requests).toBe(2);
});

test('a suggested story opens beside a started one', async ({ page, request, project }) => {
  await page.route('**/ai/models?output=*', (route) => route.fulfill({ json: models }));
  await page.route('**/api/ai/story-directions', (route) => route.fulfill({ json: { success: true, directions } }));
  await page.goto(`/?projectId=${project.id}&workspace=linear`);
  await page.getByLabel('Premise', { exact: true }).fill('A night baker finds one loaf still warm, though the ovens are cold.');
  const opening = page.getByLabel(/^Opening: /);
  if (!(await opening.isVisible())) await startStory(page);
  await opening.fill('Mara waits.');
  await page.getByLabel(/^Middle: /).fill('');
  await page.getByRole('region', { name: 'Suggested stories' }).getByRole('button', { name: 'Two Loaves', exact: true }).click();
  await page.getByRole('button', { name: 'Select', exact: true }).click();
  await page.getByRole('button', { name: /^Add as a copy/ }).click();
  await expectProse(opening, OPENING);
  const latest = await (await request.get(`/api/projects/${project.id}`)).json();
  const texts = (Object.values(latest.nodes) as { stage: string; artifacts: { synopsis?: string } }[])
    .filter((node) => node.stage === 'story').map((node) => node.artifacts.synopsis?.trim());
  expect(texts.sort()).toEqual([`${OPENING}\n\n${MIDDLE}`, 'Mara waits.']);
  await page.getByRole('button', { name: 'Go back' }).click();
  await expectProse(opening, 'Mara waits.');
});

test('a suggested story takes the place of a started one, and can be undone', async ({ page, request, project }) => {
  await page.route('**/ai/models?output=*', (route) => route.fulfill({ json: models }));
  await page.route('**/api/ai/story-directions', (route) => route.fulfill({ json: { success: true, directions } }));
  await page.goto(`/?projectId=${project.id}&workspace=linear`);
  await page.getByLabel('Premise', { exact: true }).fill('A night baker finds one loaf still warm, though the ovens are cold.');
  const opening = page.getByLabel(/^Opening: /);
  const ending = page.getByLabel(/^Ending: /);
  if (!(await opening.isVisible())) await startStory(page);
  await opening.fill('Mara waits.');
  await page.getByLabel(/^Middle: /).fill('');
  await ending.fill('');
  const title = await page.getByLabel('Story title').inputValue();
  await page.getByRole('region', { name: 'Suggested stories' }).getByRole('button', { name: 'Two Loaves', exact: true }).click();
  await page.getByRole('button', { name: 'Select', exact: true }).click();
  await page.getByRole('button', { name: /^Update current story/ }).click();
  await expectProse(opening, OPENING);
  await expectProse(ending, endings[0]);
  const stories = async () => {
    const latest = await (await request.get(`/api/projects/${project.id}`)).json();
    return (Object.values(latest.nodes) as { stage: string }[]).filter((node) => node.stage === 'story');
  };
  expect(await stories()).toHaveLength(1);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expectProse(opening, 'Mara waits.');
  await expectProse(ending, /^How does it end\?\s*$/);
  await expect(page.getByLabel('Story title')).toHaveValue(title);
});

test('a changed idea is a quiet button on the story', async ({ page, project }) => {
  await page.route('**/ai/models?output=*', (route) => route.fulfill({ json: models }));
  await page.goto(`/?projectId=${project.id}&workspace=linear`);
  const premise = page.getByLabel('Premise', { exact: true });
  await premise.fill('A night baker finds one loaf still warm, though the ovens are cold.');
  const opening = page.getByLabel(/^Opening: /);
  if (!(await opening.isVisible())) await startStory(page);
  await opening.fill('Mara waits.');
  const changed = page.locator('[data-writing-editor="story"]').getByRole('button', { name: 'Idea changed' });
  await page.waitForTimeout(2500);
  await premise.fill('A night baker finds one loaf still warm, and a child asleep by the oven.');
  await changed.click();
  await expect(page.getByRole('dialog')).toContainText('Changed since this story was written');
  await page.getByRole('button', { name: 'Keep story' }).click();
  await expect(changed).toHaveCount(0);
});

test('text put back while its last change is still being saved stays as the writer left it', async ({ page, request, project }) => {
  await page.route('**/ai/models?output=*', (route) => route.fulfill({ json: models }));
  await page.goto(`/?projectId=${project.id}&workspace=linear`);
  await page.getByLabel('Premise', { exact: true }).fill('A night baker finds one loaf still warm, though the ovens are cold.');
  const opening = page.getByLabel(/^Opening: /);
  if (!(await opening.isVisible())) await startStory(page);
  await page.getByLabel(/^Middle: /).fill('');
  await opening.fill('Mara waits.');
  const stored = async () => {
    const latest = await (await request.get(`/api/projects/${project.id}`)).json();
    return (Object.values(latest.nodes) as { stage: string; artifacts: { synopsis?: string } }[]).find((node) => node.stage === 'story')?.artifacts.synopsis?.trim();
  };
  await expect.poll(stored).toBe('Mara waits.');
  await page.waitForTimeout(1000);

  // The server has the change, but the page has not heard back yet.
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/api/projects/*/nodes/*', async (route) => {
    if (!route.request().postData()?.includes('Mara runs.')) return route.continue();
    const response = await route.fetch();
    await held;
    await route.fulfill({ response });
  });
  await opening.fill('Mara runs.');
  await expect.poll(stored).toBe('Mara runs.');
  await opening.fill('Mara waits.');
  release();
  await page.waitForTimeout(500);
  await expectProse(opening, 'Mara waits.');
  await expect.poll(stored).toBe('Mara waits.');
});
