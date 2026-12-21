import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';

async function openGuidedSetup(page: Page) {
  await page.getByRole('button', { name: 'Guided setup', exact: true }).click();
}

async function openMood(page: Page) {
  await page.getByRole('button', { name: 'Skip', exact: true }).click();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Set the mood.' })).toBeVisible();
}

async function generateStory(page: Page) {
  await openMood(page);
  await page.getByRole('button', { name: 'Generate Story', exact: true }).click();
}

async function resumeDraft(page: Page) {
  await page.reload();
  await page.getByRole('button', { name: 'Resume draft', exact: true }).click();
}

test('waits for the background engine after Mood and allows retry', async ({page}) => {
  let finishTest!: () => void;
  const gate = new Promise<void>(resolve => { finishTest = resolve; });
  let retry = false;
  await page.route('**/api/ai/test-connection', async route => {
    if (!retry) { await gate; await route.fulfill({status:502,json:{success:false,error:'Engine unavailable'}}); }
    else await route.fulfill({json:{success:true,engine:'antigravity-cli'}});
  });
  await page.route('**/api/ai/story-directions', async route => {
    await new Promise(resolve => setTimeout(resolve, 300));
    await route.fulfill({json:{success:true,directions:[{title:'A quiet arrival',beats:[{label:'Opening',text:'A train arrives.'}]}]}});
  });
  await page.goto('/projects/new');
  await openGuidedSetup(page);
  await generateStory(page);
  const status = page.getByRole('status').filter({hasText:'Checking creative engine'});
  await expect(status).toBeVisible();
  await expect(status.getByText('Creative brief captured')).toBeVisible();
  await expect(status.getByText('Checking creative engine')).toBeVisible();
  await expect(status.getByText('Generate story directions')).toBeVisible();
  finishTest();
  await expect(page.getByRole('heading', {name: 'Find your story direction.'})).toBeVisible();
  await expect(page.getByRole('status')).toContainText('Engine unavailable');
  retry = true;
  await page.getByRole('button',{name:'Retry story directions'}).click();
  await expect(page.getByRole('status').filter({hasText:'Generating story directions'})).toContainText('Creative engine connected');
  await expect(page.getByRole('radiogroup',{name:'Story directions'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Continue',exact:true})).toBeEnabled();
});

test('direct reload keeps creation visible and exposes compact footer variants', async ({page}) => {
  await page.route('**/api/ai/test-connection', route => route.fulfill({json:{success:true,engine:'antigravity-cli'}}));
  await page.goto('/projects/new');
  await openGuidedSetup(page);
  await page.getByPlaceholder(/A story, a scene, a character/).fill('Study https://vimeo.com/123456');
  await expect(page.getByRole('list',{name:'Reference links'})).toContainText('vimeo.com');
  for (let i=0;i<3;i++) {
    await resumeDraft(page);
    await expect(page.getByRole('heading',{name:'Start with an idea.'})).toBeVisible();
    await expect(page.getByLabel('Project title',{exact:true})).toHaveCount(0);
    await expect(page.getByPlaceholder(/A story, a scene, a character/)).toHaveValue('Study https://vimeo.com/123456');
    await expect(page.getByRole('button',{name:'New Project',exact:true})).toHaveCount(0);
  }
  await expect(page.getByRole('button', {name:'Reset setup'})).toHaveCount(0);
  await expect(page.getByRole('button', {name:/Create empty project/})).toBeVisible();
  await page.setViewportSize({width:390,height:844});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
  await page.evaluate(()=>localStorage.setItem('studio_theme','paper-ink'));
  await resumeDraft(page);
  await expect(page.getByRole('heading',{name:'Start with an idea.'})).toBeVisible();
  await page.getByPlaceholder(/A story, a scene, a character/).fill('Lighting study https://vimeo.com/123456');
});


test('closing discards the creation draft and reopening starts fresh', async ({page}) => {
  await page.route('**/api/ai/test-connection', route => route.fulfill({json:{success:true,engine:'antigravity-cli'}}));
  await page.goto('/projects/new');
  await openGuidedSetup(page);
  await page.getByPlaceholder(/A story, a scene, a character/).fill('Discard https://example.com/reference');
  await openMood(page);
  await page.getByRole('button',{name:'Close create project'}).click();
  await expect(page).toHaveURL('/');
  expect(await page.evaluate(()=>localStorage.getItem('shotgraph_create_project_draft_v1:v8'))).toBeNull();
  await page.getByRole('button',{name:'New Project',exact:true}).first().click();
  await openGuidedSetup(page);
  await expect(page.getByRole('heading',{name:'Start with an idea.'})).toBeVisible();
  await expect(page.getByLabel('Project title',{exact:true})).toHaveCount(0);
  await expect(page.getByPlaceholder(/A story, a scene, a character/)).toHaveValue('');
  await expect(page.getByRole('list',{name:'Reference links'})).toHaveCount(0);
  await page.getByPlaceholder(/A story, a scene, a character/).fill('Escape this draft');
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL('/');
  expect(await page.evaluate(()=>localStorage.getItem('shotgraph_create_project_draft_v1:v8'))).toBeNull();
  await page.goto('/projects/new');
  await openGuidedSetup(page);
  await expect(page.getByLabel('Project title',{exact:true})).toHaveCount(0);
});

test('reload reconnects pending directions and preserves a successful response', async ({ page }) => {
  let calls = 0;
  let complete!: () => void;
  const pending = new Promise<void>(resolve => { complete = resolve; });
  await page.route('**/api/ai/test-connection', route => route.fulfill({json:{success:true,engine:'antigravity-cli'}}));
  const drafts: string[] = [];
  await page.route('**/api/ai/story-directions', async route => {
    calls++;
    drafts.push(route.request().postDataJSON().draftId);
    await pending;
    await route.fulfill({json:{success:true,directions:[{title:'Recovered original',story:'The original successful concept.'}]}}).catch(() => {});
  });
  await page.goto('/projects/new');
  await openGuidedSetup(page);
  await generateStory(page);
  await expect.poll(() => calls).toBe(1);
  await resumeDraft(page);
  await expect.poll(() => calls).toBe(2);
  expect(new Set(drafts).size).toBe(1);
  await expect(page.getByText('0 of 0')).toHaveCount(0);
  complete();
  await expect(page.getByRole('heading', {name:'Recovered original',exact:true})).toBeVisible();
  await resumeDraft(page);
  await expect(page.getByRole('heading', {name:'Recovered original',exact:true})).toBeVisible();
  expect(calls).toBe(2);
});


test('failed story generation preserves the brief and allows manual continuation', async ({ page }, testInfo) => {
  const brief = "Wife's birthday. Friends of 10 years and wife of 2 years";
  const story = 'Ten years of friendship become two years of marriage, celebrated on her birthday.';
  let calls = 0;
  await page.route('**/api/ai/test-connection', route => route.fulfill({ json: { success: true, engine: 'antigravity-cli' } }));
  await page.route('**/api/ai/story-directions', route => {
    calls++;
    return route.fulfill({ status: 502, json: { success: false, error: 'The selected engine timed out.' } });
  });
  await page.route('**/api/ai/suggest-moods', route => route.fulfill({ json: { success: true, moods: [{ key: 'warm', title: 'Warm', desc: 'An intimate celebration.' }] } }));
  await page.goto('/projects/new');
  await openGuidedSetup(page);
  await page.getByPlaceholder(/A story, a scene, a character/).fill(brief);
  await generateStory(page);
  const failure = page.getByRole('status').filter({ hasText: 'Story generation failed.' });
  await expect(failure).toContainText('The selected engine timed out.');
  await expect(page.getByText('0 of 0')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Retry story directions', exact: true }).click();
  await expect.poll(() => calls).toBe(2);
  await expect(failure).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('recovery-desktop.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: testInfo.outputPath('recovery-mobile.png') });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
  await page.getByRole('button', { name: 'Or write your own direction', exact: true }).click();
  await page.getByLabel('Your story direction', { exact: true }).fill(story);
  await page.getByRole('button', { name: 'Use my direction', exact: true }).click();
  await expect(page.getByRole('article', { name: 'Selected story' })).toContainText(story);
  const draft = await page.evaluate(() => JSON.parse(localStorage.getItem('shotgraph_create_project_draft_v1:v8')!));
  expect(draft.prompt).toBe(brief);
  expect(draft.customVariations[0].story).toBe(story);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Define the visual language.' })).toBeVisible();
});
