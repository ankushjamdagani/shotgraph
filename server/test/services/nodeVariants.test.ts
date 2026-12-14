import { evaluateProjectReadiness } from '../../src/domain/readiness.js';
import {emptyTimeline,layerFrames} from '../../src/domain/timeline.js';
import { test, expect } from 'vitest';
import type {
  FilmProject,
  VersionNode,
} from '../../src/services/projectService.js';
import {
  activateNodeVariant,
} from '../../src/services/nodeVariants.js';
import {
  variantFamily,
} from '../../src/domain/variantFamilies.js';
function fixture(): FilmProject {
  const node = (
    id: string,
    stage: VersionNode['stage'],
    extra: Partial<VersionNode> = {},
  ) =>
    ({
      id,
      stage,
      title: id,
      parentId: null,
      artifacts: {},
      metadata: { createdAt: 'now', status: 'ready' },
      ...extra,
    }) as VersionNode;
  return {
    id: 'p',
    fps: 24,
    activeScriptId: 'script',
    activeStoryId: 'story',
    activeWorkingCutId: 'cut',
    activeCut: {},
    nodes: Object.fromEntries(
      [
        node('idea', 'ideation'),
        node('story', 'story', { parentId: 'idea' }),
        node('storyB', 'story', { parentId: 'idea' }),
        node('script', 'script', { parentId: 'story' }),
        node('scene', 'scene', { sceneId: 'scene', parentId: 'script' }),
        node('sceneB', 'scene', {
          sceneId: 'sceneB',
          parentId: 'script',
          versionOfId: 'scene',
        }),
        node('shot', 'shot', { sceneId: 'scene', parentId: 'scene' }),
        node('shotB', 'shot', {
          sceneId: 'scene',
          parentId: 'scene',
          versionOfId: 'shot', variantFamilyId: 'shot',
        }),
        node('take', 'footage', {
          sceneId: 'scene',
          shotId: 'shot',
          parentId: 'shot',
        }),
        node('sound', 'sound', { type: 'source.audio' }),
        node('soundB', 'sound', { type: 'source.audio', versionOfId: 'sound' }),
      ].map((n) => [n.id, n]),
    ),
    scenes: [
      {
        id: 'scene',
        scriptId: 'script',
        name: 'Scene',
        order: 1,
        targetDurationSec: 5,
        shots: [],
      },
      {
        id: 'sceneB',
        scriptId: 'script',
        name: 'Scene B',
        order: 2,
        targetDurationSec: 5,
        shots: [],
      },
    ],
    timelines:{
      cut:{...emptyTimeline('video',24),sequence:[{id:'slot',shotId:'shot',sceneId:'scene',sourceId:'take',frames:72,sourceStartSec:1,volume:1}],lanes:[{id:'sound',name:'Audio',kind:'sound',volume:1,muted:false}],layers:[{id:'audio',nodeId:'sound',kind:'sound',laneId:'sound',startFrame:0,frames:72,sourceStartSec:0,x:50,y:50,scale:1,opacity:1,volume:1,fadeInFrames:0,fadeOutFrames:0}]},
      other:{...emptyTimeline('video',24),lanes:[{id:'sound',name:'Audio',kind:'sound',volume:1,muted:false}],layers:[{id:'audio',nodeId:'sound',kind:'sound',laneId:'sound',startFrame:0,frames:72,sourceStartSec:0,x:50,y:50,scale:1,opacity:1,volume:1,fadeInFrames:0,fadeOutFrames:0}]},
    },
  } as unknown as FilmProject;
}

test('switching shot variants preserves the placement and restores each choice and trim', () => {
  const p = fixture();
  activateNodeVariant(p, 'shotB');
  expect(p.timelines.cut.sequence[0]).toMatchObject({
    shotId: 'shotB',
    id: 'slot',
    frames:72,
    sourceStartSec: 0,
  });
  activateNodeVariant(p, 'shot');
  expect(p.timelines.cut.sequence[0]).toMatchObject({
    shotId: 'shot',
    sourceId: 'take',
    sourceStartSec: 1,
    id: 'slot',
  });
  expect(p.nodes.take.parentId).toBe('shot');
});
test('switching a scene replaces its slot and restores the earlier assembly', () => {
  const p = fixture();
  activateNodeVariant(p, 'sceneB');
  expect(p.timelines.cut.sequence[0]).toMatchObject({sceneId:'sceneB'});
  activateNodeVariant(p, 'scene');
  expect(p.timelines.cut.sequence[0].sourceId).toBe(
    'take',
  );
});
test('source selection changes the current cut and preserves independent cuts', () => {
  const p = fixture();
  activateNodeVariant(p, 'soundB');
  expect(p.timelines.cut.layers[0].nodeId).toBe('soundB');
  expect(p.timelines.other.layers[0].nodeId).toBe('sound');
});
test('multiple shot placements require an explicit target', () => {
  const p = fixture();
  const shots = p.timelines.cut.sequence;
  shots.push({ ...shots[0], id: 'slot2' });
  expect(() => activateNodeVariant(p, 'shotB')).toThrow(
    'Choose a timeline placement',
  );
  activateNodeVariant(p,'shotB',{placementId:'slot2'});
  expect(shots.map((s) => s.shotId)).toEqual(['shot', 'shotB']);
});
test('Idea cannot be activated as a variant and independent shots remain independent', () => {
  const p = fixture();
  expect(() => activateNodeVariant(p, 'idea')).toThrow('one Idea');
  p.nodes.independent = { ...p.nodes.shot, id: 'independent' };
  expect(variantFamily(p.nodes, 'shot').map((n) => n.id)).toEqual([
    'shot',
    'shotB',
  ]);
});

