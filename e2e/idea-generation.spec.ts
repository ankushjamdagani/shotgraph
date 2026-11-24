import { test, expect } from './fixtures';

for (const scenario of ['unchanged', 'local edit', 'attachment conflict']) {
  const editDuringGeneration = scenario === 'local edit';
  test(`hooks flush pending edits: ${scenario}`, async ({ page, request, project }) => {
    const idea = Object.values(project.nodes).find((node: any) => node.stage === 'ideation') as any;
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    let captured: any;
    let persisted: any;
    await page.route('**/api/skills/execute', async route => {
      captured = route.request().postDataJSON();
      persisted = await (await request.get(`/api/projects/${project.id}`)).json();
      await gate;
      await route.fulfill({ json: { success: true, attachment: scenario === 'attachment conflict' ? { status: 'conflict', message: 'The Idea changed in another editor; review these hooks and regenerate.' } : { status: 'attached' }, result: { candidates: [{
        id: 'birthday-hook', spokenWords: 'Ten years as friends, two as partners.', visualAction: 'A birthday candle glows.',
        onScreenText: 'Happy birthday', sfxCue: 'gentle', retentionAngle: 'A shared history',
      }] } } });
    });
    const aspectRatio = scenario === 'unchanged' ? '16:9' : scenario === 'local edit' ? '2.39:1' : '1:1';
    const settings = await request.patch(`/api/projects/${project.id}`, { data: { aspectRatio } });
    expect(settings.ok(), await settings.text()).toBeTruthy();
    await page.goto('/?projectId=' + project.id);
    await page.getByRole('button', { name: 'Find node', exact: true }).click();
    const find = page.getByRole('textbox', { name: 'Find node' });
    await find.fill(idea.title); await find.press('Enter'); await find.press('Escape');
    const card = page.locator(`.react-flow__node[data-id="${idea.id}"]`);
    await card.hover();
    await card.getByRole('button', { name: 'Open HUD', exact: true }).click();
    const premise = page.getByPlaceholder('Describe your raw concept, core conflict, and opening visual gesture...');
    const thesis = page.getByPlaceholder('Key audience takeaway, core problem, emotional arc...');
    await premise.fill("Wife's birthday. Friends of 10 years and wife of 2 years");
    await thesis.fill('Celebrate friendship and marriage.');
    const hud = page.getByRole('region', { name: 'Selected node inspector' });
    await hud.getByRole('combobox').nth(0).selectOption('personal_family');
    await hud.getByRole('combobox').nth(1).selectOption('conversational');
    await page.getByRole('button', { name: 'Generate Hooks', exact: true }).click();
    await expect.poll(() => persisted).toBeTruthy();
    expect(persisted.nodes[idea.id].prompt).toBe(captured.input.coreValueProp);
    expect(persisted.nodes[idea.id].artifacts.textContent).toBe('Celebrate friendship and marriage.');
    expect(captured.input).toMatchObject({
      narrativeThesis: 'Celebrate friendship and marriage.', targetAudience: 'personal_family',
      tone: 'conversational', aspectRatio,
    });
    expect(persisted.nodes[idea.id].artifacts.metadata).toMatchObject({ audience: 'personal_family', tone: 'conversational' });
    if (editDuringGeneration) {
      await premise.fill('Keep my revised birthday premise');
      await expect.poll(async () => (await (await request.get(`/api/projects/${project.id}`)).json()).nodes[idea.id].prompt).toBe('Keep my revised birthday premise');
    }
    release();
    const candidate = page.getByText('"Ten years as friends, two as partners."', { exact: true });
    await expect(candidate).toBeVisible();
    await candidate.click();
    await expect(premise).toHaveValue(editDuringGeneration
      ? 'Keep my revised birthday premise'
      : scenario === 'attachment conflict'
        ? "Wife's birthday. Friends of 10 years and wife of 2 years"
        : 'Ten years as friends, two as partners. (A birthday candle glows.)');
    if (scenario !== 'unchanged') await expect(candidate).toBeVisible();
    await expect(page.getByText('This project changed in another session. Reload before saving.', { exact: true })).toHaveCount(0);
  });
}
