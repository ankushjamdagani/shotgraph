import { test as baseTest, expect } from './fixtures';

const test = baseTest.extend({
  project: async ({ request, scratch }, use) => {
    const created = await request.post('/api/projects/create', { data: { name: 'One film timeline', path: scratch, emptyDAG: false } });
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
  await patchNode(script.id, { artifacts: { ...script.artifacts, scenes: [{
    id: 'preview-room', slugline: 'INT. PREVIEW ROOM - DAY', objective: '',
    elements: [{ id: 'line', kind: 'dialogue', speaker: 'Mara', line: 'Let us check the cut.', channel: 'on_screen' }],
  }, { id: 'hall', slugline: 'INT. HALL - NIGHT', objective: '', elements: [] }] } });

  await page.goto(`/?projectId=${project.id}`);
  const preview = page.getByRole('region', { name: 'Assembly preview' });
  const timeline = page.getByRole('region', { name: 'Assembly timeline' });
  await expect(page.getByRole('button', { name: /^(Draft|Working Cut)$/ })).toHaveCount(0);
  await expect(timeline.getByRole('group', { name: 'Shot markers' }).getByRole('button')).toHaveCount(2);
  await expect(timeline.getByTestId('scene-bands').locator(':scope > div')).toHaveCount(2);
  await expect(timeline.getByRole('button', { name: /Mara.*Take missing/ })).toBeVisible();
  await expect(preview.frameLocator('iframe').getByText('INT. PREVIEW ROOM - DAY · Picture missing')).toBeVisible();

  await timeline.getByRole('button', { name: 'Go to shot 2: INT. HALL - NIGHT' }).click();
  const ruler = timeline.getByRole('slider', { name: 'Track ruler position' });
  await expect.poll(async () => Number(await ruler.inputValue())).toBeGreaterThan(0);
  const time = await ruler.inputValue();
  await expect(preview.getByRole('slider', { name: 'Timeline playhead' })).toHaveValue(time);

  const previous = await read();
  const before = previous.timelines[previous.activeWorkingCutId];
  const sceneResponse = await request.post(`${base}/nodes`, { data: {
    stage: 'scene', parentId: script.id, title: 'Preview room', artifacts: { scriptSceneId: 'preview-room' },
  } });
  expect(sceneResponse.ok(), await sceneResponse.text()).toBeTruthy();
  const { node: scene } = await sceneResponse.json();
  const boardResponse = await request.post(`${base}/nodes`, { data: { stage: 'storyboard', parentId: scene.id, title: 'Room board' } });
  expect(boardResponse.ok(), await boardResponse.text()).toBeTruthy();
  const { node: board } = await boardResponse.json();
  await patchNode(board.id, { storyboardPanels: [
    { id: 'panel-a', label: 'Wide', beat: 'Establish room', duration: 1 },
    { id: 'panel-b', label: 'Close', beat: 'Hold on Mara', duration: 2 },
  ] });

  await expect(timeline.getByRole('group', { name: 'Shot markers' }).getByRole('button')).toHaveCount(3);
  await expect(timeline.getByRole('button', { name: 'Go to shot 2: Close' })).toBeVisible();
  const after = await read();
  expect(Object.values(after.timelines).filter((doc: any) => doc.kind === 'video')).toHaveLength(1);
  const cut = after.timelines[after.activeWorkingCutId];
  expect(cut.sequence[0].frames + cut.sequence[1].frames).toBe(before.sequence[0].frames);
  expect(cut.layers).toEqual(before.layers);
  await page.reload();
  await expect(timeline.getByRole('group', { name: 'Shot markers' }).getByRole('button')).toHaveCount(3);
});
