import { expectProse } from './prose';
import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from './fixtures';
import { startScript, startStory, writeStory } from './steps';

/** Long enough to open Script. */
const SYNOPSIS =
  'Arthur waits at the station with a stolen letter. The last train arrives empty. He boards, finds his younger self inside, and hands the letter back before dawn.';

test('quick create opens Write, autosaves Idea/Story/Script, and persists across Canvas round-trip', async ({
  page,
  request,
  ports,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });

  // Stub monitoring & AI endpoints so the test never depends on external services or LLMs.
  await page.route('**/api/monitoring', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, services: [] }),
    });
  });

  await page.route('**/ai/models?output=*', (route) =>
    route.fulfill({
      json: {
        defaultId: 'codex-cli',
        models: [{ id: 'codex-cli', available: true, label: 'Test', location: 'local' }],
      },
    }),
  );
  const captureDir = process.env.WRITE_CAPTURE;
  const captureStage = async (name: string) => {
    if (!captureDir) return;
    fs.mkdirSync(captureDir, { recursive: true });
    await page.screenshot({ path: path.join(captureDir, `${name}.png`), fullPage: true });
  };

  await page.route('**/api/skills/execute', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, result: {} }),
    });
  });

  await page.route('**/api/projects/*/ai/writing-partner', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        reply: 'Try raising the personal stakes in the opening scene.',
        suggestion: {
          title: 'Opening image',
          targetField: 'notes',
          previewText: 'She checks the locked drawer before leaving.',
        },
      }),
    });
  });

  const uniqueTitle = `Write Workspace ${Date.now()}`;

  // 1. Real quick create from NewProjectWizard -> opens Write directly
  await page.goto('/projects/new');
  await page.getByLabel('Idea', { exact: true }).fill('A watchmaker discovers a clock that runs backward.');
  await page.getByLabel('Project name', { exact: true }).fill(uniqueTitle);

  const createResponsePromise = page.waitForResponse(
    (res) => res.url().endsWith('/api/projects/create') && res.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Start Writing', exact: true }).click();
  const createResponse = await createResponsePromise;
  expect(createResponse.ok()).toBeTruthy();
  const createdBody = await createResponse.json();
  const projectId = createdBody.project.id as string;
  expect(projectId).toBeTruthy();

  // Verify Write workspace is open with active underline tab
  await expect(page.getByRole('button', { name: 'Linear', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );

  // Suggestions use the latest draft and only change a field after explicit selection.
  const choices = ['The watch stops at midnight.', 'The watch runs backwards.', 'Time stands still.'];
  await page.route('**/writing/story-part', (route) => route.fulfill({ json: { options: choices } }));
  const questions = [
    'What changes first?',
    'What does the watchmaker see?',
    'Who notices?',
    'What is at stake?',
  ];
  const requests: Array<{
    premise: string;
    history: Array<{ answer?: string; skipped?: boolean }>;
    more: boolean;
  }> = [];
  await page.route('**/writing/next-question', (route) => {
    const body = route.request().postDataJSON();
    requests.push(body);
    const index = body.history.length - (body.more ? 1 : 0);
    return route.fulfill({
      json: {
        question: questions[index],
        options: body.more
          ? ['The gears melt.', 'The glass cracks.', 'The case opens.']
          : index === 0
            ? choices
            : ['Option A ' + index, 'Option B ' + index, 'Option C ' + index],
      },
    });
  });
  const premise = page.getByLabel('Premise', { exact: true });
  const original = await premise.innerText();
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
  await expect(
    page.getByRole('button', { name: /Ask questions|Explore possibilities|logline/i }),
  ).toHaveCount(0);
  await click('Sharpen idea');
  await expect(page.getByText(questions[0])).toBeVisible();
  // One answer at a time; past the last one, more can be asked for, and the first of those is shown.
  await click('Next answer');
  await click('Next answer');
  await click('More answers');
  await expect(page.getByRole('button', { name: 'The gears melt.' })).toBeVisible();
  await click('Previous answer');
  await click('Previous answer');
  const answers = page.getByRole('region', { name: 'Idea questions' });
  const said = (question: string) => answers.getByRole('button', { name: 'Change: ' + question });
  await expect(answers.getByRole('button', { name: choices[1] })).toBeVisible();
  await click('Use this answer');
  await expect(said(questions[0])).toContainText(choices[1]);
  await expectProse(premise, original);
  await expect(page.getByText(questions[1])).toBeVisible();
  await click('Write my own');
  await page.getByLabel('Your answer').fill('The hands disappear.');
  await click('Use my answer');
  await expect(page.getByText(questions[2])).toBeVisible();
  // A deleted question can be brought back. Once deleted it is not asked again.
  await click('Delete: ' + questions[2]);
  const asked = answers.getByRole('heading', { name: questions[2] });
  await expect(asked).toHaveCount(0);
  await page.locator('[data-sonner-toast]').getByRole('button', { name: 'Undo' }).click();
  await expect(asked).toBeVisible();
  await click('Delete: ' + questions[2]);
  await click('Next question');
  await expect(page.getByText(questions[3])).toBeVisible();
  expect(requests.at(-1)?.premise).toBe(original);
  expect(requests.at(-1)?.history[1].answer).toBe('The hands disappear.');
  expect(requests.at(-1)?.history[2].skipped).toBe(true);

  // Changing an earlier answer opens it in place and checks the later ones.
  const replacement = 'The gears fall silent.';
  await page.route('**/writing/review-answers', (route) =>
    route.fulfill({
      json: { reviews: [{ index: 1, status: 'revise', reason: 'The clock has stopped.', suggestion: replacement }] },
    }),
  );
  await said(questions[0]).click();
  const editing = answers.getByRole('group', { name: questions[0] });
  await expect(editing.getByRole('button', { name: choices[1] })).toBeVisible();
  await editing.getByRole('button', { name: 'Previous answer' }).click();
  await editing.getByRole('button', { name: 'Use this answer' }).click();
  await expect(said(questions[0])).toContainText(choices[0]);
  await expect(answers).toContainText('The clock has stopped.');
  await expect(answers).toContainText(replacement);
  await click('Use revision');
  await expect(said(questions[1])).toContainText(replacement);
  await expect(answers).not.toContainText('The clock has stopped.');

  // Editing the premise asks about the answers, and undoing the edit takes the question back.
  const notice = page.getByText('You changed the premise. Do these answers still fit?');
  await premise.fill(original + ' It ticks louder at night.');
  await expect(notice).toBeVisible();
  await premise.fill(original);
  await expect(notice).toHaveCount(0);
  await premise.fill(original + ' It ticks louder at night.');
  await click('Yes, keep them');
  await expect(notice).toHaveCount(0);
  await page.getByRole('button', { name: 'Add context' }).click();
  await page.getByLabel('Additional context', { exact: true }).fill('Ticking motif; warm tungsten workshop.');

  // Wait for 750ms debounce autosave to complete
  await page.waitForTimeout(1200);
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();

  // Exercise mocked Writing Partner Insert + Dismiss on Idea
  await page.getByRole('button', { name: 'Ask AI', exact: true }).click();
  await page.getByLabel('Ask anything', { exact: true }).fill('Suggest an opening image for notes.');
  await page.getByRole('button', { name: 'Send to writing partner', exact: true }).click();
  await expect(page.getByText('She checks the locked drawer before leaving.')).toBeVisible();
  await page.getByRole('button', { name: 'Insert', exact: true }).click();
  await expect(page.getByText('Inserted', { exact: true })).toBeVisible();
  await expectProse(page.getByLabel('Additional context', { exact: true }), /She checks the locked drawer before leaving\./);

  await page.getByLabel('Ask anything', { exact: true }).fill('Give another note option.');
  await page.getByRole('button', { name: 'Send to writing partner', exact: true }).click();
  await page.getByRole('button', { name: 'Dismiss', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Dismiss', exact: true })).toHaveCount(0);
  // An open partner never covers the way on.
  const partner = await page.getByRole('complementary', { name: 'Writing partner' }).boundingBox();
  const wayOn = await page.getByRole('button', { name: 'Skip to the story', exact: true }).boundingBox();
  expect(partner!.y + partner!.height).toBeLessThanOrEqual(wayOn!.y);
  await click('Collapse writing partner');

  await captureStage('01-idea');

  // 3. Switch to Story, write a synopsis, and autosave
  await startStory(page);
  await page.getByLabel(/^Opening: /).fill(SYNOPSIS);
  await page.getByLabel(/^Middle: /).fill('Each night the shadow gets harder to leave.');
  await page.getByRole('button', { name: /^Suggest: / }).last().click();
  await page.getByRole('button', { name: 'Previous suggestion' }).click();
  await click('Use this');
  await expectProse(page.getByLabel(/^Ending: /), choices[2]);

  await page.waitForTimeout(1200);
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
  await captureStage('02-story');

  // 4. Switch to Script, add first scene, edit slugline & action, and autosave
  await startScript(page);
  await page.getByLabel('Scene heading', { exact: true }).fill('INT. WATCH WORKSHOP - NIGHT');
  await page
    .getByLabel('Action line 1', { exact: true })
    .fill('Brass gears spin counter-clockwise under a single desk lamp.');

  await page.waitForTimeout(1200);
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
  await captureStage('03-script');

  // 5. Return to Canvas and reopen Write
  await page.getByRole('button', { name: 'Nodes', exact: true }).click();
  await expect(page.locator('header.studio-header')).toBeVisible();

  await page.locator('header.studio-header').getByRole('button', { name: 'Linear', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Linear', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );

  await expect(said(questions[0])).toContainText(choices[0]);
  await expect(page.getByText(questions[3])).toBeVisible();
  // 6. Assert persistence via server API after delay (catches late autosave overwrites)
  await page.waitForTimeout(1200);
  const persistedRes = await request.get(
    `http://127.0.0.1:${ports.api}/api/projects/${encodeURIComponent(projectId)}`,
  );
  expect(persistedRes.ok()).toBeTruthy();
  const persisted = await persistedRes.json();

  expect(persisted.name).toBe(uniqueTitle);
  const nodes = Object.values(persisted.nodes) as Array<any>;
  const ideaNode = nodes.find((n) => n.stage === 'ideation');
  const storyNode = nodes.find((n) => n.stage === 'story');
  const scriptNode = nodes.find((n) => n.stage === 'script');

  expect(ideaNode?.artifacts?.ideaTurns).toHaveLength(4);
  expect(ideaNode?.artifacts?.ideaTurns[0].options).toHaveLength(6);
  expect(ideaNode?.artifacts?.ideaTurns[0].answer).toBe(choices[0]);
  expect(ideaNode?.artifacts?.ideaTurns[1].answer).toBe(replacement);
  expect(ideaNode?.artifacts?.ideaTurns[1].previousAnswers).toContain('The hands disappear.');
  expect(nodes.filter((n) => n.stage === 'story')).toHaveLength(1);
  expect(ideaNode?.artifacts?.ideaTurns[2].skipped).toBe(true);
  expect(ideaNode?.artifacts?.pitch).toBe(original + ' It ticks louder at night.');
  expect(ideaNode?.artifacts).not.toHaveProperty('logLine');
  expect(ideaNode?.artifacts?.notes).toContain('Ticking motif; warm tungsten workshop.');
  expect(ideaNode?.artifacts?.notes).toContain('She checks the locked drawer before leaving.');
  expect(storyNode?.artifacts?.payoff).toBe(choices[2]);
  expect(storyNode?.artifacts?.synopsis).toContain(SYNOPSIS);
  expect(scriptNode?.artifacts?.scenes?.[0]?.slugline).toContain('WATCH WORKSHOP');
  expect(scriptNode?.artifacts?.scenes?.[0]?.elements?.[0]?.description).toContain('Brass gears');
});

test('in-place selection toolbar, keyboard dismissal, formatting autosave, Ask AI prefill, and stage action popovers', async ({
  page,
  request,
  ports,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });

  await page.route('**/api/monitoring', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, services: [] }),
    });
  });

  let partnerCalled = false;
  await page.route('**/api/projects/*/ai/writing-partner', async (route) => {
    partnerCalled = true;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, reply: 'Stubbed reply' }),
    });
  });

  const uniqueTitle = `Distraction Free ${Date.now()}`;
  await page.goto('/projects/new');
  await page.getByLabel('Idea', { exact: true }).fill('A cartographer maps a vanishing island.');
  await page.getByLabel('Project name', { exact: true }).fill(uniqueTitle);

  const createResponsePromise = page.waitForResponse(
    (res) => res.url().endsWith('/api/projects/create') && res.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Start Writing', exact: true }).click();
  const createResponse = await createResponsePromise;
  expect(createResponse.ok()).toBeTruthy();
  const { project } = await createResponse.json();
  const projectId = project.id as string;

  // 1. Select text via keyboard (Shift+ArrowLeft) in Idea Premise -> toolbar appears, Escape dismisses
  const premise = page.getByLabel('Premise', { exact: true });
  await premise.click();
  await premise.press('ControlOrMeta+a');
  await premise.press('ArrowRight');
  for (let i = 0; i < 7; i += 1) {
    await page.keyboard.press('Shift+ArrowLeft');
  }
  const toolbar = page.getByRole('toolbar', { name: 'Selection actions' });
  await expect(toolbar).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(toolbar).toBeHidden();

  // 2. Collapse selection to the end, re-select 7 chars via keyboard, apply Bold formatting, and verify autosave persists
  await premise.press('ControlOrMeta+a');
  await premise.press('ArrowRight');
  for (let i = 0; i < 7; i += 1) {
    await page.keyboard.press('Shift+ArrowLeft');
  }
  await expect(toolbar).toBeVisible();
  await toolbar.getByRole('button', { name: 'Bold', exact: true }).click();
  await expect(premise.locator('.md-strong')).toHaveText('island.');
  await expect(premise).not.toContainText('*');

  await page.waitForTimeout(1200);
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();

  const persistedRes = await request.get(
    `http://127.0.0.1:${ports.api}/api/projects/${encodeURIComponent(projectId)}`,
  );
  expect(persistedRes.ok()).toBeTruthy();
  const persisted = await persistedRes.json();
  const ideaNode = (Object.values(persisted.nodes) as Array<any>).find((n) => n.stage === 'ideation');
  expect(ideaNode?.artifacts?.pitch).toContain('**island.**');

  // 3. Ask AI opens Writing Partner composer prefilled with selected passage and focused without sending
  await premise.click();
  await premise.press('ControlOrMeta+a');
  await premise.press('ArrowRight');
  for (let i = 0; i < 11; i += 1) {
    await page.keyboard.press('Shift+ArrowLeft');
  }
  await expect(toolbar).toBeVisible();
  await toolbar.getByRole('button', { name: 'Ask AI', exact: true }).click();

  const composer = page.getByLabel('Ask anything', { exact: true });
  await expect(composer).toBeFocused();
  await expect(composer).toHaveValue(/\*\*island\.\*\*/);
  expect(partnerCalled).toBe(false);

  // Collapse partner before testing stage action popovers
  await page.getByRole('button', { name: 'Collapse writing partner', exact: true }).click();

  // 4. The brief is edited in place
  const ideaBrief = page.getByRole('group', { name: 'Creative brief', exact: true });
  const setBrief = async (group: typeof ideaBrief, field: string, text: string) => {
    await group.getByRole('button', { name: new RegExp(`^${field}: `) }).click();
    await group.getByRole('textbox', { name: field, exact: true }).fill(text);
    await page.keyboard.press('Enter');
    await expect(group.getByRole('textbox', { name: field, exact: true })).toHaveCount(0);
  };
  await expect(ideaBrief.getByText('Aspect Ratio')).toHaveCount(0);
  await setBrief(ideaBrief, 'Genre', 'Mystery');
  await setBrief(ideaBrief, 'Runtime', '90');
  await expect(ideaBrief).toContainText('90-second');
  await expect(ideaBrief).toContainText('mystery');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('#write-idea-payoff')).toHaveCount(0);
  await expect(page.locator('#write-idea-format-notes')).toHaveCount(0);

  // Drafting the screenplay requires a synopsis
  await premise.fill('A cartographer maps an island that vanishes every night.');
  await startStory(page);
  const draftScript = page.getByRole('button', { name: 'Generate the script', exact: true });
  await expect(page.getByLabel(/^Opening: /)).toBeVisible();
  await expect(draftScript).toHaveCount(0);
  await page.getByRole('button', { name: 'Write the story first', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Write how the story starts.');
  await writeStory(page, SYNOPSIS);
  await expect(page.getByRole('alert')).toHaveCount(0);

  const story = page.locator('[data-writing-editor="story"]');
  await expect(story).toContainText('Told in three acts. Same brief as the idea.');
  await story.getByRole('button', { name: 'Structure: three acts' }).click();
  await page.getByRole('menuitemradio', { name: 'slow burn' }).click();
  await story.getByRole('button', { name: 'Change for this story', exact: true }).click();
  const storyBrief = page.getByRole('group', { name: 'Story brief', exact: true });
  await expect(storyBrief).toContainText('mystery');
  await setBrief(storyBrief, 'Genre', 'Comedy');
  await story.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(story).toContainText('Same brief as the idea, except for comedy.');
  // The text and the brief were saved together, as one story.
  await expect(page.getByRole('group', { name: 'Story variants' }).getByRole('button', { name: /^Switch to story / })).toHaveCount(1);
  await expect(ideaBrief).toContainText('mystery');
  await setBrief(ideaBrief, 'Genre', 'Adventure');
  await expect(ideaBrief).toContainText('adventure');
  await story.getByRole('button', { name: 'comedy', exact: true }).click();
  await expect(story.getByRole('button', { name: 'Reset to adventure', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(story.getByRole('button', { name: 'Structure: a slow burn' })).toBeVisible();
  await expectProse(page.getByLabel(/^Opening: /), SYNOPSIS);

  // Writing the script from scratch opens it on its first scene
  await startScript(page);
  await expect(page.getByLabel('Scene heading', { exact: true })).toBeVisible();
});

test('one document branches a passage, compares, previews and activates without rewriting the original', async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
  await page.route('**/api/monitoring', (r) => r.fulfill({ json: { services: [] } }));
  await page.route('**/ai/models?output=*', (route) =>
    route.fulfill({
      json: {
        defaultId: 'codex-cli',
        models: [{ id: 'codex-cli', available: true, label: 'Test', location: 'local' }],
      },
    }),
  );
  const branchQuestion = 'What is Arthur leaving behind?';
  await page.route('**/writing/next-question', (r) =>
    r.fulfill({
      json: {
        question: branchQuestion,
        options: ['A letter.', 'A coat.', 'A photograph.'],
      },
    }),
  );
  await page.route('**/writing/alternatives', (r) =>
    r.fulfill({ json: { alternatives: ['At midnight', 'Before sunrise', 'After dark'] } }),
  );
  await page.goto('/projects/new');
  await page.getByLabel('Idea', { exact: true }).fill('Arthur boards the last train home with a stolen letter.');
  await page.getByLabel('Project name', { exact: true }).fill(`Writing branches ${Date.now()} ${test.info().parallelIndex}`);
  const created = page.waitForResponse((r) => r.url().endsWith('/api/projects/create'));
  await click('Start Writing');
  const { project } = await (await created).json();
  const snapshot = async () => (await request.get('/api/projects/' + project.id)).json();
  const premise = page.getByLabel('Premise', { exact: true });
  await expectProse(premise, 'Arthur boards the last train home with a stolen letter.');
  await startStory(page);
  await writeStory(page, SYNOPSIS);
  await expect.poll(async () => (await snapshot()).activeStoryId).toBeTruthy();
  await startScript(page);
  await page.getByLabel('Scene heading').fill('EXT. PLATFORM - NIGHT');
  await page.getByLabel('Action line 1').fill('He waits.');
  await expect
    .poll(async () => {
      const p = await snapshot();
      return p.nodes[p.activeScriptId]?.artifacts.scenes?.length;
    })
    .toBe(1);
  const before = await snapshot();
  await premise.scrollIntoViewIfNeeded();
  await premise.selectText();
  await click('Explore alternatives');
  await click('Suggest');
  await click('Option 2');
  await click('Keep as branch');
  await page.getByLabel('New draft name').fill('Dawn');
  await click('Create branch');
  await expectProse(premise, 'Before sunrise');
  const stories = page.getByRole('group', { name: 'Story variants' });
  const scripts = page.getByRole('group', { name: 'Screenplay variants' });
  await expect(page.getByRole('button', { name: 'Switch draft' })).toHaveCount(0);
  // A section lists its versions once its content is reached.
  const sections = page.getByRole('complementary', { name: 'Writing sections' });
  await sections.getByRole('button', { name: 'Script', exact: true }).click();
  await expect(scripts.getByRole('button').first()).toHaveText('New screenplay');
  await sections.getByRole('button', { name: 'Story', exact: true }).click();
  await expect(stories.getByRole('button').first()).toHaveText('New story');
  // The new branch is in use at once, and the first story keeps its own idea.
  await expect(stories.getByRole('button', { name: 'Switch to story Dawn' })).toHaveAttribute('aria-pressed', 'true');
  const active = await snapshot();
  expect(active.activeScriptId).not.toBe(before.activeScriptId);
  expect(active.nodes[before.activeStoryId].artifacts.writingIdea.pitch).toBe('Arthur boards the last train home with a stolen letter.');
  const reminder = sections.getByRole('button', { name: 'Idea updated', exact: true });
  await reminder.click();
  await expect(page.getByText('Idea updated · Your story is unchanged')).toBeVisible();
  await click('Preview AI review prompt');
  await expect(page.getByLabel('Ask anything', { exact: true })).toHaveValue(/Review the story/);
  await click('Collapse writing partner');
  await reminder.click();
  await click('Keep as-is');
  await expect(reminder).toHaveCount(0);
  await expectProse(premise, 'Before sunrise');
  await click('Sharpen idea');
  await expect(page.getByText(branchQuestion)).toBeVisible();
  await expect
    .poll(async () =>
      Object.values((await snapshot()).nodes).some(
        (node: any) => node.stage === 'ideation' && node.artifacts.ideaTurns?.[0]?.question === branchQuestion,
      ),
    )
    .toBe(true);
  await page.getByLabel('Action line 1').fill('He runs.');
  await click('Switch to story Story 1');
  await expect(page.getByText(branchQuestion)).toHaveCount(0);
  await expectProse(premise, 'Arthur boards the last train home with a stolen letter.');
  await expect(page.getByLabel('Action line 1')).toHaveValue('He waits.');
  await click('Switch to story Dawn');
  await sections.getByRole('button', { name: 'Script', exact: true }).click();
  await expect(scripts.getByRole('button', { name: 'Switch to screenplay Dawn' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await sections.getByRole('button', { name: 'Story', exact: true }).click();
  const back = await snapshot();
  expect(back.activeScriptId).toBe(active.activeScriptId);
  expect(back.nodes[before.activeScriptId].artifacts.scenes[0].elements[0].description).toBe('He waits.');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Linear', exact: true })).toHaveAttribute('aria-current', 'page');
  await expectProse(premise, 'Before sunrise');
  await expect(page.getByText(branchQuestion)).toBeVisible();
  await expect(page.getByRole('button', { name: /A letter/ })).toBeVisible();
  await expect(page.getByLabel('Action line 1')).toHaveValue('He runs.');
  await sections.getByRole('button', { name: 'Script', exact: true }).click();
  await click('New screenplay');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(scripts.getByRole('button', { name: 'Switch to screenplay Script 2' })).toHaveAttribute('aria-pressed', 'true');
  // A new script starts on its own empty page, with both ways to fill it.
  const emptyScript = page.locator('[data-writing-editor="script"]');
  await expect(emptyScript.getByRole('button', { name: 'Generate the script', exact: true })).toBeInViewport();
  await expect(emptyScript.getByRole('button', { name: 'Add scene', exact: true })).toBeVisible();
  await click('Actions for Script 2');
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  await page.getByLabel('Rename Script 2').fill('Silent version');
  await page.keyboard.press('Enter');
  await expect(scripts.getByRole('button', { name: 'Switch to screenplay Silent version' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await sections.getByRole('button', { name: 'Story', exact: true }).click();
  await click('Switch to story Story 1');
  await expect(scripts.getByText('Silent version')).toHaveCount(0);
  await expect(page.getByLabel('Action line 1')).toHaveValue('He waits.');
  await click('Switch to story Dawn');
  await sections.getByRole('button', { name: 'Script', exact: true }).click();
  await expect(scripts.getByRole('button', { name: 'Switch to screenplay Silent version' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await sections.getByRole('button', { name: 'Story', exact: true }).click();
  await click('New story');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(scripts).toHaveCount(0);
  // This idea's premise is too short to write a story from.
  await expect(page.getByRole('button', { name: 'Choose the story', exact: true })).toHaveCount(0);
  await expect(page.getByText('2 of 8 words in the premise')).toBeVisible();
  await click('Actions for Story 3');
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  await page.getByLabel('Rename Story 3').fill('The warning');
  await page.keyboard.press('Enter');
  if (process.env.WRITE_CAPTURE) {
    await page.setViewportSize({ width: 1053, height: 768 });
    await stories.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.screenshot({ path: path.join(process.env.WRITE_CAPTURE, '04-stories.png') });
  }
  await expect(stories.getByRole('button', { name: 'Switch to story The warning' })).toHaveAttribute('aria-pressed', 'true');
  await click('Switch to story Dawn');
  await sections.getByRole('button', { name: 'Script', exact: true }).click();
  await click('Switch to screenplay Dawn');
  await expect(page.getByLabel('Action line 1')).toHaveValue('He runs.');
  expect((await snapshot()).activeScriptId).toBe(active.activeScriptId);
  await sections.getByRole('button', { name: 'Story', exact: true }).click();
  // A screenplay is called Dawn too, and its list may still be closing.
  await stories.getByRole('button', { name: 'Actions for Dawn', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Duplicate' }).click();
  await expect(stories.getByRole('button', { name: 'Switch to story Dawn copy' })).toHaveAttribute('aria-pressed', 'true');
  await stories.getByRole('button', { name: 'Actions for Dawn copy', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  await page.getByLabel('Rename Dawn copy').fill('Alternate ending');
  await page.keyboard.press('Enter');
  await expect(stories.getByRole('button', { name: 'Switch to story Alternate ending' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  // The copy's brief is changed on the page, and only there.
  await click('Change for this story');
  const storyBrief = page.getByRole('group', { name: 'Story brief', exact: true });
  for (const [field, text] of [['Genre', 'Noir'], ['Runtime', '80']]) {
    await storyBrief.getByRole('button', { name: new RegExp(`^${field}: `) }).click();
    await storyBrief.getByRole('textbox', { name: field, exact: true }).fill(text);
    await page.keyboard.press('Enter');
  }
  await expect(storyBrief).toContainText('80-second');
  await premise.click();
  await premise.selectText();
  await click('Explore alternatives');
  await page.getByLabel('Alternative text').fill('The last train leaves.');
  await click('Replace');
  await expectProse(premise, 'The last train leaves.');
  await sections.getByRole('button', { name: 'Story', exact: true }).click();
  await click('Switch to story Dawn');
  await expect(stories.getByRole('button', { name: 'Switch to story Dawn', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const saved = await snapshot();
  expect(saved.activeScriptId).toBe(active.activeScriptId);
  expect(saved.nodes[active.activeStoryId].creativeBrief).toEqual(active.nodes[active.activeStoryId].creativeBrief);
  expect(saved.nodes[active.activeStoryId].artifacts.writingIdea).toBeUndefined();
  expect(Object.values(saved.nodes)).toContainEqual(
    expect.objectContaining({
      stage: 'story',
      versionLabel: 'Alternate ending',
      creativeBrief: expect.objectContaining({genre:'Noir', durationSec:80}),
      artifacts: expect.objectContaining({
        writingIdea: expect.objectContaining({ pitch: 'The last train leaves.' }),
      }),
    }),
  );

  const synopsis = 'Arthur misses his train and walks home.';
  await page.route('**/api/ai/story-directions', (route) =>
    route.fulfill({ json: { success: true, directions: [{ title: 'The long walk', story: synopsis }] } }),
  );
  await sections.getByRole('button', { name: 'Story', exact: true }).click();
  await click('New story');
  await startStory(page);
  const suggested = page.getByRole('region', { name: 'Suggested stories' });
  await suggested.getByRole('button', { name: /^(Suggest stories|More stories|Refresh for .*)$/ }).click();
  await suggested.getByRole('button', { name: 'The long walk', exact: true }).click();
  await click('Select');
  await expectProse(page.getByLabel(/^Opening: /), synopsis);
  await expect(stories.getByRole('button', { name: 'Switch to story Dawn' })).toBeVisible();

  // Deleting says what goes with it, and leaves the other stories alone.
  await click('Actions for Alternate ending');
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  const confirm = page.getByRole('alertdialog');
  await expect(confirm).toContainText(/This also deletes 1 screenplay and 1 scene/);
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(stories.getByRole('button', { name: 'Switch to story Alternate ending' })).toBeVisible();
  await click('Actions for Alternate ending');
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await confirm.getByRole('button', { name: 'Delete' }).click();
  await expect(stories.getByRole('button', { name: 'Switch to story Alternate ending' })).toHaveCount(0);
  const left = await snapshot();
  expect(left.nodes[left.activeStoryId].title).toBe('The long walk');
  expect(left.nodes[active.activeStoryId]).toBeDefined();
});

test('screenplay keeps unfinished lines, previews AI changes and reorders scenes', async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
  await page.route('**/api/monitoring', (r) => r.fulfill({ json: { services: [] } }));
  await page.route('**/ai/models?output=*', (r) =>
    r.fulfill({
      json: {
        defaultId: 'codex-cli',
        models: [{ id: 'codex-cli', available: true, label: 'Test', location: 'local' }],
      },
    }),
  );
  await page.route('**/writing/next-question', (r) =>
    r.fulfill({ json: { question: 'When?', options: ['Now', 'Later', 'Never'] } }),
  );
  await page.route('**/writing/screenplay', (r) =>
    r.fulfill({ json: { edits: [{ index: 0, text: 'A train whistles.' }] } }),
  );
  await page.goto('/projects/new');
  await page.getByLabel('Idea', { exact: true }).fill('A soldier returns home and finds nobody remembers her name.');
  await page.getByLabel('Project name', { exact: true }).fill('Scene test ' + Date.now());
  const created = page.waitForResponse((r) => r.url().endsWith('/api/projects/create'));
  await click('Start Writing');
  const { project } = await (await created).json();
  const snapshot = async () => (await request.get('/api/projects/' + project.id)).json();
  await startStory(page);
  await writeStory(page, SYNOPSIS);
  await expect.poll(async () => (await snapshot()).activeStoryId).toBeTruthy();
  await startScript(page);
  await page.getByLabel('Scene heading').fill('EXT. PLATFORM - NIGHT');
  const first = page.getByLabel('Action line 1').first();
  await first.fill('A train arrives.');
  const saved = async () => {
    const p = await snapshot();
    return p.nodes[p.activeScriptId]?.artifacts?.scenes;
  };
  await expect.poll(async () => (await saved())?.length).toBe(1);
  await click('Scene AI');
  await click('Improve pacing');
  await expect(page.getByText('A train whistles.', { exact: true })).toBeVisible();
  await expect(first).toHaveValue('A train arrives.');
  await click('Apply changes');
  await expect
    .poll(async () => (await saved())[0].elements[0].description)
    .toBe('A train whistles.');
  await page.getByRole('button', { name: 'Insert dialogue at position 2' }).click({ force: true });
  await page.getByLabel('Character name 2').fill('MAYA');
  // The gap in a new line is pointed out once the line is left.
  await expect(page.locator('[data-script-draft-status]')).toHaveCount(0);
  await page.getByLabel('Action line 1', { exact: true }).click();
  await expect(page.locator('[data-script-draft-status]')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Linear', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByLabel('Character name 2')).toHaveValue('MAYA');
  await page.getByLabel('Dialogue line 2').fill('Welcome.');
  await page.locator('[data-script-draft-status]').getByRole('button').first().click();
  await click('Create & save');
  await expect.poll(async () => (await saved())[0].elements.length).toBe(2);
  await page.getByRole('button', { name: 'Add scene' }).first().click({ force: true });
  await page.getByLabel('Scene heading').last().fill('INT. PLATFORM - DAY');
  await page.getByLabel('Action line 1').last().fill('She walks.');
  await expect.poll(async () => (await saved()).length).toBe(2);
  await page
    .getByRole('complementary', { name: 'Writing sections' })
    .getByRole('button', { name: 'Script', exact: true })
    .click();
  await expect(page.locator('nav[aria-label="Scene blocks"] [data-scene-card]')).toHaveCount(2);
  await page.locator('[data-scene-index="1"]').hover();
  await click('Move scene 2 up');
  await expect.poll(async () => (await saved())[0].elements[0].description).toBe('She walks.');
});
