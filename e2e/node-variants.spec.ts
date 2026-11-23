import {timelineScenes,replaceTimelineScenes} from '../server/src/domain/timeline';
import { test, expect } from './fixtures';

test('node families retain independent branches and show only the selected upstream choice', async ({
  page,
  request,
  scratch,
}, info) => {
  const created = await request.post('/api/projects/create', {
    data: {
      name: 'Variant families',
      path: scratch,
      emptyDAG: false,
      genesisConfig: {
        branches: [
          {
            id: 1,
            title: 'The letter',
            story: 'A letter arrives.',
            aesthetic: 'Natural light',
          },
          {
            id: 2,
            title: 'The visitor',
            story: 'Someone knocks.',
            aesthetic: 'Natural light',
          },
        ],
      },
    },
  });
  expect(created.ok(), await created.text()).toBeTruthy();
  const p = (await created.json()).project;
  const base = '/api/projects/' + p.id;
  const snapshot = async () => (await request.get(base)).json();
  const node = async (stage: string, parentId: string, title: string) => {
    const r = await request.post(base + '/nodes', {
      data: { stage, parentId, title },
    });
    expect(r.ok(), await r.text()).toBeTruthy();
    return (await r.json()).node;
  };
  const branch = async (id: string) => {
    const r = await request.post('/api/tree/branch', {
      data: {
        projectId: p.id,
        parentNodeId: id,
        prompt: 'Alternative direction',
        versionLabel: 'Alternative',
      },
    });
    expect(r.ok(), await r.text()).toBeTruthy();
    return (await r.json()).node;
  };
  const activate = async (id: string) => {
    const current = await snapshot();
    const r = await request.post(base + '/nodes/' + id + '/activate-variant', {
      data: { revision: current.revision },
    });
    expect(r.ok(), await r.text()).toBeTruthy();
    return (await r.json()).project;
  };
  expect(p.nodes.node_story_02.versionOfId).toBe('node_story_01');
  expect(
    (
      await request.post(base + '/nodes', {
        data: { stage: 'ideation', title: 'Another idea' },
      })
    ).status(),
  ).toBe(400);
  expect(
    (
      await request.post('/api/tree/branch', {
        data: { projectId: p.id, parentNodeId: 'node_idea_01', prompt: 'x' },
      })
    ).status(),
  ).toBe(400);
  expect(
    (
      await request.post('/api/tree/branch', {
        data: {
          projectId: p.id,
          parentNodeId: 'node_story_01',
          duplicate: true,
        },
      })
    ).status(),
  ).toBe(400);
  const script = await node('script', 'node_story_01', 'Script');
  const scene = await node('scene', script.id, 'Scene 01');
  const shot = await node('shot', scene.id, 'Shot 01');
  const take = await node('footage', shot.id, 'Take A');
  const editor=await node('assembly','','Video');
  let current = await snapshot();
  const membership=await request.patch(base+'/timelines/'+editor.id,{data:{revision:current.revision,activate:true,document:replaceTimelineScenes(structuredClone(current.timelines[editor.id]),[{sceneId:scene.sceneId,shots:[]}])}});expect(membership.ok(),await membership.text()).toBeTruthy();current=await snapshot();
  const saved = await request.patch(
    base + '/scenes/' + scene.sceneId + '/shots',
    {
      data: {
        revision: current.revision,
        shots: [
          {
            shotId: shot.id,
            videoTakeId: take.id,
            trimStartSec: 0,
            durationSec: 3,
          },
        ],
      },
    },
  );
  expect(saved.ok(), await saved.text()).toBeTruthy();
  current = await snapshot();
  const alternative = await branch(shot.id);
  current = await snapshot();
  const cutId = current.activeWorkingCutId;
  expect(timelineScenes(current.timelines[cutId])[0].shots).toHaveLength(
    1,
  );
  await page.goto('/?projectId=' + p.id);
  await page
    .getByRole('button', { name: 'Fit canvas to screen', exact: true })
    .click();
  const shotCard = page.locator('.react-flow__node[data-id="' + shot.id + '"]');
  await shotCard.hover();
  await shotCard
    .getByRole('button', { name: 'Choose variant', exact: true })
    .click();
  await page
    .getByRole('menuitem')
    .filter({ hasText: alternative.title })
    .click();
  await expect
    .poll(
      async () =>
        timelineScenes((await snapshot()).timelines[cutId])[0].shots[0]
          .shotId,
    )
    .toBe(alternative.id);
  await page.reload();
  await expect(
    page.locator(
      '.react-flow__edge[data-id="variant:' +
        shot.id +
        ':' +
        alternative.id +
        '"]',
    ),
  ).toHaveCount(1);
  const alternativeCard = page.locator(
    '.react-flow__node[data-id="' + alternative.id + '"]',
  );
  await expect(
    alternativeCard.locator('[data-handleid="variant-in"]'),
  ).toHaveCount(1);
  await expect(alternativeCard.getByLabel('Variant status')).toContainText(
    'Active',
  );
  await page
    .getByRole('button', { name: 'Fit canvas to screen', exact: true })
    .click();
  await expect(page.locator('.react-flow__edge[data-id="e-' + scene.id + '-' + shot.id + '"]')).toHaveCount(0);
  await expect(page.locator('.react-flow__edge[data-id="e-' + scene.id + '-' + alternative.id + '"]')).toHaveCount(1);
  await expect(page.locator('.react-flow__node[data-id="node_idea_01"]').getByRole('button', {name:'Create variant', exact:true})).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.screenshot({ path: info.outputPath('node-variants.png') });
  await page.getByRole('button', { name: 'Switch to light theme (Paper)', exact: true }).click();
  await page.screenshot({ path: info.outputPath('node-variants-paper.png') });
  current = await activate(shot.id);
  expect(
    timelineScenes(current.timelines[cutId])[0].shots[0].videoTakeId,
  ).toBe(take.id);
  const sceneAlternative = await branch(scene.id);
  current = await activate(sceneAlternative.id);
  expect(timelineScenes(current.timelines[cutId])).toHaveLength(1);
  expect(timelineScenes(current.timelines[cutId])[0].sceneId).toBe(
    sceneAlternative.sceneId,
  );
  current = await activate(scene.id);
  expect(
    timelineScenes(current.timelines[cutId])[0].shots[0].videoTakeId,
  ).toBe(take.id);
  current = await activate('node_story_02');
  expect(current.activeStoryId).toBe('node_story_02');
  expect(current.activeScriptId).toBeUndefined();
  current = await activate('node_story_01');
  expect(current.activeScriptId).toBe(script.id);
  expect(current.nodes[take.id].parentId).toBe(shot.id);
});
