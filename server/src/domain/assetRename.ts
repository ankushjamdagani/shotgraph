import { findAssetMentions, nameKey, renameInText, uniqueNames, type NameMeaning } from './assetMentions.js';
import { findScriptSceneForSceneNode, type AssetProjectLike } from './assets.js';
import { activeSceneNode, sceneNames } from './sceneNames.js';

interface NamedText {
  kind: 'line' | 'shot' | 'dialogue';
  /** One script line, scene note or shot, however many of its fields say the name. */
  id: string;
  text: string;
  /** Whom a shared name means there. */
  meaning: NameMeaning;
  /** Absent for spoken lines and how they are said: a rename never rewrites those. */
  write?: (text: string) => void;
  script?: { scriptId: string; sceneId: string };
}

/** Everywhere people write an asset's name. Speakers and headings are left out: they follow the asset by id. */
function namedTexts(project: AssetProjectLike): NamedText[] {
  const texts: NamedText[] = [];
  const add = <T extends object>(owner: T | undefined, field: keyof T, entry: Omit<NamedText, 'text' | 'write'>, editable = true) => {
    const text = owner?.[field];
    if (!owner || typeof text !== 'string' || !text) return;
    texts.push({ ...entry, text, ...(editable ? { write: (next: string) => { owner[field] = next as T[keyof T]; } } : {}) });
  };
  for (const node of Object.values(project.nodes)) {
    for (const scene of node.stage === 'script' && Array.isArray(node.artifacts?.scenes) ? node.artifacts.scenes : []) {
      const script = { scriptId: node.id, sceneId: scene.id };
      const names = sceneNames(project, activeSceneNode(project, node.id, scene.id), scene, node);
      add(scene, 'objective', { kind: 'line', id: `${node.id}/${scene.id}/objective`, script, meaning: names.line() });
      (scene.elements ?? []).forEach((element, index) => {
        const id = `${node.id}/${scene.id}/${index}`;
        const meaning = names.line(element.id);
        if (element.kind === 'dialogue') {
          for (const field of ['line', 'delivery', 'beatNote'] as const) add(element, field, { kind: 'dialogue', id, meaning }, false);
        } else add(element, 'description', { kind: 'line', id, script, meaning });
      });
    }
    if (node.stage !== 'scene') continue;
    const meaning = sceneNames(project, node, findScriptSceneForSceneNode(project, node)).line();
    const practicals = node.artifacts?.environment?.practicals;
    if (Array.isArray(practicals)) practicals.forEach((text, index) => texts.push({
      kind: 'line', id: `${node.id}/practicals/${index}`, text, meaning, write: (next) => { practicals[index] = next; },
    }));
    add(node.artifacts?.continuity, 'enteringState', { kind: 'line', id: `${node.id}/entering`, meaning });
    add(node.artifacts?.continuity, 'exitingState', { kind: 'line', id: `${node.id}/exiting`, meaning });
    for (const plan of node.shotList ?? []) {
      add(plan, 'action', { kind: 'shot', id: `${node.id}/${plan.id}`, meaning });
      add(plan, 'notes', { kind: 'shot', id: `${node.id}/${plan.id}`, meaning });
    }
  }
  return texts;
}

function saysName(project: AssetProjectLike, assetId: string): (entry: NamedText) => boolean {
  const assets = Object.values(project.assets ?? {});
  const name = nameKey(project.assets?.[assetId]?.name ?? '');
  return ({ text, meaning }) => findAssetMentions(text, assets, meaning).some((mention) => mention.assetId === assetId && nameKey(mention.name) === name);
}

/** How many script lines, shots and spoken lines say the asset's name. */
export function assetNameUses(project: AssetProjectLike, assetId: string): { lines: number; shots: number; dialogue: number } {
  const says = saysName(project, assetId);
  const used = namedTexts(project).filter(says);
  const count = (kind: NamedText['kind']) => new Set(used.filter((entry) => entry.kind === kind).map((entry) => entry.id)).size;
  return { lines: count('line'), shots: count('shot'), dialogue: count('dialogue') };
}

/**
 * Renames an asset and, with `updateText`, the script and shot text that names it. The old name becomes an alias when
 * some text still says it, so that text keeps its link. Answers which Script scenes changed.
 * A name someone else has too cannot stay as an alias: the text must change with it, or it would mean the other one.
 */
export function renameAsset(
  project: AssetProjectLike, assetId: string, name: string, { updateText }: { updateText: boolean },
): Array<{ scriptId: string; sceneId: string }> {
  const asset = project.assets![assetId];
  const assets = Object.values(project.assets!);
  const shared = assets.some((other) => other !== asset
    && [other.name, ...(other.aliases ?? [])].some((entry) => nameKey(entry) === nameKey(asset.name)));
  // Who is meant depends on the other lines, so all of it is read before any of it changes.
  const said = namedTexts(project).filter(saysName(project, assetId))
    .map((entry) => ({ ...entry, next: renameInText(entry.text, assets, assetId, name, entry.meaning) }));
  if (shared && !updateText && said.some((entry) => entry.write)) {
    throw Object.assign(new Error(`Someone else is called ${asset.name} too. Change the name in the script as well, or these lines would mean them.`), { statusCode: 400 });
  }
  const changed = new Map<string, { scriptId: string; sceneId: string }>();
  let stillSaid = false;
  for (const { next, write, script } of said) {
    if (!updateText || !write) {
      stillSaid = true;
      continue;
    }
    write(next);
    if (script) changed.set(`${script.scriptId}/${script.sceneId}`, script);
  }
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  const aliases = uniqueNames([...(asset.aliases ?? []), ...(stillSaid && !shared ? [asset.name] : [])]).filter((alias) => !same(alias, name));
  asset.name = name;
  if (aliases.length) asset.aliases = aliases;
  else delete asset.aliases;
  return [...changed.values()];
}
