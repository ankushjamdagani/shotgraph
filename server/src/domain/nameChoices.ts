import { z } from 'zod';
import { nameKey, uniqueNames, type NamedAsset } from './assetMentions.js';
import type { AssetProjectLike } from './assets.js';
import type { NameAnswer } from './sceneNames.js';

const words = z.string().trim().min(1).max(80);
/** What the user says some words in the script mean. `unlink`, `ask` and `restore` take back `link`, `ignore` and `means`. */
export const nameChoiceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('link'), assetId: z.string().min(1), words }).strict(),
  z.object({ kind: z.literal('unlink'), assetId: z.string().min(1), words }).strict(),
  /** Whom a shared name means in a scene, or in one line of it. */
  z.object({
    kind: z.literal('means'), scriptId: z.string().min(1), sceneId: z.string().min(1), elementId: z.string().min(1).optional(),
    words, assetId: z.string().min(1),
  }).strict(),
  /** Puts earlier answers back, also one about a deleted asset. Null: there was none. */
  z.object({
    kind: z.literal('restore'), scriptId: z.string().min(1), sceneId: z.string().min(1), words,
    answers: z.array(z.object({ elementId: z.string().min(1).optional(), assetId: z.string().min(1).nullable() }).strict()).min(1),
  }).strict(),
  z.object({ kind: z.literal('ignore'), words }).strict(),
  z.object({ kind: z.literal('ask'), words }).strict(),
]);
export type NameChoice = z.infer<typeof nameChoiceSchema>;

export type NamedProject = Pick<AssetProjectLike, 'assets' | 'nodes'> & { ignoredNames?: string[] };

const GONE = 'This person, place or prop is no longer in the project.';
function refuse(message: string): never {
  throw Object.assign(new Error(message), { statusCode: 400 });
}

const without = (names: string[] | undefined, key: string) => (names ?? []).filter((name) => nameKey(name) !== key);
const answers = (asset: NamedAsset, key: string) => [asset.name, ...(asset.aliases ?? [])].some((name) => nameKey(name) === key);

type SceneChoice = Extract<NameChoice, { kind: 'means' | 'restore' }>;
const about = (choice: SceneChoice) => (entry: NameAnswer) => entry.sceneId === choice.sceneId && nameKey(entry.words) === nameKey(choice.words);

/** The answers a choice for a scene or line replaces: its own, and for a scene those of lines about a deleted asset. */
export function replacedAnswers(project: NamedProject, choice: Extract<NameChoice, { kind: 'means' }>): NameAnswer[] {
  return (project.nodes[choice.scriptId]?.nameAnswers ?? []).filter(about(choice)).filter((entry) =>
    entry.elementId === choice.elementId || (!choice.elementId && !project.assets?.[entry.assetId]));
}

/** All that is known about the words of a choice. When it differs, someone else has said something about them. */
export function knownAboutWords(project: NamedProject, choice: NameChoice): string {
  const key = nameKey(choice.words);
  return JSON.stringify([
    Object.values(project.assets ?? {}).filter((asset) => answers(asset, key)).map((asset) => asset.id).sort(),
    (project.ignoredNames ?? []).some((name) => nameKey(name) === key),
    choice.kind === 'means' || choice.kind === 'restore' ? (project.nodes[choice.scriptId]?.nameAnswers ?? []).filter(about(choice)) : [],
  ]);
}

/** Puts new assets and nodes in place of changed ones, so a caller may pass a shallow copy to see what would happen. */
export function applyNameChoice(project: NamedProject, choice: NameChoice): void {
  const key = nameKey(choice.words);
  const setIgnored = (names: string[]) => {
    if (names.length) project.ignoredNames = names;
    else delete project.ignoredNames;
  };
  if (choice.kind === 'ignore') return setIgnored(uniqueNames([...(project.ignoredNames ?? []), choice.words]));
  if (choice.kind === 'ask') return setIgnored(without(project.ignoredNames, key));

  if (choice.kind === 'means' || choice.kind === 'restore') {
    const { scriptId, sceneId, words: said } = choice;
    const script = project.nodes[scriptId];
    const scene = script?.stage === 'script' ? script.artifacts?.scenes?.find((entry) => entry.id === sceneId) : undefined;
    const hasLine = (elementId?: string) => !elementId || Boolean(scene?.elements?.some((el) => el.id === elementId));
    if (!scene || (choice.kind === 'means' && !hasLine(choice.elementId))) refuse('This line is no longer in the script.');
    const next = choice.kind === 'means' ? [choice] : choice.answers.filter((entry) => hasLine(entry.elementId));
    for (const { assetId } of next) {
      const asset = project.assets?.[assetId ?? ''];
      if (choice.kind === 'means' && !asset) refuse(GONE);
      if (asset && !answers(asset, key)) refuse(`${asset.name} is not called "${said}".`);
    }
    const replaced = new Set(choice.kind === 'means' ? replacedAnswers(project, choice) : []);
    const kept = (script.nameAnswers ?? []).filter((entry) =>
      !replaced.has(entry) && !(about(choice)(entry) && next.some(({ elementId }) => elementId === entry.elementId)));
    const added = next.flatMap(({ elementId, assetId }): NameAnswer[] =>
      (assetId ? [{ sceneId, ...(elementId ? { elementId } : {}), words: said, assetId }] : []));
    project.nodes[scriptId] = { ...script, nameAnswers: [...kept, ...added] };
    if (choice.kind === 'means') setIgnored(without(project.ignoredNames, key));
    return;
  }

  const asset = project.assets?.[choice.assetId] ?? refuse(GONE);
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
  if (kind === 'link' || kind === 'means') return `Linked “${said}”`;
  if (kind === 'unlink' || kind === 'restore') return `Unlinked “${said}”`;
  return kind === 'ignore' ? `Marked “${said}” as not a name` : `Asked about “${said}” again`;
}
