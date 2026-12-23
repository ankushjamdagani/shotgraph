import { targetRuntimeSec } from '../server/src/domain/creativeBrief';
import { test as baseTest, expect } from './fixtures';

const test = baseTest.extend({
  project: async ({ request, scratch }, use) => {
    const created = await request.post('/api/projects/create', { data: { basePresetId: 'naturalist_doc', name: 'One film timeline', path: scratch, emptyDAG: false } });
    expect(created.ok(), await created.text()).toBeTruthy();
    const { project } = await created.json();
    await use(project);
    await request.post(`/api/projects/${project.id}/remove`, { data: { moveToTrash: false } });
  },
});

test('one film timeline grows from screenplay placeholders and shares the preview playhead', async ({ page, request, project }) => {
  const script = Object.values(project.nodes).find((node: any) => node.stage === 'script') as any;
  const base = `/api/projects/${project.id}`;
  const read = async () => (await request.get(base)).json();
  const patchNode = async (id: string, payload: object) => {
    const response = await request.patch(`${base}/nodes/${id}`, {
      headers: { 'x-project-revision': String((await read()).revision ?? 0) }, data: payload,
    });
    expect(response.ok(), await response.text()).toBeTruthy();
    return response.json();
  };
  const maraId = (await (await request.post(`${base}/assets`, { data: { name: 'Mara', category: 'character' } })).json()).asset.id;
  const previewRoomId = (await (await request.post(`${base}/assets`, { data: { name: 'PREVIEW ROOM', category: 'environment' } })).json()).asset.id;
  const hallId = (await (await request.post(`${base}/assets`, { data: { name: 'HALL', category: 'environment' } })).json()).asset.id;
  await patchNode(script.id, { artifacts: { ...script.artifacts, scenes: [{
    id: 'preview-room', setting: 'INT', locationId: previewRoomId, timeOfDay: 'DAY', slugline: 'INT. PREVIEW ROOM - DAY', objective: '',
    elements: [{ id: 'line', kind: 'dialogue', speakerId: maraId, speaker: 'Mara', line: 'Let us check the cut.', channel: 'on_screen' }],
  }, { id: 'hall', setting: 'INT', locationId: hallId, timeOfDay: 'NIGHT', slugline: 'INT. HALL - NIGHT', objective: '', elements: [{ id: 'hall-action', kind: 'action', description: 'Hallway.' }] }] },
    // The sample scenes and their shots go; each new script scene gets its own Scene node.
    removedScenes: Object.fromEntries(script.artifacts.scenes.map((item: { id: string }) => [item.id, 'delete'])) });

  await page.goto(`/?projectId=${project.id}&workspace=nodes`);
  const preview = page.getByRole('region', { name: 'Assembly preview' });
  const timeline = page.getByRole('region', { name: 'Assembly timeline' });
  await expect(page.getByRole('button', { name: /^(Draft|Working Cut)$/ })).toHaveCount(0);
  await expect(timeline.getByRole('group', { name: 'Shot markers' }).getByRole('button')).toHaveCount(2);
  await expect(timeline.getByTestId('scene-bands').locator(':scope > div')).toHaveCount(2);
  await expect(timeline.getByRole('button', { name: /Mara.*Take missing/ })).toBeVisible();
  // Placeholders have no media yet, so no preview job runs.
  await expect(preview).toContainText('Nothing to play yet.');
  await expect(preview.getByRole('button', { name: 'Prepare preview' })).toHaveCount(0);

  await timeline.getByRole('button', { name: 'Go to shot 2: INT. HALL - NIGHT' }).click();
  const ruler = timeline.getByRole('slider', { name: 'Track ruler position' });
  await expect.poll(async () => Number(await ruler.inputValue())).toBeGreaterThan(0);
  const time = await ruler.inputValue();
  await expect(preview.getByRole('slider', { name: 'Timeline playhead' })).toHaveValue(time);

  const scene = Object.values((await read()).nodes).find((node: any) =>
    node.stage === 'scene' && node.artifacts.scriptSceneId === 'preview-room') as any;
  expect(scene).toBeTruthy();
  await patchNode(scene.id, { shotList: [
    { id: 'panel-a', label: 'Wide', action: 'Establish room', notes: '', duration: 1 },
    { id: 'panel-b', label: 'Close', action: 'Hold on Mara', notes: '', duration: 2 },
  ] });

  await expect(timeline.getByRole('group', { name: 'Shot markers' }).getByRole('button')).toHaveCount(3);
  await expect(timeline.getByRole('button', { name: 'Go to shot 2: Close' })).toBeVisible();
  const after = await read();
  expect(Object.values(after.timelines)).toHaveLength(1);
  const cut = after.timelines[after.activeWorkingCutId];
  expect(cut.sequence.slice(0, 2).map((clip: any) => clip.frames)).toEqual([cut.fps, cut.fps * 2]);
  expect(cut.layers).toHaveLength(1);
  await page.reload();
  await expect(timeline.getByRole('group', { name: 'Shot markers' }).getByRole('button')).toHaveCount(3);
});

