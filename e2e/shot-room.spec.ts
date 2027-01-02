import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect, writeScriptScenes } from './fixtures';
import { goToShots, openShot, sceneTool } from './steps';

const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
// Scenes added here follow the four in the project fixture.
const ALLEY = 4;
const ROOF = 5;

async function setUp(page: Page, request: APIRequestContext, project: any, openPage = true) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/monitoring', (r) => r.fulfill({ json: { services: [] } }));
  const base = `/api/projects/${project.id}`;
  const script = Object.values(project.nodes).find((n: any) => n.stage === 'script') as any;
  const { sc_alley: alley, sc_roof: roof } = await writeScriptScenes(request, base, script.id, [
    { id: 'sc_alley', name: 'A courier pauses beneath a flickering streetlamp.' },
    { id: 'sc_roof', name: 'She climbs onto the rain-slick rooftop.' },
  ]);
  const plan = (id: string, label: string, beatIds?: string[]) => ({
    id, label, shotType: 'WS', action: `${label} action.`, notes: '', duration: 4, ...(beatIds ? { beatIds } : {}),
  });
  const planned = await request.patch(`${base}/nodes/${alley.id}`, {
    data: { shotList: [plan('p-wide', 'Alley entrance', ['sc_alley_action']), plan('p-close', 'Lantern close-up')] },
  });
  expect(planned.ok(), await planned.text()).toBeTruthy();
  const node = async (id: string) => (await (await request.get(base)).json()).nodes[id];
  if (openPage) await page.goto(`/?projectId=${project.id}&workspace=linear`);
  const room = page.getByRole('region', { name: 'Shot room' });
  return { base, alley, roof, node, room, shots: async () => (await node(alley.id)).shotList as any[] };
}

test('Plan: fields save by themselves, and the title menu and arrow keys work on the whole film', async ({ page, request, project }) => {
  test.setTimeout(90_000);
  const { room, shots } = await setUp(page, request, project);
  await openShot(page, 5, 1);
  const step = (name: string) => room.getByRole('tab', { name, exact: true });
  await expect(step('Plan')).toHaveAttribute('aria-selected', 'true');
  await expect(step('Plan')).toHaveAccessibleDescription('Done');
  await expect(step('Camera')).not.toHaveAttribute('aria-disabled', 'true');

  // Covered script lines are shown as text, not ids.
  await expect(room.getByText('A courier pauses beneath a flickering streetlamp.')).toBeVisible();
  await expect(room.getByText('sc_alley_action')).toHaveCount(0);

  const see = room.getByRole('textbox', { name: 'What happens' });
  await see.fill('Mara steps into the light.');
  // Leaving at once must not lose it.
  await openShot(page, 5, 2);
  await expect(see).toHaveValue('Lantern close-up action.');
  await expect.poll(async () => (await shots())[0].action).toBe('Mara steps into the light.');
  await room.getByRole('button', { name: /^Length/ }).click();
  await page.getByRole('spinbutton', { name: 'Seconds' }).fill('2.5');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await shots())[1].duration).toBe(2.5);

  // Arrows move between shots, but not while typing.
  await see.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(see).toHaveValue('Lantern close-up action.');
  await see.blur();
  await page.keyboard.press('ArrowLeft');
  await expect(see).toHaveValue('Mara steps into the light.');
  await page.keyboard.press('ArrowRight');
  await expect(see).toHaveValue('Lantern close-up action.');

  const menu = async (item: string) => {
    await room.getByRole('button', { name: /shot menu$/ }).click();
    await page.getByRole('menuitem', { name: item, exact: true }).click();
  };
  await menu('Rename');
  await room.getByRole('textbox', { name: 'Shot title' }).fill('Lantern');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await shots())[1].label).toBe('Lantern');

  await menu('Add a shot after');
  await expect(see).toHaveValue('');
  await expect.poll(async () => (await shots()).length).toBe(3);
  await expect(step('Plan')).toHaveAccessibleDescription('Not done');

  await menu('Delete');
  await page.getByRole('menuitem', { name: 'Delete this shot?' }).click();
  await expect.poll(async () => (await shots()).map((p) => p.id)).toEqual(['p-wide', 'p-close']);
  await expect(see).toHaveValue('Lantern close-up action.');

  // An alternate angle stays out of the film until it is chosen.
  await room.getByRole('button', { name: /shot menu$/ }).click();
  await page.getByRole('menuitem', { name: 'Add an alternate angle' }).click();
  await page.getByRole('menuitem', { name: 'reaction', exact: true }).click();
  await expect.poll(async () => (await shots()).length).toBe(3);
  await expect(page.locator(`[data-lane-index="${ALLEY}"] [aria-label^="Open shot"]`)).toHaveCount(2);
  await menu('Use in film');
  await expect.poll(async () => (await shots()).find((p) => p.coverageDefault)?.coverage).toBe('reaction');
});

