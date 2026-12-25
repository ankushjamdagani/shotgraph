import { findAssetMentions } from '../../../../server/src/domain/assetMentions';
import { castSignature, resolveNodeAssets } from '../../../../server/src/domain/assets';
import { applyNameChoice, replacedAnswers, type NameChoice } from '../../../../server/src/domain/nameChoices';
import { suggestNames, type NameIndex, type NameSuggestion } from '../../../../server/src/domain/nameSuggestions';
import { activeSceneNode, sceneNames, type SceneNames } from '../../../../server/src/domain/sceneNames';
import type { ScreenplayScene } from '../../../../server/src/domain/screenplay';
import type { FilmProject } from '../../types';
import type { PipelineFlowModel } from '../writing/pipelineFlowModel';
import type { NamePlace } from './hoverCards';

/** One question: the same words everywhere in the script, or a shared name in one scene. */
export interface NameGroup {
  key: string;
  at: { sceneIndex: number; elementId: string; start: number };
}

export function nameGroups(scenes: readonly ScreenplayScene[], index: NameIndex, namesOf: (scene: ScreenplayScene) => SceneNames): NameGroup[] {
  const groups = new Map<string, NameGroup>();
  scenes.forEach((scene, sceneIndex) => scene.elements.forEach((el) => {
    if (el.kind !== 'action') return;
    for (const { key, start, reason } of suggestNames(el.description, index, namesOf(scene).line(el.id))) {
      const shared = reason === 'shared';
      const group = shared ? `${scene.id}/${key}` : key;
      // A line can be answered alone; the scene's next line is then another question.
      if (!groups.has(group)) groups.set(group, { key: shared ? `${el.id}/${key}` : key, at: { sceneIndex, elementId: el.id, start } });
    }
  }));
  return [...groups.values()];
}

/** The answer that gives the words to an asset: a shared name for a scene or one line, other words for the whole film. */
export const choiceFor = (suggestion: NameSuggestion, assetId: string, place: NamePlace, span: 'scene' | 'line' = 'scene'): NameChoice =>
  (suggestion.reason !== 'shared' ? { kind: 'link', assetId, words: suggestion.words } : {
    kind: 'means', scriptId: place.scriptId, sceneId: place.sceneId, ...(span === 'line' ? { elementId: place.elementId } : {}),
    words: suggestion.words, assetId,
  });

/** Takes a choice back: the answers it replaced return. */
export function undoOf(project: FilmProject, choice: NameChoice): NameChoice {
  if (choice.kind === 'link') return { ...choice, kind: 'unlink' };
  if (choice.kind === 'ignore') return { ...choice, kind: 'ask' };
  if (choice.kind !== 'means') return choice;
  const { scriptId, sceneId, words, elementId } = choice;
  const before = replacedAnswers(project, choice).map((answer) => ({ ...(answer.elementId ? { elementId: answer.elementId } : {}), assetId: answer.assetId }));
  const own = before.some((answer) => answer.elementId === elementId) ? [] : [{ ...(elementId ? { elementId } : {}), assetId: null }];
  return { kind: 'restore', scriptId, sceneId, words, answers: [...before, ...own] };
}

export interface LinkEffect {
  /** Places in the script that will link to it. */
  links: number;
  /** Numbers of the scenes it joins. */
  scenes: number[];
  /** Approved shots whose cast changes, which ask for a look. */
  shots: number;
  /** Why it cannot be done. */
  refused?: string;
}

/** What a choice would do, by doing it to a copy. `scenes` is the script as it is written now. */
export function linkEffect(
  project: FilmProject, flow: PipelineFlowModel, choice: NameChoice & { assetId: string }, scriptId: string, scenes: readonly ScreenplayScene[],
): LinkEffect {
  const { assetId } = choice;
  const after = { ...project, assets: { ...project.assets }, nodes: { ...project.nodes } };
  try {
    applyNameChoice(after, choice);
  } catch (error) {
    return { links: 0, scenes: [], shots: 0, refused: (error as Error).message };
  }
  const count = (from: FilmProject) => scenes.reduce((sum, scene) => {
    const names = sceneNames(from, activeSceneNode(from, scriptId, scene.id), scene, from.nodes[scriptId]);
    return sum + scene.elements.reduce((inScene, el) => inScene + (el.kind !== 'action' ? 0
      : findAssetMentions(el.description, Object.values(from.assets ?? {}), names.line(el.id)).filter((mention) => mention.assetId === assetId).length), 0);
  }, 0);
  const has = (from: FilmProject, nodeId: string) => resolveNodeAssets(from, nodeId).some(({ asset }) => asset.id === assetId);
  const signature = (from: FilmProject, nodeId: string) => castSignature(resolveNodeAssets(from, nodeId));
  return {
    links: count(after) - count(project),
    scenes: flow.scenes.flatMap(({ index, sceneNode }) =>
      (sceneNode && !has(project, sceneNode.id) && has(after, sceneNode.id) ? [index + 1] : [])),
    shots: flow.scenes.flatMap((scene) => scene.shots).filter(({ shotNode }) => {
      const approved = shotNode?.keyframes?.approval?.castSignature;
      return shotNode && approved !== undefined && approved === signature(project, shotNode.id) && approved !== signature(after, shotNode.id);
    }).length,
  };
}

export function effectText(name: string, { scenes, shots }: LinkEffect): string {
  const list = scenes.length > 1 ? `scenes ${scenes.slice(0, -1).join(', ')} and ${scenes.at(-1)}` : `scene ${scenes[0]}`;
  return [
    scenes.length > 0 && `Adds ${name} to ${list}.`,
    shots > 0 && `${shots} approved ${shots === 1 ? 'shot' : 'shots'} will ask for a look before a take is made.`,
  ].filter(Boolean).join(' ');
}
