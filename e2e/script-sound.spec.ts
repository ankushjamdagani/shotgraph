import { createServer } from 'node:http';
import type { APIRequestContext, Page } from '@playwright/test';
import { test as base, expect, replaceScriptScenes } from './fixtures';

const test = base.extend<{ voices: { made: number; delayMs: number } }>({
  voices: [async ({ ports }, use) => {
    const count = { made: 0, delayMs: 0 };
    const mock = createServer((_request, response) => {
      count.made += 1;
      response.setHeader('content-type', 'application/json');
      // Two seconds, long enough to be seen playing.
      setTimeout(() => response.end(JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{
        inlineData: { mimeType: 'audio/L16;codec=pcm;rate=24000', data: Buffer.alloc(96000).toString('base64') },
      }] } }] })), count.delayMs);
    });
    await new Promise<void>((resolve, reject) => { mock.once('error', reject); mock.listen(ports.voice, '127.0.0.1', resolve); });
    try { await use(count); } finally { await new Promise<void>((resolve) => mock.close(() => resolve())); }
  }, { auto: true }],
});
test.use({ actionTimeout: 15_000, viewport: { width: 1440, height: 870 } });

async function open(page: Page, request: APIRequestContext, project: any) {
  const nodes = Object.values(project.nodes) as any[];
  const script = nodes.find((node) => node.stage === 'script');
  const scene = nodes.find((node) => node.stage === 'scene');
  const asset = async (name: string, category: string) =>
    (await request.post(`/api/projects/${project.id}/assets`, { data: { name, category } })).json();
  const mara = (await asset('MARA', 'character')).asset.id;
  const room = await asset('ROOM', 'environment');
  const saved = await replaceScriptScenes(request, project, script, [{
    id: scene.artifacts.scriptSceneId, setting: 'INT', locationId: room.asset.id, timeOfDay: 'DAY', slugline: 'INT. ROOM - DAY', objective: '',
    elements: [
      { id: 'walk', kind: 'action', description: 'Mara stops at the door.' },
      { id: 'wait', kind: 'dialogue', speakerId: mara, speaker: 'MARA', line: 'Wait here.', channel: 'on_screen' },
      { id: 'slam', kind: 'cue', cueType: 'sound', description: 'Door slam' },
      { id: 'title', kind: 'cue', cueType: 'title', description: 'Opening title' },
      { id: 'go', kind: 'dialogue', speakerId: mara, speaker: 'MARA', line: 'Go.', channel: 'on_screen' },
    ],
  }] as any, room.project.revision);
  expect(saved.ok(), await saved.text()).toBeTruthy();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/monitoring', (route) => route.fulfill({ json: { services: [] } }));
  await page.goto(`/?projectId=${project.id}&workspace=linear`);
  await page.getByRole('navigation', { name: 'Writing sections' }).getByRole('button', { name: 'Script', exact: true }).click();
  const row = (id: string) => page.locator(`[data-beat-id="${id}"]`);
  await expect(row('wait')).toBeVisible();
  return { row };
}