test('Plan: a sketch can be imported or drawn, and the camera is the next step', async ({ page, request, project }) => {
  test.setTimeout(90_000);
  const { room, shots } = await setUp(page, request, project);
  await openShot(page, 5, 1);
  await expect(room.getByText('Drawn from your plan', { exact: true })).toBeVisible();
  await room.locator('input[type="file"]').setInputFiles({ name: 'sketch.png', mimeType: 'image/png', buffer: PIXEL });
  await expect.poll(async () => (await shots())[0].frameTakes?.length).toBe(1);
  await expect(room.getByText('Drawn from your plan', { exact: true })).toHaveCount(0);

  await room.getByRole('button', { name: 'New picture' }).click();
  await page.getByRole('menuitem', { name: 'Draw it myself' }).click();
  const projectUndo = room.getByRole('group', { name: 'Undo and redo' }).getByRole('button').first();
  await expect(projectUndo).toBeDisabled();
  await expect(projectUndo).toHaveAttribute('title', 'Finish the drawing first');
  const paper = room.getByRole('img', { name: 'Sketch pad' });
  const box = (await paper.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.6, { steps: 5 });
  await page.mouse.up();
  const drawingUndo = room.getByRole('group', { name: 'Drawing tools' }).getByRole('button', { name: 'Undo' });
  await expect(drawingUndo).toBeEnabled();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(drawingUndo).toBeDisabled();
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3, { steps: 5 });
  await page.mouse.up();
  // Escape does not throw a drawing away.
  await page.keyboard.press('Escape');
  await expect(room.getByText('Discard this drawing?')).toBeVisible();
  await room.getByRole('button', { name: 'Keep drawing' }).click();
  await room.getByRole('button', { name: 'Save sketch' }).click();
  await expect.poll(async () => (await shots())[0].frameTakes?.length).toBe(2);
  await expect(paper).toHaveCount(0);

  await room.getByRole('button', { name: 'Go to the camera' }).click();
  await expect(room.getByRole('tab', { name: 'Camera', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(room.getByRole('button', { name: 'Set it up myself' })).toBeVisible();
});

test('Scene settings are one strip, opened from the film page and from the room', async ({ page, request, project }) => {
  test.setTimeout(90_000);
  const { alley, node, room } = await setUp(page, request, project);
  await goToShots(page);
  await sceneTool(page, 5, 'Scene settings');
  const settings = page.getByRole('region', { name: 'Scene settings' });
  await expect(settings).toBeVisible();
  await settings.getByRole('textbox', { name: 'Ends with' }).fill('Coat soaked');
  await settings.getByRole('textbox', { name: 'Weather' }).fill('Light rain');
  // Closing straight after typing keeps the edit.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(settings).toHaveCount(0);
  await expect.poll(async () => (await node(alley.id)).artifacts.continuity?.exitingState).toBe('Coat soaked');
  await expect.poll(async () => (await node(alley.id)).artifacts.environment?.weather).toBe('Light rain');

  await openShot(page, 5, 1);
  const name = room.getByRole('button', { name: /^Scene 5/ });
  await name.click();
  await expect(name).toHaveAttribute('aria-expanded', 'true');
  await expect(settings.getByRole('textbox', { name: 'Ends with' })).toHaveValue('Coat soaked');
  await settings.getByRole('textbox', { name: 'Notes' }).fill('Keep it quiet.');
  await name.click();
  await expect(settings).toHaveCount(0);
  await expect.poll(async () => (await node(alley.id)).artifacts.sceneNotes).toBe('Keep it quiet.');
});

test('An empty scene is planned on the film page', async ({ page, request, project }) => {
  test.setTimeout(90_000);
  const { roof, node, room } = await setUp(page, request, project);
  await goToShots(page);
  await sceneTool(page, 6, 'Direct the shots');
  await expect(room).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Shots of scene 6' })).toBeVisible();
  await page.getByRole('button', { name: 'Add a blank shot' }).click();
  await expect.poll(async () => (await node(roof.id)).shotList?.length).toBe(1);
  await expect(page.locator(`[data-lane-index="${ROOF}"]`).getByRole('button', { name: /Open shot 1/ })).toHaveCount(1);
});

test('Plan: changing covered lines with the keyboard is saved, and clicking another shot line opens it', async ({ page, request, project }) => {
  test.setTimeout(90_000);
  const { base, alley, room, shots } = await setUp(page, request, project, false);
  const script = Object.values(project.nodes).find((n: any) => n.stage === 'script') as any;
  const current = (await (await request.get(base)).json()).nodes[script.id];
  const updatedScript = await request.patch(`${base}/nodes/${script.id}`, {
    data: {
      artifacts: {
        ...current.artifacts,
        scenes: current.artifacts.scenes.map((s: any) =>
          s.id === 'sc_alley'
            ? { ...s, elements: [...s.elements, { id: 'sc_alley_second', kind: 'action', description: 'Second line.' }] }
            : s,
        ),
      },
    },
  });
  expect(updatedScript.ok(), await updatedScript.text()).toBeTruthy();
  const updatedAlley = await request.patch(`${base}/nodes/${alley.id}`, {
    data: {
      shotList: [
        { id: 'p-wide', label: 'Alley entrance', shotType: 'WS', action: 'First.', notes: '', duration: 4, beatIds: ['sc_alley_action'] },
        { id: 'p-close', label: 'Lantern close-up', shotType: 'CU', action: 'Second.', notes: '', duration: 4, beatIds: ['sc_alley_action', 'sc_alley_second'] },
      ],
    },
  });
  expect(updatedAlley.ok(), await updatedAlley.text()).toBeTruthy();
  await page.goto(`/?projectId=${project.id}&workspace=linear`);

  await openShot(page, 5, 1);
  const lastHandle = room.getByRole('slider', { name: 'Last line of this shot' });
  await lastHandle.focus();
  await page.keyboard.press('ArrowDown');
  await expect.poll(async () => (await shots())[0].beatIds).toEqual(['sc_alley_action', 'sc_alley_second']);

  // Click below the number on the vertical mark of Shot 2 to open it.
  const shot2Mark = room.getByRole('button', { name: 'Shot 2, Lantern close-up' });
  const box = (await shot2Mark.boundingBox())!;
  await shot2Mark.click({ position: { x: box.width / 2, y: Math.max(26, box.height - 8) } });
  await expect(room.getByRole('textbox', { name: 'What happens' })).toHaveValue('Second.');
});