test('screenplay revisions retire only untouched projections and preserve editorial deletes', async ({ request, project }) => {
  const base = `/api/projects/${project.id}`;
  const script = Object.values(project.nodes).find((node: any) => node.stage === 'script') as { id: string; artifacts: { scenes: { id: string }[] } };
  const send = async (path: string, data: object, method: 'POST' | 'PATCH' = 'PATCH') => {
    const response = method === 'POST' ? await request.post(base + path, { data }) : await request.patch(base + path, { data });
    expect(response.ok(), await response.text()).toBeTruthy();
    return (await response.json()).project;
  };
  const eliId = (await (await request.post(`${base}/assets`, { data: { name: 'Eli', category: 'character' } })).json()).asset.id;
  const locIds: Record<string, string> = {};
  for (const name of ['gate', 'street', 'porch']) {
    locIds[name] = (await (await request.post(`${base}/assets`, { data: { name: name.toUpperCase(), category: 'environment' } })).json()).asset.id;
  }
  const scene = (id: string, lines = 0) => ({
    id, setting: 'EXT', locationId: locIds[id], timeOfDay: 'DAY', slugline: `EXT. ${id.toUpperCase()} - DAY`, objective: '',
    elements: [
      { id: `${id}-action`, kind: 'action', description: 'Eli walks home.' },
      ...Array.from({ length: lines }, (_, n) => ({ id: `${id}-line-${n}`, kind: 'dialogue', speakerId: eliId, speaker: 'Eli', line: 'This is home.' })),
    ],
  });
  await send(`/nodes/${script.id}`, { artifacts: { scenes: [scene('gate', 3), scene('street'), scene('porch')] },
    removedScenes: Object.fromEntries(script.artifacts.scenes.map((item) => [item.id, 'delete'])) });
  let state = await send('/film-timeline', {}, 'POST');
  const cutId = state.activeWorkingCutId;
  const cut = state.timelines[cutId];
  const [gate, street] = cut.sequence;
  const [untouched, adjusted, removed] = cut.layers;
  state = await send(`/timelines/${cutId}`, { revision: state.revision, document: {
    ...cut, sequence: [{ ...gate, frames: 24 }, ...cut.sequence.slice(1)],
    layers: [untouched, { ...adjusted, volume: 0.6 }],
  } });
  state = await send(`/nodes/${script.id}`, { artifacts: { scenes: [scene('gate'), scene('porch')] } });
  const revised = state.timelines[cutId];
  expect(revised.sequence.map((clip: any) => clip.id)).toEqual([gate.id, cut.sequence[2].id]);
  expect(revised.sequence[0].frames).toBe(24);
  // A Scene keeps its own length when another scene is removed: lengths are set once, at creation.
  expect(revised.sequence[1].frames).toBe(Math.round(targetRuntimeSec(state) / 3 * cut.fps));
  expect(revised.layers.map((layer: any) => layer.id)).toEqual([adjusted.id]);
  expect(revised.filmSources).not.toContain(street.id);
  state = await send(`/nodes/${script.id}`, { artifacts: { scenes: [scene('gate', 3), scene('porch')] } });
  expect(state.timelines[cutId].layers.map((layer: any) => layer.id)).toEqual(expect.arrayContaining([untouched.id, adjusted.id]));
  expect(state.timelines[cutId].layers.map((layer: any) => layer.id)).not.toContain(removed.id);
});