test('a line gets its voice, says when its words changed, and is made again', async ({ page, request, project, voices }) => {
  test.setTimeout(90_000);
  const { row } = await open(page, request, project);
  const make = row('wait').getByRole('button', { name: 'Make voice' });
  await expect(make).toHaveAccessibleDescription(/^Hosted, may cost · .*Gemini/);
  await expect(row('wait').getByText(/^Hosted, may cost · /)).toBeVisible();
  await make.click();
  const play = row('wait').getByRole('button', { name: 'Play the voice, 2.0 seconds' });
  await expect(play).toBeVisible({ timeout: 20_000 });
  await play.click();
  await row('wait').getByRole('button', { name: 'Stop the voice' }).click();
  await expect(play).toBeVisible();

  await page.getByLabel('Dialogue line 2', { exact: true }).fill('Wait right here.');
  await expect(row('wait').getByText('The voice still says the old words.')).toBeVisible();
  const again = row('wait').getByRole('button', { name: 'Make again' });
  await expect(again).toHaveAccessibleDescription(/^Hosted, may cost · /);
  // Not saved yet: making it saves the words first.
  await again.click();
  await expect.poll(() => voices.made, { timeout: 20_000 }).toBe(2);
  await expect(row('wait').getByText('Making')).toHaveCount(0, { timeout: 20_000 });
  await expect(row('wait').getByText('The voice still says the old words.')).toHaveCount(0);
  // The first words have their take already.
  await page.getByLabel('Dialogue line 2', { exact: true }).fill('Wait here.');
  const fits = row('wait').getByRole('button', { name: 'Use the take that fits' });
  await expect(fits).toBeVisible();
  // Nothing is generated, so nothing is said about cost.
  await expect(row('wait').getByText(/may cost/)).toHaveCount(0);
  await fits.click();
  await expect(row('wait').getByText('The voice still says the old words.')).toHaveCount(0);
  expect(voices.made).toBe(2);
});

test('typing on while a voice is made loses nothing', async ({ page, request, project }) => {
  const { row } = await open(page, request, project);
  await row('wait').getByRole('button', { name: 'Make voice' }).click();
  await page.getByLabel('Dialogue line 5', { exact: true }).fill('Go now, and do not look back.');
  await expect(row('wait').getByRole('button', { name: /^Play the voice/ })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Server script changed')).toHaveCount(0);
  await expect.poll(async () => {
    const saved = await (await request.get(`/api/projects/${project.id}`)).json();
    return JSON.stringify(saved.nodes).includes('do not look back');
  }).toBe(true);
});

test('a voice on its way does not let a save cover what another window wrote', async ({ page, request, project, voices }) => {
  voices.delayMs = 6000;
  const { row } = await open(page, request, project);
  await row('wait').getByRole('button', { name: 'Make voice' }).click();
  await expect.poll(() => voices.made).toBe(1);
  await page.getByLabel('Dialogue line 5', { exact: true }).pressSequentially('Go now, ');
  const now = await (await request.get(`/api/projects/${project.id}`)).json();
  const script = (Object.values(now.nodes) as any[]).find((node) => node.stage === 'script');
  const scenes = structuredClone(script.artifacts.scenes);
  scenes[0].elements[0].description = 'Mara runs to the door.';
  const elsewhere = await replaceScriptScenes(request, now, script, scenes, now.revision);
  expect(elsewhere.ok(), await elsewhere.text()).toBeTruthy();
  await page.getByLabel('Dialogue line 5', { exact: true }).pressSequentially('and do not look back.');
  await expect(row('wait').getByRole('button', { name: /^Play the voice/ })).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(3000);
  const saved = await (await request.get(`/api/projects/${project.id}`)).json();
  expect(JSON.stringify(saved.nodes)).toContain('Mara runs to the door.');
  await expect(page.getByLabel('Dialogue line 5', { exact: true })).toHaveValue(/do not look back/);
});

test('on a phone the cost stands beside its button, clear of the line', async ({ page, request, project }) => {
  const { row } = await open(page, request, project);
  await page.setViewportSize({ width: 390, height: 844 });
  const note = row('wait').getByText(/^Hosted, may cost · /);
  await note.scrollIntoViewIfNeeded();
  await expect(note).toBeInViewport({ ratio: 1 });
  const line = await page.getByLabel('Dialogue line 2', { exact: true }).boundingBox();
  const cost = await note.boundingBox();
  expect(cost!.y).toBeGreaterThanOrEqual(line!.y + line!.height - 1);
});

test('a sound cue gets a rough sound from its words, a title cue shows nothing', async ({ page, request, project }) => {
  const { row } = await open(page, request, project);
  await expect(row('title').getByRole('button', { name: 'Add sound' })).toHaveCount(0);
  await row('slam').getByRole('button', { name: 'Add sound' }).click();
  const make = page.getByRole('menuitem', { name: 'Make a sound from these words' });
  await expect(make).toHaveAccessibleDescription('Local, free · Rough sound maker');
  await expect(make.getByText('Local, free · Rough sound maker')).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'From a file' })).toHaveAccessibleDescription('');
  await make.click();
  await expect(row('slam').getByRole('button', { name: /^Play the sound, / })).toBeVisible({ timeout: 20_000 });
  await page.getByLabel('Cue 3', { exact: true }).fill('A glass breaks');
  await expect(row('slam').getByText('The sound was made from the old words.')).toBeVisible();
  const again = row('slam').getByRole('button', { name: 'Make again' });
  await expect(again).toHaveAccessibleDescription('Local, free · Rough sound maker');
  await again.click();
  await expect(row('slam').getByText('The sound was made from the old words.')).toHaveCount(0, { timeout: 20_000 });
});

