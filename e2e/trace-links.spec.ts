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
