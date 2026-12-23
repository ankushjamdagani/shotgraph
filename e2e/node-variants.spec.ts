import {timelineScenes,replaceTimelineScenes} from '../server/src/domain/timeline';
import { createShotFromPanel, test, expect, writeScriptScenes } from './fixtures';

test('node families retain independent branches and show only the selected upstream choice', async ({
  page,
  request,
  scratch,
}, info) => {
  const created = await request.post('/api/projects/create', {
    data: {
      basePresetId: 'naturalist_doc',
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
  const scene = (await writeScriptScenes(request, base, script.id, [{ id: 'sc_01', name: 'Scene 01' }])).sc_01;
  const shot = await createShotFromPanel(request, base, scene.id, 'Shot 01');
  const take = await node('footage', shot.id, 'Take A');
  const editor={id:(await (await request.post(base+'/film-timeline')).json()).project.activeWorkingCutId as string};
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
  const blocked = await request.post('/api/tree/branch', {
    data: { projectId: p.id, parentNodeId: shot.id, versionLabel: 'Alternative', prompt: 'Alternative direction' },
  });
  expect(blocked.status()).toBe(409);
  current = await snapshot();
  const cutId = current.activeWorkingCutId;
  expect(timelineScenes(current.timelines[cutId])[0].shots[0].videoTakeId).toBe(take.id);
  await page.goto('/?projectId=' + p.id + '&workspace=nodes');
  const shotCard = page.locator(`.react-flow__node[data-id="${shot.id}"]`);
  await expect(shotCard.getByRole('button', { name: 'Create variant', exact: true })).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.screenshot({ path: info.outputPath('node-variants.png') });
  await page.getByRole('button', { name: 'Switch to light theme (Paper)', exact: true }).click();
  await page.screenshot({ path: info.outputPath('node-variants-paper.png') });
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
  // The wizard creates the first Story; the second is a variant of it.
  const secondStory = await branch('node_story_01');
  expect(secondStory.versionOfId).toBe('node_story_01');
  current = await activate(secondStory.id);
  expect(current.activeStoryId).toBe(secondStory.id);
  expect(current.activeScriptId).toBeUndefined();
  current = await activate('node_story_01');
  expect(current.activeScriptId).toBe(script.id);
  expect(current.nodes[take.id].parentId).toBe(shot.id);
});