test('Play reads the scene with what is there and makes nothing', async ({ page, request, project, voices }) => {
  test.setTimeout(90_000);
  const { row } = await open(page, request, project);
  const tools = page.getByRole('toolbar', { name: 'Tools', exact: true });
  await row('wait').getByRole('button', { name: 'Make voice' }).click();
  await expect(row('wait').getByRole('button', { name: /^Play the voice/ })).toBeVisible({ timeout: 20_000 });
  const posts: string[] = [];
  page.on('request', (sent) => { if (sent.method() === 'POST') posts.push(new URL(sent.url()).pathname); });

  await tools.getByRole('button', { name: 'Play the scene' }).click();
  await expect(row('wait')).toHaveAttribute('aria-current', 'true');
  await expect(tools.getByRole('button', { name: 'Stop reading' })).toBeVisible();
  await expect(row('go')).toHaveAttribute('aria-current', 'true', { timeout: 10_000 });
  await expect(tools.getByRole('button', { name: 'Play the scene' })).toBeVisible({ timeout: 10_000 });
  expect(posts.filter((path) => /voice|read|sound/.test(path))).toEqual([]);
  expect(voices.made).toBe(1);

  // One thing sounds at a time.
  await tools.getByRole('button', { name: 'Play the scene' }).click();
  await row('wait').getByRole('button', { name: /^Play the voice/ }).click();
  await expect(tools.getByRole('button', { name: 'Play the scene' })).toBeVisible();
  await page.getByRole('navigation', { name: 'Writing sections' }).getByRole('button', { name: 'Idea', exact: true }).click();
  await expect(tools.getByRole('button', { name: /^Play/ })).toHaveCount(0);
});

test('on a phone the tools and the line controls fit', async ({ page, request, project }) => {
  const { row } = await open(page, request, project);
  await page.setViewportSize({ width: 390, height: 800 });
  // Down to where the script is the step being read.
  await row('go').scrollIntoViewIfNeeded();
  await expect(row('go').getByRole('button', { name: 'Make voice' })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('toolbar', { name: 'Tools', exact: true }).getByRole('button', { name: 'Play the scene' })).toBeInViewport({ ratio: 1 });
});

test('one press makes every missing voice in the scene and hides the button', async ({ page, request, project, voices }) => {
  test.setTimeout(90_000);
  const { row } = await open(page, request, project);
  const card = page.locator('[data-scene-card="0"]');
  const makeAll = card.getByRole('button', { name: 'Make 2 voices' });
  await expect(makeAll).toHaveAccessibleDescription(/^Hosted, may cost · .*Gemini/);
  await makeAll.click();
  await expect.poll(() => voices.made, { timeout: 20_000 }).toBe(2);
  await expect(makeAll).toHaveCount(0, { timeout: 20_000 });
  await expect(row('wait').getByRole('button', { name: /^Play the voice/ })).toBeVisible();
  await expect(row('go').getByRole('button', { name: /^Play the voice/ })).toBeVisible();
});
