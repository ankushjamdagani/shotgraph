import { z } from 'zod';
import { nameKey, uniqueNames, type NamedAsset } from './assetMentions.js';
import type { AssetProjectLike } from './assets.js';
import type { NameAnswer } from './sceneNames.js';

const words = z.string().trim().min(1).max(80);
/** What the user says some words in the script mean. `unlink` and `ask` take back `link` and `ignore`. */
export const nameChoiceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('link'), assetId: z.string().min(1), words }).strict(),
  z.object({ kind: z.literal('unlink'), assetId: z.string().min(1), words }).strict(),
  /** Whom a shared name means in a scene, or in one line of it. Null takes the answer back. */
  z.object({
    kind: z.literal('means'), scriptId: z.string().min(1), sceneId: z.string().min(1), elementId: z.string().min(1).optional(),
    words, assetId: z.string().min(1).nullable(),
  }).strict(),
  z.object({ kind: z.literal('ignore'), words }).strict(),
  z.object({ kind: z.literal('ask'), words }).strict(),
]);
export type NameChoice = z.infer<typeof nameChoiceSchema>;

export type NamedProject = Pick<AssetProjectLike, 'assets' | 'nodes'> & { ignoredNames?: string[] };

function refuse(message: string): never {
  throw Object.assign(new Error(message), { statusCode: 400 });
}

const without = (names: string[] | undefined, key: string) => (names ?? []).filter((name) => nameKey(name) !== key);
const answers = (asset: NamedAsset, key: string) => [asset.name, ...(asset.aliases ?? [])].some((name) => nameKey(name) === key);

/** Puts new assets and nodes in place of changed ones, so a caller may pass a shallow copy to see what would happen. */
export function applyNameChoice(project: NamedProject, choice: NameChoice): void {
  const key = nameKey(choice.words);
  const setIgnored = (names: string[]) => {
    if (names.length) project.ignoredNames = names;
    else delete project.ignoredNames;
  };
  if (choice.kind === 'ignore') return setIgnored(uniqueNames([...(project.ignoredNames ?? []), choice.words]));
  if (choice.kind === 'ask') return setIgnored(without(project.ignoredNames, key));

  const found = () => project.assets?.[choice.assetId ?? ''] ?? refuse('This person, place or prop is no longer in the project.');
  if (choice.kind === 'means') {
    const { scriptId, sceneId, elementId, assetId } = choice;
    const script = project.nodes[scriptId];
    const scene = script?.stage === 'script' ? script.artifacts?.scenes?.find((entry) => entry.id === sceneId) : undefined;
    if (!scene || (elementId && !scene.elements?.some((el) => el.id === elementId))) refuse('This line is no longer in the script.');
    if (assetId && !answers(found(), key)) refuse(`${found().name} is not called "${choice.words}".`);
    const others = (script.nameAnswers ?? []).filter((entry) =>
      entry.sceneId !== sceneId || entry.elementId !== elementId || nameKey(entry.words) !== key);
    const answer: NameAnswer[] = assetId ? [{ sceneId, ...(elementId ? { elementId } : {}), words: choice.words, assetId }] : [];
    project.nodes[scriptId] = { ...script, nameAnswers: [...others, ...answer] };
    if (assetId) setIgnored(without(project.ignoredNames, key));
    return;
  }

  const asset = found();
  const setAliases = (aliases: string[]) => {
    const { aliases: _before, ...rest } = asset;
    project.assets![asset.id] = { ...rest, ...(aliases.length ? { aliases } : {}) };
  };
  if (choice.kind === 'unlink') return setAliases(without(asset.aliases, key));

  // Text is matched against assets of every kind, so an alias must be free among all of them.
  const taken = Object.values(project.assets!).find((other) => other.id !== asset.id && answers(other, key));
  if (taken) refuse(`"${choice.words}" already means ${taken.name}.`);
  if (!answers(asset, key)) setAliases(uniqueNames([...(asset.aliases ?? []), choice.words]));
  setIgnored(without(project.ignoredNames, key));
}

export function nameChoiceLabel(choice: NameChoice): string {
  const { kind, words: said } = choice;
  if (kind === 'means') return choice.assetId ? `Linked “${said}”` : `Unlinked “${said}”`;
  if (kind === 'link') return `Linked “${said}”`;
  if (kind === 'unlink') return `Unlinked “${said}”`;
  return kind === 'ignore' ? `Marked “${said}” as not a name` : `Asked about “${said}” again`;
}
