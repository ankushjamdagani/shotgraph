import { findAssetMentions, renameInText, uniqueNames } from './assetMentions.js';
import type { AssetProjectLike } from './assets.js';

interface NamedText {
  kind: 'line' | 'shot' | 'dialogue';
  /** One script line, scene note or shot, however many of its fields say the name. */
  id: string;
  text: string;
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
      add(scene, 'objective', { kind: 'line', id: `${node.id}/${scene.id}/objective`, script });
      (scene.elements ?? []).forEach((element, index) => {
        const id = `${node.id}/${scene.id}/${index}`;
        if (element.kind === 'dialogue') {
          for (const field of ['line', 'delivery', 'beatNote'] as const) add(element, field, { kind: 'dialogue', id }, false);
        } else add(element, 'description', { kind: 'line', id, script });
      });
    }
    if (node.stage !== 'scene') continue;
    const practicals = node.artifacts?.environment?.practicals;
    if (Array.isArray(practicals)) practicals.forEach((text, index) => texts.push({
      kind: 'line', id: `${node.id}/practicals/${index}`, text, write: (next) => { practicals[index] = next; },
    }));
    add(node.artifacts?.continuity, 'enteringState', { kind: 'line', id: `${node.id}/entering` });
    add(node.artifacts?.continuity, 'exitingState', { kind: 'line', id: `${node.id}/exiting` });
    for (const plan of node.shotList ?? []) {
      add(plan, 'action', { kind: 'shot', id: `${node.id}/${plan.id}` });
      add(plan, 'notes', { kind: 'shot', id: `${node.id}/${plan.id}` });
    }
  }
  return texts;
}

function saysName(project: AssetProjectLike, assetId: string): (text: string) => boolean {
  const assets = Object.values(project.assets ?? {});
  const name = project.assets?.[assetId]?.name.trim();
  return (text) => findAssetMentions(text, assets).some((mention) => mention.assetId === assetId && mention.name === name);
}

/** How many script lines, shots and spoken lines say the asset's name. */
export function assetNameUses(project: AssetProjectLike, assetId: string): { lines: number; shots: number; dialogue: number } {
  const says = saysName(project, assetId);
  const used = namedTexts(project).filter(({ text }) => says(text));
  const count = (kind: NamedText['kind']) => new Set(used.filter((entry) => entry.kind === kind).map((entry) => entry.id)).size;
  return { lines: count('line'), shots: count('shot'), dialogue: count('dialogue') };
}

/**
 * Renames an asset and, with `updateText`, the script and shot text that names it. The old name becomes an alias when
 * some text still says it, so that text keeps its link. Answers which Script scenes changed.
 */
export function renameAsset(
  project: AssetProjectLike, assetId: string, name: string, { updateText }: { updateText: boolean },
): Array<{ scriptId: string; sceneId: string }> {
  const asset = project.assets![assetId];
  const before = Object.values(project.assets!).map((entry) => ({ ...entry }));
  const says = saysName({ ...project, assets: Object.fromEntries(before.map((entry) => [entry.id, entry])) }, assetId);
  const changed = new Map<string, { scriptId: string; sceneId: string }>();
  let stillSaid = false;
  for (const { text, write, script } of namedTexts(project)) {
    if (!says(text)) continue;
    if (!updateText || !write) {
      stillSaid = true;
      continue;
    }
    write(renameInText(text, before, assetId, name));
    if (script) changed.set(`${script.scriptId}/${script.sceneId}`, script);
  }
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  const aliases = uniqueNames([...(asset.aliases ?? []), ...(stillSaid ? [asset.name] : [])]).filter((alias) => !same(alias, name));
  asset.name = name;
  if (aliases.length) asset.aliases = aliases;
  else delete asset.aliases;
  return [...changed.values()];
}
