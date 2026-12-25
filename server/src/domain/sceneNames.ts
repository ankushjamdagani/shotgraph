import { z } from 'zod';
import { activeScenes } from './activeChoices.js';
import { findAssetMentions, nameKey, type NameMeaning } from './assetMentions.js';
import type { AssetNodeLike, AssetProjectLike, AssetScriptSceneLike } from './assets.js';

/** Whom the user meant by a shared name in a scene, or with `elementId` in one line. Kept on the Script node. */
export const nameAnswerSchema = z.object({
  sceneId: z.string().min(1), elementId: z.string().min(1).optional(),
  words: z.string().trim().min(1).max(80), assetId: z.string().min(1),
}).strict();
export type NameAnswer = z.infer<typeof nameAnswerSchema>;

export interface SceneNames {
  /** For a line, or without an id for text that belongs to the whole scene. */
  line(elementId?: string): NameMeaning;
  /** No name is shared and nothing was answered, so every text can be read the plain way. */
  plain: boolean;
}

/** The text that puts assets in a scene. Dialogue is left out: people talk about those who are absent. */
export function sceneTexts(scene: AssetNodeLike | undefined, source: AssetScriptSceneLike | undefined): Array<{ elementId?: string; text: string }> {
  return [
    ...(source?.elements ?? []).filter((el) => el.kind === 'action').map((el) => ({ elementId: el.id, text: el.description })),
    ...[...(scene?.artifacts?.environment?.practicals ?? []), scene?.artifacts?.continuity?.enteringState, scene?.artifacts?.continuity?.exitingState]
      .map((text) => ({ text })),
  ].filter((entry): entry is { elementId?: string; text: string } => Boolean(entry.text));
}

function hasSharedName(project: AssetProjectLike): boolean {
  const owners = new Map<string, string>();
  return Object.values(project.assets ?? {}).some((asset) => [asset.name, ...(asset.aliases ?? [])].some((name) => {
    const owner = owners.get(nameKey(name));
    owners.set(nameKey(name), asset.id);
    return owner !== undefined && owner !== asset.id;
  }));
}

/**
 * What shared names mean in a scene: the answer for the line, else for the scene, else the only one of them who is in
 * the scene for another reason. `source` may be a draft; `script` is then the Script it belongs to.
 */
export function sceneNames(
  project: AssetProjectLike, scene: AssetNodeLike | undefined, source: AssetScriptSceneLike | undefined,
  script: AssetNodeLike | undefined = project.nodes[scene?.parentId ?? ''],
): SceneNames {
  const assets = project.assets ?? {};
  const answers = (script?.nameAnswers ?? []).filter((answer) => source && answer.sceneId === source.id);
  const answerFor = (key: string, elementId: string | undefined) => {
    const all = answers.filter((answer) => nameKey(answer.words) === key);
    return (elementId ? all.find((answer) => answer.elementId === elementId) : undefined) ?? all.find((answer) => !answer.elementId);
  };
  const goneIn = (elementId: string | undefined) => new Set(answers.map((answer) => nameKey(answer.words)).filter((key) => {
    const answer = answerFor(key, elementId);
    return answer && !assets[answer.assetId];
  }));

  let present: Set<string> | undefined;
  /** Speakers, the place, what was bound by hand, and other names that only one asset has. Never a shared name itself. */
  const inScene = () => {
    if (present) return present;
    present = new Set([
      source?.locationId, scene?.keptLocationId,
      ...(source?.elements ?? []).map((el) => el.speakerId),
      ...(scene?.assetBindings ?? []).map((binding) => binding.assetId),
      ...sceneTexts(scene, source).flatMap(({ elementId, text }) =>
        findAssetMentions(text, Object.values(assets), { of: () => undefined, gone: goneIn(elementId) }).map((mention) => mention.assetId)),
    ].filter((id): id is string => Boolean(id)));
    for (const id of scene?.excludedAssetIds ?? []) present.delete(id);
    return present;
  };

  const lines = new Map<string | undefined, NameMeaning>();
  return {
    plain: answers.length === 0 && !hasSharedName(project),
    line(elementId) {
      const known = lines.get(elementId);
      if (known) return known;
      const gone = goneIn(elementId);
      const meaning: NameMeaning = {
        gone,
        of(key, assetIds) {
          if (gone.has(key)) return undefined;
          const answered = [answerFor(key, elementId), answerFor(key, undefined)].find((answer) => answer && assetIds.includes(answer.assetId));
          if (answered) return answered.assetId;
          const here = assetIds.filter((id) => inScene().has(id));
          return here.length === 1 ? here[0] : undefined;
        },
      };
      lines.set(elementId, meaning);
      return meaning;
    },
  };
}

/** The version of a script scene that the film uses. */
export const activeSceneNode = (project: AssetProjectLike, scriptId: string, scriptSceneId: string): AssetNodeLike | undefined =>
  activeScenes(project, scriptId).find((node) => node.artifacts?.scriptSceneId === scriptSceneId);

/**
 * Before an asset is deleted: lines that meant it by a shared name keep saying so. Otherwise they would silently mean
 * the one who is left.
 */
export function keepNamesOfDeleted(project: AssetProjectLike, assetId: string): void {
  const assets = Object.values(project.assets ?? {});
  const shared = (name: string) => assets.some((other) => other.id !== assetId
    && [other.name, ...(other.aliases ?? [])].some((entry) => nameKey(entry) === nameKey(name)));
  for (const script of Object.values(project.nodes)) {
    if (script.stage !== 'script' || !Array.isArray(script.artifacts?.scenes)) continue;
    const kept = script.artifacts.scenes.flatMap((source): NameAnswer[] => {
      const names = sceneNames(project, activeSceneNode(project, script.id, source.id), source, script);
      return (source.elements ?? []).flatMap(({ id: elementId, kind, description }) => {
        if (kind !== 'action' || !elementId || !description) return [];
        const said = findAssetMentions(description, assets, names.line(elementId)).filter((mention) => mention.assetId === assetId && shared(mention.name));
        return [...new Set(said.map((mention) => mention.name))].map((words) => ({ sceneId: source.id, elementId, words, assetId }));
      });
    });
    if (!kept.length) continue;
    const same = (a: NameAnswer, b: NameAnswer) => a.elementId === b.elementId && nameKey(a.words) === nameKey(b.words);
    script.nameAnswers = [...(script.nameAnswers ?? []).filter((answer) => !kept.some((entry) => same(entry, answer))), ...kept];
  }
}
