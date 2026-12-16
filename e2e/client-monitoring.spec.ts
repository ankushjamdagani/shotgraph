import { test, expect } from './fixtures';

const saveShortcut = process.platform === 'darwin' ? 'Meta+s' : 'Control+s';

function parseEnvelopeEvents(rawEnvelope: string): Array<Record<string, any>> {
  const events: Array<Record<string, any>> = [];
  for (const line of rawEnvelope.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const parsed = JSON.parse(line);
      if (parsed && typeof parsed === 'object' && ('exception' in parsed || 'tags' in parsed)) {
        events.push(parsed);
      }
    } catch {
      // Ignore non-JSON lines if any.
    }
  }
  return events;
}

test.fixme('sends a scrubbed GlitchTip envelope on mocked 500 with studio.trace_id and never sends trace headers on GETs', async ({ page, project, baseURL }) => {
  const traceId = '9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d';
  const secretBodyText = 'SENSITIVE_BODY_TEXT_E2E_DO_NOT_LEAK';
  const envelopes: string[] = [];
  const apiGetRequests: Array<{ url: string; headers: Record<string, string> }> = [];

  await page.route('http://127.0.0.1:3197/**', async (route) => {
    envelopes.push(route.request().postData() ?? '');
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });

  page.on('request', (req) => {
    if (req.method() === 'GET' && req.url().includes('/api/')) {
      apiGetRequests.push({ url: req.url(), headers: req.headers() });
    }
  });

  await page.goto('/?projectId=' + project.id);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();

  let patchHadBody = false;
  await page.route(`**/api/projects/${project.id}`, async (route) => {
    if (route.request().method() === 'PATCH') {
      patchHadBody = (route.request().postData() ?? '').includes(secretBodyText);
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        headers: { 'x-trace-id': traceId },
        body: JSON.stringify({ error: 'Simulated server error', traceId }),
      });
    } else {
      await route.continue();
    }
  });

  const failedPatch = page.waitForResponse(
    (res) => res.url().includes(`/api/projects/${project.id}`) && res.request().method() === 'PATCH',
  );
  await page.getByRole('textbox', { name: 'Project Name', exact: true }).fill(secretBodyText);
  await page.keyboard.press(saveShortcut);
  await failedPatch;
  expect(patchHadBody).toBe(true);

  await expect
    .poll(() =>
      envelopes.find((raw) =>
        parseEnvelopeEvents(raw).some((evt) => evt.tags?.['studio.trace_id'] === traceId),
      ),
    )
    .toBeDefined();

  const matchingEnvelope = envelopes.find((raw) =>
    parseEnvelopeEvents(raw).some((evt) => evt.tags?.['studio.trace_id'] === traceId),
  )!;
  expect(matchingEnvelope).not.toContain(secretBodyText);

  const event = parseEnvelopeEvents(matchingEnvelope).find(
    (evt) => evt.tags?.['studio.trace_id'] === traceId,
  )!;
  expect(event.tags['studio.trace_id']).toBe(traceId);
  expect(event.contexts?.studio?.traceId).toBe(traceId);
  // Absolute, because the link is opened from GlitchTip rather than from the studio.
  expect(event.contexts?.studio?.traceUrl).toBe(`${baseURL}/api/traces/${traceId}/open?projectId=${project.id}`);

  expect(apiGetRequests.length).toBeGreaterThan(0);
  for (const req of apiGetRequests) {
    expect(req.headers.traceparent, `GET ${req.url} had traceparent`).toBeUndefined();
    expect(req.headers['sentry-trace'], `GET ${req.url} had sentry-trace`).toBeUndefined();
  }
});
