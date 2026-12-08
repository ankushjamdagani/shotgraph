import { test, expect } from './fixtures';

test('a node HUD links to the trace of its last generation', async ({ page, request, project }) => {
  const traceId = 'ab'.repeat(16);
  const idea = Object.values(project.nodes as Record<string, any>).find(node => node.stage === 'ideation')!;
  const patched = await request.patch(`/api/projects/${project.id}/nodes/${idea.id}`, {
    headers: { 'x-project-revision': String(project.revision) },
    data: { artifacts: { ...idea.artifacts, metadata: { ...(idea.artifacts.metadata ?? {}), lastTraceId: traceId } } },
  });
  expect(patched.ok(), await patched.text()).toBeTruthy();

  await page.goto('/?projectId=' + project.id);
  await page.getByRole('button', { name: 'Find node', exact: true }).click();
  const find = page.getByRole('textbox', { name: 'Find node' });
  await find.fill(idea.title); await find.press('Enter'); await find.press('Escape');
  const open = page.locator(`.react-flow__node[data-id="${idea.id}"]`).getByRole('button', { name: 'Open HUD', exact: true });
  await open.focus(); await open.press('Enter');

  const link = page.getByRole('region', { name: 'Selected node inspector' }).getByRole('link', { name: 'Open last generation trace' });
  await expect(link).toHaveAttribute('href', `/api/traces/${traceId}/open?projectId=${encodeURIComponent(project.id)}`);
  await expect(link).toHaveAttribute('target', '_blank');
  // The endpoint answers for an unknown trace with a clear 404 (or redirects to Langfuse when it is configured).
  const res = await request.get(`/api/traces/${traceId}/open?projectId=${project.id}`, { maxRedirects: 0 });
  expect([302, 404]).toContain(res.status());
});

test('the Shot HUD links the selected take to the trace that generated it', async ({ page, request, project }) => {
  const traceId = 'cd'.repeat(16);
  const shot = project.nodes.node_shot_01;
  const take = project.nodes.node_footage_01;
  const patched = await request.patch(`/api/projects/${project.id}/nodes/${take.id}`, {
    data: { artifacts: { ...take.artifacts, metadata: { ...(take.artifacts.metadata ?? {}), lastTraceId: traceId } } },
  });
  expect(patched.ok(), await patched.text()).toBeTruthy();

  await page.goto('/?projectId=' + project.id);
  await page.locator(`.react-flow__node[data-id="${shot.id}"]`).getByRole('button', { name: 'Open HUD', exact: true }).press('Enter');
  const inspector = page.getByRole('region', { name: 'Selected node inspector' });
  await inspector.getByRole('tab', { name: /^Takes \(/ }).click();
  await inspector.getByRole('list', { name: 'Video takes' }).getByRole('button').first().click();
  await expect(inspector.getByRole('link', { name: 'Open take trace' }))
    .toHaveAttribute('href', `/api/traces/${traceId}/open?projectId=${encodeURIComponent(project.id)}`);
});

test('applying a generated Idea draft records traceHistory with kind generated and draftId', async ({ page, request, project }) => {
  const questionDraftId = 'de'.repeat(16);
  const draftId = 'ef'.repeat(16);
  const idea = Object.values(project.nodes as Record<string, any>).find(node => node.stage === 'ideation')!;
  const sharpenedIdea = {
    logLine: 'A watchmaker hides a final apology inside a birthday timepiece.',
    protagonist: { nameOrRole: 'Nora', want: 'Make amends', flaw: 'Guarded' },
    opposition: 'Years of silence',
    stakes: 'Midnight departure',
    dramaticQuestion: 'Will the watch be wound in time?',
    endingFeel: 'Bittersweet',
    scale: 'intimate',
  };

  await page.route('**/api/skills/execute', async route => {
    const body = route.request().postDataJSON();
    await route.fulfill({
      json: body.input.mode === 'next_question'
        ? { success: true, result: { done: true }, draftId: questionDraftId }
        : { success: true, result: { idea: sharpenedIdea }, draftId },
    });
  });

  await page.goto('/?projectId=' + project.id);
  await page.getByRole('button', { name: 'Find node', exact: true }).click();
  const find = page.getByRole('textbox', { name: 'Find node' });
  await find.fill(idea.title); await find.press('Enter'); await find.press('Escape');
  const card = page.locator(`.react-flow__node[data-id="${idea.id}"]`);
  await card.hover();
  await card.getByRole('button', { name: 'Open HUD', exact: true }).click();

  const hud = page.getByRole('region', { name: 'Selected node inspector' });
  await hud.getByPlaceholder("Describe your raw film idea, character, or 'what if'...").fill('Birthday watch apology.');
  await hud.getByRole('button', { name: 'Sharpen Idea', exact: true }).click();
  await expect(hud).toContainText(sharpenedIdea.logLine);

  const patchPromise = page.waitForResponse(
    res => res.url().includes(`/api/projects/${project.id}/nodes/${idea.id}`) && res.request().method() === 'PATCH',
  );
  await hud.getByRole('button', { name: 'Apply', exact: true }).click();
  const patchRes = await patchPromise;
  expect(patchRes.ok()).toBeTruthy();

  const saved = (await (await request.get(`/api/projects/${project.id}`)).json()).nodes[idea.id];
  expect(saved.artifacts.metadata?.lastTraceId).toBe(draftId);
  expect(saved.artifacts.metadata?.traceHistory).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ traceId: draftId, kind: 'generated' }),
    ]),
  );
  expect(saved.artifacts.metadata?.traceHistory?.some((e: any) => e.traceId === questionDraftId)).toBe(false);
  await expect(hud.getByRole('link', { name: 'Open last generation trace' }))
    .toHaveAttribute('href', `/api/traces/${draftId}/open?projectId=${encodeURIComponent(project.id)}`);
});