test('family identity survives deletion of its original node', () => {
  const p = fixture();
  p.nodes.shotC = { ...p.nodes.shotB, id: 'shotC' };
  delete p.nodes.shot;
  p.nodes.shotB.versionOfId = undefined;
  p.nodes.shotC.versionOfId = undefined;
  expect(variantFamily(p.nodes, 'shotB').map((n) => n.id)).toEqual([
    'shotB',
    'shotC',
  ]);
  expect(p.nodes.shotB.variantFamilyId).toBe('shot');
});
test('attached layers stay with the timeline slot when changing a shot direction', () => {
  const p = fixture();
  p.timelines.cut.layers.push(layerFrames(p.timelines.cut,
    {
      id: 'title',
      nodeId: 'sound',
      kind: 'sound',
      offsetSec: 0,
      durationSec: 2,
    },'slot'));
  activateNodeVariant(p, 'shotB');
  expect(p.timelines.cut.layers[1]?.id).toBe('title');
  activateNodeVariant(p, 'shot');
  expect(p.timelines.cut.layers[1]?.id).toBe('title');
});
test('returning to a story restores its selected script and cut', () => {
  const p = fixture();
  p.nodes.otherCut = {
    ...p.nodes.script,
    id: 'otherCut',
    type: 'editor.video',
    stage: 'assembly',
    parentId: 'script',
  };
  p.timelines.otherCut = structuredClone(
    p.timelines.cut,
  );
  p.activeWorkingCutId = 'otherCut';
  activateNodeVariant(p, 'storyB');
  activateNodeVariant(p, 'story');
  expect(p.activeScriptId).toBe('script');
  expect(p.activeWorkingCutId).toBe('otherCut');
});
test('shared source selection only changes the requested consumer', () => {
  const p = fixture();
  p.nodes.consumer = { ...p.nodes.shot, id: 'consumer' };
  p.edges = {
    one: {
      id: 'one',
      sourceNodeId: 'sound',
      targetNodeId: 'shot',
      sourcePortId: 'audio',
      targetPortId: 'audio',
    },
    two: {
      id: 'two',
      sourceNodeId: 'sound',
      targetNodeId: 'consumer',
      sourcePortId: 'audio',
      targetPortId: 'audio',
    },
  };
  activateNodeVariant(p, 'soundB', { consumerId: 'shot' });
  expect(p.edges.one.sourceNodeId).toBe('soundB');
  expect(p.edges.two.sourceNodeId).toBe('sound');
  expect(p.timelines.cut.layers[0].nodeId).toBe('sound');
  expect(p.edges.one.sourceNodeId).toBe('soundB');
});
test('planning can select a shot variant before it is placed in a cut', () => {
  const p = fixture();
  p.timelines.cut.sequence = [];
  activateNodeVariant(p, 'shotB');
  expect(p.variantChoices?.cut.shot).toBe('shotB');
  expect(p.timelines.cut.sequence).toEqual([]);
});

test('coverage reports each distinct placed Shot Variant regardless of the family choice', () => {
  const p = fixture();
  const [slot] = p.timelines.cut.sequence;
  p.timelines.cut.sequence.push({ ...slot, id: 'slot2' }, { ...slot, id: 'slot3' });
  p.variantChoices = { cut: { shot: 'shot' } };
  activateNodeVariant(p, 'shotB', { placementId: 'slot2' });
  expect(evaluateProjectReadiness(p).items
    .filter(item => item.id.startsWith('no-real-take:')).map(item => item.nodeId)).toEqual(['shot', 'shotB']);
  expect(p.variantChoices.cut.shot).toBe('shot');
});