test('editing panels drag between docks, split, tab and restore their layout', async ({ page, project }, testInfo) => {
  await page.goto(`/?projectId=${project.id}&workspace=nodes`);
  const preview = page.getByRole('region', { name: 'Assembly preview' });
  const timeline = page.getByRole('region', { name: 'Assembly timeline' });
  const resizeRight = page.getByRole('separator', { name: 'Resize right dock' });
  await expect(preview).toBeVisible();
  await expect(timeline.getByRole('slider', { name: 'Track ruler position' })).toBeVisible();
  await resizeRight.press('ArrowLeft');
  await expect(resizeRight).toHaveAttribute('aria-valuenow', '380');
  const expandedWidth = (await preview.boundingBox())!.width;
  await page.getByRole('button', { name: 'Collapse preview', exact: true }).click();
  await expect(preview).toBeHidden();
  await expect(resizeRight).toBeHidden();
  await page.getByRole('button', { name: 'Restore preview' }).click();
  await expect(preview).toBeVisible();
  expect((await preview.boundingBox())!.width).toBe(expandedWidth);

  await expect(page.getByRole('button', { name: 'Editing panel layout' })).toHaveCount(0);
  const dragTo = async (label: string, target: string) => {
    const handle = label.startsWith('Drag ') ? page.getByLabel(label, { exact: true }) : page.getByRole('tab', { name: label, exact: true });
    const from = (await handle.boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2 - 12, from.y + from.height / 2 + 8, { steps: 4 });
    const zone = page.locator(`[data-panel-drop="${target}"]`).filter({ visible: true });
    await expect(zone).toBeVisible();
    const to = (await zone.boundingBox())!;
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
    await page.mouse.move(to.x + to.width / 2 + 1, to.y + to.height / 2);
    await expect(zone).toHaveAttribute('data-active', 'true');
    const feedback = page.locator('[data-dock-preview]');
    await expect(feedback).toBeVisible();
    if (target.startsWith('timeline-')) {
      const pane = (await (await timeline.isVisible() ? timeline : preview).boundingBox())!;
      const highlight = (await feedback.boundingBox())!;
      expect(highlight.width).toBeCloseTo(pane.width / 2, 0);
      expect(highlight.height).toBeCloseTo(pane.height, 0);
    }
    await page.screenshot({ path: testInfo.outputPath(`${target}.png`) });
    await page.mouse.up();
    await expect(feedback).toHaveCount(0);
  };
  await dragTo('Drag Preview', 'dock-left');
  await expect(page.locator('[data-panel-dock="left"]')).toContainText('Preview');
  await dragTo('Drag Preview', 'timeline-left');
  const separator = page.getByRole('separator', { name: 'Resize preview and timeline split' });
  const split = (await separator.boundingBox())!;
  await page.mouse.move(split.x + split.width / 2, split.y + split.height / 2);
  await page.mouse.down();
  await page.mouse.move(split.x + 110, split.y + split.height / 2);
  await page.mouse.up();
  await expect(separator).not.toHaveAttribute('aria-valuenow', '50');
  await page.getByRole('button', { name: 'Collapse timeline', exact: true }).click();
  await expect(separator).toBeHidden();
  await expect(preview).toBeVisible();
  await page.getByRole('button', { name: 'Restore timeline' }).click();
  await expect(separator).toBeVisible();

  await page.getByRole('button', { name: 'Timeline docking options' }).click();
  await page.getByRole('menuitem', { name: 'Tab with Preview' }).click();
  const tabs = page.getByRole('tablist', { name: 'Editing panels' });
  await expect(tabs.getByRole('tab', { name: 'Timeline' })).toHaveAttribute('aria-selected', 'true');
  await expect(preview).toBeHidden();
  await tabs.getByRole('tab', { name: 'Timeline' }).press('ArrowLeft');
  await expect(preview).toBeVisible();
  await expect(timeline).toBeHidden();
  await page.getByRole('button', { name: 'Collapse editing panels' }).click();
  await expect(tabs).toBeHidden();
  await expect(page.getByRole('separator', { name: 'Resize bottom dock' })).toBeHidden();
  await page.reload();
  await page.getByRole('button', { name: 'Restore editing panels' }).click();
  await expect(tabs.getByRole('tab', { name: 'Preview' })).toHaveAttribute('aria-selected', 'true');
  await expect(preview).toBeVisible();
  await dragTo('Preview', 'timeline-right');
  await expect(tabs).toBeHidden();
  await expect(preview).toBeVisible();
  await expect(timeline).toBeVisible();
  expect((await preview.boundingBox())!.x).toBeGreaterThan((await timeline.boundingBox())!.x);
});
