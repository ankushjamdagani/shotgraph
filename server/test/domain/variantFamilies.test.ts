import { expect, it } from 'vitest';
import { activeLook, isActiveVariant, storyScript } from '../../src/domain/activeChoices.js';
import { replacementVariant, variantFamily } from '../../src/domain/variantFamilies.js';

const film = () => {
  const list = [
    { id: 'idea', stage: 'ideation' },
    { id: 'a', stage: 'story', parentId: 'idea' }, { id: 'b', stage: 'story', parentId: 'idea' }, { id: 'c', stage: 'story', parentId: 'idea' },
    { id: 'a1', stage: 'script', parentId: 'a', type: 'script' }, { id: 'a2', stage: 'script', parentId: 'a' }, { id: 'b1', stage: 'script', parentId: 'b' },
    { id: 'warm', stage: 'treatment' }, { id: 'cold', stage: 'treatment' },
    { id: 's', stage: 'scene', parentId: 'a1' }, { id: 's2', stage: 'scene', parentId: 'a1', versionOfId: 's', variantFamilyId: 's' },
    { id: 'p', stage: 'previs', parentId: 's' }, { id: 'p2', stage: 'previs', parentId: 's', versionOfId: 'p', variantFamilyId: 'p' },
    { id: 'shot', stage: 'shot', parentId: 'p' }, { id: 'take', stage: 'footage', parentId: 'shot' }, { id: 'take2', stage: 'footage', parentId: 'shot' },
    { id: 'song', stage: 'sound' },
  ].map(node => ({ title: node.id, artifacts: {}, ...node }));
  return {
    nodes: Object.fromEntries(list.map(node => [node.id, node])) as any,
    activeStoryId: 'a', activeScriptId: 'a1', activeWorkingCutId: 'cut',
    edges: { one: { type: 'treatment', sourceNodeId: 'cold', targetNodeId: 'a' }, two: { type: 'treatment', sourceNodeId: 'warm', targetNodeId: 'b' } },
    variantChoices: { b: { script: 'b1' }, cut: { s: 's2', p: 'p2' } } as Record<string, Record<string, string>>,
    timelines: { cut: { takes: { shot: 'take2' } } },
  };
};
const ids = (list: { id: string }[]) => list.map(node => node.id);

it('counts every story, every look, and the scripts of one story as variants of each other', () => {
  const { nodes } = film();
  expect(ids(variantFamily(nodes, 'b'))).toEqual(['a', 'b', 'c']);
  expect(ids(variantFamily(nodes, 'cold'))).toEqual(['warm', 'cold']);
  expect(ids(variantFamily(nodes, 'a2'))).toEqual(['a1', 'a2']);
  expect(ids(variantFamily(nodes, 'b1'))).toEqual(['b1']);
});

it('knows the one in use at every step, on its own branch', () => {
  const project = film();
  const used = Object.keys(project.nodes).filter(id => isActiveVariant(project, id));
  expect(used).toEqual(['a', 'a1', 'b1', 'cold', 's2', 'p2', 'take2']);
  expect(isActiveVariant(project, 'song')).toBeUndefined();
  expect(activeLook(project, 'b')?.id).toBe('warm');
  expect(storyScript(project, 'c')).toBeUndefined();
});

it('hands over to the next variant that stays, else the one before', () => {
  const { nodes } = film();
  expect(replacementVariant(nodes, 'a')?.id).toBe('b');
  expect(replacementVariant(nodes, 'c')?.id).toBe('b');
  expect(replacementVariant(nodes, 'b', new Set(['b', 'c']))?.id).toBe('a');
  expect(replacementVariant(nodes, 'b1')).toBeUndefined();
});
