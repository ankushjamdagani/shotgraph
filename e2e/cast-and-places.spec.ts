import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect, writeScriptScenes } from './fixtures';

// Scenes added here follow the four in the project fixture.
async function setUp(page: Page, request: APIRequestContext, project: any) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/monitoring', (r) => r.fulfill({ json: { services: [] } }));
  const base = `/api/projects/${project.id}`;
  const script = Object.values(project.nodes).find((n: any) => n.stage === 'script') as any;
  const { sc_alley: alley } = await writeScriptScenes(request, base, script.id, [{ id: 'sc_alley', name: 'Rain falls.' }]);
  const load = async () => (await request.get(base)).json();
  const patch = async (id: string, data: object) => {
    const res = await request.patch(`${base}/nodes/${id}`, { data });
    expect(res.ok(), await res.text()).toBeTruthy();
    return (await res.json()).project;
  };
  const shots = async () => (await load()).nodes[alley.id].shotList as any[];
  await patch(alley.id, { shotList: ['one', 'two'].map((id) => ({ id: `p-${id}`, label: `Shot ${id}`, shotType: 'WS', action: 'Rain.', notes: '', duration: 4 })) });
  return { base, script, alley, load, patch, shots };
}

test('An open shot draft takes changes made elsewhere and never writes the old values back', async ({ page, request, project }) => {
  test.setTimeout(90_000);
  const { alley, patch, shots } = await setUp(page, request, project);
  await page.goto(`/?projectId=${project.id}&workspace=linear`);
  await page.getByRole('navigation', { name: 'Film strip' }).getByRole('button', { name: /Scene 5, shot 1/ }).click();
  const room = page.getByRole('region', { name: 'Shot room' });
  const see = room.getByRole('textbox', { name: 'What we see' });
  await expect(see).toHaveValue('Rain.');

  // The app hears about a save made elsewhere over its live connection. `typing` happens before autosave can run.
  const elsewhere = async (changes: object, typing = async () => {}) => {
    const [first, ...rest] = await shots();
    await typing();
    await patch(alley.id, { shotList: [{ ...first, ...changes }, ...rest] });
  };
  await elsewhere({ duration: 7, subjectAssetIds: [] });
  await expect(room.getByRole('spinbutton', { name: 'Seconds' })).toHaveValue('7');
  // Longer than autosave waits.
  await page.waitForTimeout(3000);
  expect((await shots())[0]).toMatchObject({ duration: 7, subjectAssetIds: [] });

  // Both sides rewrote the same field: nothing is saved until the user picks one.
  await elsewhere({ action: 'Fog.' }, () => see.fill('Snow.'));
  await expect(room.getByRole('alert')).toContainText('also changed elsewhere');
  await expect(see).toHaveValue('Snow.');
  await page.waitForTimeout(1500);
  expect((await shots())[0].action).toBe('Fog.');
  await room.getByRole('button', { name: 'Use the saved version' }).click();
  await expect(see).toHaveValue('Fog.');

  await elsewhere({ action: 'Sun.' }, () => see.fill('Hail.'));
  await room.getByRole('button', { name: 'Keep mine' }).click();
  await expect.poll(async () => (await shots())[0].action).toBe('Hail.');
});
