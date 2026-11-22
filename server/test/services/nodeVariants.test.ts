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
  variantLabel,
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
        node('sound', 'voice'),
        node('soundB', 'voice', { versionOfId: 'sound' }),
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
    workingCutSequence: {
      version: 1,
      originalByScript: { script: 'cut' },
      cuts: {
        cut: {
          scriptId: 'script',
          layers: [
            {
              id: 'audio',
              nodeId: 'sound',
              kind: 'sound',
              offsetSec: 0,
              durationSec: 3,
            },
          ],
          scenes: [
            {
              sceneId: 'scene',
              shots: [
                {
                  placementId: 'slot',
                  shotId: 'shot',
                  videoTakeId: 'take',
                  durationSec: 3,
                  trimStartSec: 1,
                },
              ],
            },
          ],
        },
        other: {
          scriptId: 'script',
          layers: [
            {
              id: 'audio',
              nodeId: 'sound',
              kind: 'sound',
              offsetSec: 0,
              durationSec: 3,
            },
          ],
          scenes: [],
        },
      },
    },
  } as unknown as FilmProject;
}

test('switching shot variants preserves the placement and restores each choice and trim', () => {
  const p = fixture();
  activateNodeVariant(p, 'shotB');
  expect(p.workingCutSequence!.cuts.cut.scenes[0].shots[0]).toEqual({
    shotId: 'shotB',
    placementId: 'slot',
    durationSec: 3,
    trimStartSec: 0,
  });
  activateNodeVariant(p, 'shot');
  expect(p.workingCutSequence!.cuts.cut.scenes[0].shots[0]).toMatchObject({
    shotId: 'shot',
    videoTakeId: 'take',
    trimStartSec: 1,
    placementId: 'slot',
  });
  expect(p.nodes.take.parentId).toBe('shot');
});
test('switching a scene replaces its slot and restores the earlier assembly', () => {
  const p = fixture();
  activateNodeVariant(p, 'sceneB');
  expect(p.workingCutSequence!.cuts.cut.scenes).toEqual([
    { sceneId: 'sceneB', shots: [] },
  ]);
  activateNodeVariant(p, 'scene');
  expect(p.workingCutSequence!.cuts.cut.scenes[0].shots[0].videoTakeId).toBe(
    'take',
  );
});
test('source selection changes the current cut and preserves independent cuts', () => {
  const p = fixture();
  activateNodeVariant(p, 'soundB');
  expect(p.workingCutSequence!.cuts.cut.layers[0].nodeId).toBe('soundB');
  expect(p.workingCutSequence!.cuts.other.layers[0].nodeId).toBe('sound');
});
test('multiple shot placements require an explicit target', () => {
  const p = fixture();
  const shots = p.workingCutSequence!.cuts.cut.scenes[0].shots;
  shots.push({ ...shots[0], placementId: 'slot2' });
  expect(() => activateNodeVariant(p, 'shotB')).toThrow(
    'Choose a timeline placement',
  );
  activateNodeVariant(p, 'shotB', { placementId: 'slot2' });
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
  const placement = p.workingCutSequence!.cuts.cut.scenes[0].shots[0];
  placement.layers = [
    {
      id: 'title',
      nodeId: 'sound',
      kind: 'sound',
      offsetSec: 0,
      durationSec: 2,
    },
  ];
  activateNodeVariant(p, 'shotB');
  expect(placement.layers?.[0].id).toBe('title');
  activateNodeVariant(p, 'shot');
  expect(placement.layers?.[0].id).toBe('title');
});
test('returning to a story restores its selected script and cut', () => {
  const p = fixture();
  p.nodes.otherCut = {
    ...p.nodes.script,
    id: 'otherCut',
    type: 'director.working_cut',
    stage: 'assembly',
    parentId: 'script',
  };
  p.workingCutSequence!.cuts.otherCut = structuredClone(
    p.workingCutSequence!.cuts.cut,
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
  expect(p.workingCutSequence!.cuts.cut.layers[0].nodeId).toBe('sound');
  expect(p.nodes.shot.isStale).toBe(true);
});
test('planning can select a shot variant before it is placed in a cut', () => {
  const p = fixture();
  p.workingCutSequence!.cuts.cut.scenes[0].shots = [];
  activateNodeVariant(p, 'shotB');
  expect(p.variantChoices?.cut.shot).toBe('shotB');
  expect(p.workingCutSequence!.cuts.cut.scenes[0].shots).toEqual([]);
});
