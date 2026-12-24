import { evaluateProjectReadiness } from '../../src/domain/readiness.js';
import {emptyTimeline} from '../../src/domain/timeline.js';
import { test, expect } from 'vitest';
import type {
  FilmProject,
  VersionNode,
} from '../../src/services/projectService.js';
import {
  activateNodeVariant,
  leaveDeletedVariants,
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
      cut:{...emptyTimeline(24),sequence:[{id:'slot',shotId:'shot',sceneId:'scene',sourceId:'take',frames:72,sourceStartSec:1,volume:1}],lanes:[{id:'sound',name:'Audio',kind:'sound',volume:1,muted:false}],layers:[{id:'audio',nodeId:'sound',kind:'sound',laneId:'sound',startFrame:0,frames:72,sourceStartSec:0,x:50,y:50,scale:1,opacity:1,volume:1,fadeInFrames:0,fadeOutFrames:0}]},
      other:{...emptyTimeline(24),lanes:[{id:'sound',name:'Audio',kind:'sound',volume:1,muted:false}],layers:[{id:'audio',nodeId:'sound',kind:'sound',laneId:'sound',startFrame:0,frames:72,sourceStartSec:0,x:50,y:50,scale:1,opacity:1,volume:1,fadeInFrames:0,fadeOutFrames:0}]},
    },
  } as unknown as FilmProject;
}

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
  p.timelines.cut.filmSources = [];
  Object.assign(p.timelines.otherCut, { filmSources: [], filmScriptId: 'script' });
  activateNodeVariant(p, 'otherCut');
  activateNodeVariant(p, 'storyB');
  // Story B has no Script, so no film of its own yet.
  expect(p.activeScriptId).toBeUndefined();
  expect(p.activeWorkingCutId).toBeUndefined();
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
test('coverage reports each distinct placed Shot Variant once', () => {
  const p = fixture();
  const [slot] = p.timelines.cut.sequence;
  p.timelines.cut.sequence.push({ ...slot, id: 'slot2' }, { ...slot, id: 'slot3' });
  p.timelines.cut.sequence[1] = { ...slot, id: 'slot2', shotId: 'shotB', sourceId: undefined };
  expect(evaluateProjectReadiness(p).items
    .filter(item => item.id.startsWith('no-real-take:')).map(item => item.nodeId)).toEqual(['shot', 'shotB']);
});

/** Two cuts of the same script, each with one clip of `scene`. */
function twoCuts() {
  const p = fixture();
  p.timelines.cut.filmScriptId = 'script';
  p.timelines.cut2 = structuredClone(p.timelines.cut);
  for (const [id, from] of [['previs', 'scene'], ['previs2', 'scene'], ['previsB', 'sceneB']]) {
    p.nodes[id] = { ...structuredClone(p.nodes.scene), id, stage: 'previs', parentId: from, sceneId: p.nodes[from].sceneId,
      ...(id === 'previs2' ? { versionOfId: 'previs' } : {}) };
  }
  return p;
}
test('deleting the scene every cut plays hands each cut over to the one that stays', () => {
  const p = twoCuts();
  expect(p.timelines.cut2.sequence.every((clip) => clip.sceneId === 'scene')).toBe(true);
  leaveDeletedVariants(p, new Set(['scene', 'previs', 'previs2']));
  for (const cut of ['cut', 'cut2']) {
    expect(p.timelines[cut].sequence).toHaveLength(1);
    expect(p.timelines[cut].sequence[0].sceneId).toBe('sceneB');
  }
  expect(p.activeWorkingCutId).toBe('cut');
});
test('deleting a previs leaves a cut that plays another version of its scene alone', () => {
  const p = twoCuts();
  p.activeWorkingCutId = 'cut2';
  activateNodeVariant(p, 'previs2');
  activateNodeVariant(p, 'previs');
  activateNodeVariant(p, 'sceneB');
  p.activeWorkingCutId = 'cut';
  const before = structuredClone(p.timelines.cut2.sequence);
  leaveDeletedVariants(p, new Set(['previs']));
  expect(p.timelines.cut2.sequence).toEqual(before);
});
test('a take without video cannot be put in the film', () => {
  const p = fixture();
  p.nodes.empty = { ...p.nodes.take, id: 'empty', type: 'source.video', artifacts: {} };
  const before = structuredClone(p.timelines);
  expect(() => activateNodeVariant(p, 'empty')).toThrow('This take has no video yet.');
  expect(p.timelines).toEqual(before);
});
