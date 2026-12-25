import { describe, expect, it } from 'vitest';
import { castSignature, resolveNodeAssets } from '../../../../server/src/domain/assets';
import { applyNameChoice } from '../../../../server/src/domain/nameChoices';
import { nameIndex, suggestNames } from '../../../../server/src/domain/nameSuggestions';
import { activeSceneNode, sceneNames } from '../../../../server/src/domain/sceneNames';
import type { ScreenplayScene } from '../../../../server/src/domain/screenplay';
import type { FilmProject } from '../../types';
import type { PipelineFlowModel } from '../writing/pipelineFlowModel';
import { choiceFor, effectText, linkEffect, nameGroups, undoOf } from './nameChecks';

const asset = (id: string, name: string) => ({ id, name, category: 'character', variants: [{ id: 'v' }], defaultVariantId: 'v' });
const scene = (id: string, ...lines: string[]) =>
  ({ id, elements: lines.map((description, at) => ({ id: `${id}${at}`, kind: 'action', description })) }) as unknown as ScreenplayScene;

function film() {
  const scenes = [scene('a', 'The Tiny Kitten sleeps.', 'The kitten wakes.'), scene('b', 'The kitten runs from Alex.', 'Alex stops.')];
  const project = {
    assets: { kitten: asset('kitten', 'The Tiny Kitten'), chef: asset('chef', 'Alex'), pilot: asset('pilot', 'Alex') },
    nodes: {
      script: { id: 'script', stage: 'script', artifacts: { scenes } },
      sa: { id: 'sa', stage: 'scene', parentId: 'script', artifacts: { scriptSceneId: 'a' }, shotList: [{ id: 'pa' }] },
      sb: { id: 'sb', stage: 'scene', parentId: 'script', artifacts: { scriptSceneId: 'b' }, shotList: [{ id: 'pb' }] },
      shot: { id: 'shot', stage: 'shot', parentId: 'sb', shotPlanId: 'pb', keyframes: { approval: {} } },
    },
  } as unknown as FilmProject;
  project.nodes.shot.keyframes!.approval!.castSignature = castSignature(resolveNodeAssets(project, 'shot'));
  const flow = { scenes: [
    { index: 0, sceneNode: project.nodes.sa, shots: [] },
    { index: 1, sceneNode: project.nodes.sb, shots: [{ shotNode: project.nodes.shot }] },
  ] } as unknown as PipelineFlowModel;
  const index = nameIndex(Object.values(project.assets!));
  const groups = () => nameGroups(scenes, index, (entry) => sceneNames(project, activeSceneNode(project, 'script', entry.id), entry, project.nodes.script));
  const place = { scriptId: 'script', sceneId: 'b', elementId: 'b0', sceneIndex: 1 };
  return { scenes, project, flow, index, groups, place };
}

describe('names to check', () => {
  it('asks once for the same words, and once in each scene for a shared name', () => {
    const { project, groups } = film();
    expect(groups().map(({ key }) => key)).toEqual(['the kitten', 'b0/alex']);
    const answer = { kind: 'means', scriptId: 'script', sceneId: 'b', words: 'Alex', assetId: 'chef' } as const;
    applyNameChoice(project, { ...answer, elementId: 'b0' });
    expect(groups().map(({ key }) => key)).toEqual(['the kitten', 'b1/alex']);
    applyNameChoice(project, answer);
    expect(groups().map(({ key }) => key)).toEqual(['the kitten']);
  });

  it('says what linking changes, and changes nothing itself', () => {
    const { scenes, project, flow, index, place } = film();
    const [suggestion] = suggestNames('The kitten wakes.', index);
    const effect = linkEffect(project, flow, { ...choiceFor(suggestion, 'kitten', place), assetId: 'kitten' }, 'script', scenes);
    expect(effect).toEqual({ links: 2, scenes: [2], shots: 1 });
    expect(effectText('The Tiny Kitten', effect)).toBe('Adds The Tiny Kitten to scene 2. 1 approved shot will ask for a look before a take is made.');
    expect(project.assets!.kitten.aliases).toBeUndefined();
  });

  it('counts the approved shots for a shared name in a scene and in one line', () => {
    const { scenes, project, flow, index, place } = film();
    const [suggestion] = suggestNames('Alex stops.', index);
    const effect = (span: 'scene' | 'line') => linkEffect(project, flow, { ...choiceFor(suggestion, 'pilot', place, span), assetId: 'pilot' }, 'script', scenes);
    expect(effect('scene')).toEqual({ links: 2, scenes: [2], shots: 1 });
    expect(effect('line')).toEqual({ links: 1, scenes: [2], shots: 1 });
    expect(project.nodes.script.nameAnswers).toBeUndefined();
  });

  it('undoes an answer back to the one before', () => {
    const { project, index, place } = film();
    const [suggestion] = suggestNames('Alex stops.', index);
    const first = choiceFor(suggestion, 'pilot', place);
    expect(undoOf(project, first)).toMatchObject({ kind: 'restore', answers: [{ assetId: null }] });
    applyNameChoice(project, first);
    const second = choiceFor(suggestion, 'chef', place);
    const undo = undoOf(project, second);
    applyNameChoice(project, second);
    applyNameChoice(project, undo);
    expect(project.nodes.script.nameAnswers).toEqual([{ sceneId: 'b', words: 'Alex', assetId: 'pilot' }]);
  });

  it('undoes an answer back to a line that meant someone deleted', () => {
    const { project, index, place } = film();
    const [suggestion] = suggestNames('Alex stops.', index);
    const gone = [{ sceneId: place.sceneId, elementId: place.elementId, words: 'Alex', assetId: 'deleted' }];
    for (const span of ['line', 'scene'] as const) {
      project.nodes.script.nameAnswers = gone;
      const choice = choiceFor(suggestion, 'chef', place, span);
      const undo = undoOf(project, choice);
      applyNameChoice(project, choice);
      expect(project.nodes.script.nameAnswers).not.toEqual(gone);
      applyNameChoice(project, undo);
      expect(project.nodes.script.nameAnswers).toEqual(gone);
    }
  });

  it('says why words cannot be linked', () => {
    const { project, flow } = film();
    expect(linkEffect(project, flow, { kind: 'link', assetId: 'kitten', words: 'Alex' }, 'script', []).refused).toBe('"Alex" already means Alex.');
  });
});
