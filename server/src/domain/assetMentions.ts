import type { AssetCategory, ProjectAsset } from './assets.js';

export type NamedAsset = Pick<ProjectAsset, 'id' | 'name' | 'category' | 'aliases'>;
/** `name` is the name or alias that matched, as stored on the asset. */
export interface AssetMention { start: number; end: number; assetId: string; name: string }

const key = (value: string) => value.trim().toLowerCase();
const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wholeWord = (name: string) =>
  new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(name)}(?![\\p{L}\\p{N}_])`, 'giu');

/** "Will" is a person, "will" is a verb: one-word character names count only when capitalised. */
function countsAsName(found: string, name: string, category: AssetCategory): boolean {
  if (category !== 'character' || /\s/.test(name.trim())) return true;
  const first = found[0];
  return first.toLowerCase() === first.toUpperCase() || first !== first.toLowerCase();
}

/** Where text names an asset. The longest name wins; a name two assets share links to neither. */
export function findAssetMentions(text: string, assets: readonly NamedAsset[]): AssetMention[] {
  if (!text.trim()) return [];
  const owners = new Map<string, { name: string; asset: NamedAsset; shared: boolean }>();
  for (const asset of assets) {
    for (const name of [asset.name, ...(asset.aliases ?? [])]) {
      const id = key(name);
      if (!id) continue;
      const owner = owners.get(id);
      if (!owner) owners.set(id, { name: name.trim(), asset, shared: false });
      else if (owner.asset.id !== asset.id) owner.shared = true;
    }
  }
  const lower = text.toLowerCase();
  const mentions: AssetMention[] = [];
  const taken: Array<{ start: number; end: number }> = [];
  for (const [id, { name, asset, shared }] of [...owners].sort((a, b) => b[0].length - a[0].length)) {
    if (!lower.includes(id)) continue;
    for (const match of text.matchAll(wholeWord(name))) {
      const start = match.index;
      const end = start + match[0].length;
      if (!countsAsName(match[0], name, asset.category)) continue;
      if (taken.some((range) => start < range.end && end > range.start)) continue;
      taken.push({ start, end });
      if (!shared) mentions.push({ start, end, assetId: asset.id, name });
    }
  }
  return mentions.sort((a, b) => a.start - b.start);
}

/** Changes an asset's own name in text. Aliases, and names that belong to other assets, stay. */
export function renameInText(text: string, assets: readonly NamedAsset[], assetId: string, to: string): string {
  const from = assets.find((asset) => asset.id === assetId)?.name.trim();
  let result = text;
  for (const { start, end } of findAssetMentions(text, assets)
    .filter((mention) => mention.assetId === assetId && mention.name === from).reverse()) {
    const found = text.slice(start, end);
    const upper = found === found.toUpperCase() && found !== found.toLowerCase() && found.length > 1;
    result = result.slice(0, start) + (upper ? to.toUpperCase() : to) + result.slice(end);
  }
  return result;
}

/** Two assets of a kind may share a name (the user is asked which), but an alias must point to one asset. */
export function nameConflict(
  assets: Record<string, NamedAsset>, candidate: NamedAsset,
): { alias: string; name: string } | undefined {
  for (const other of Object.values(assets)) {
    if (other.id === candidate.id || other.category !== candidate.category) continue;
    const alias = (candidate.aliases ?? []).find((name) => [other.name, ...(other.aliases ?? [])].some((taken) => key(taken) === key(name)))
      ?? ((other.aliases ?? []).some((taken) => key(taken) === key(candidate.name)) ? candidate.name : undefined);
    if (alias) return { alias, name: other.name };
  }
  return undefined;
}

/** Trimmed, without blanks or repeats that differ only in case; the first spelling wins. */
export function uniqueNames(names: readonly string[]): string[] {
  const seen = new Map<string, string>();
  for (const name of names) if (key(name) && !seen.has(key(name))) seen.set(key(name), name.trim());
  return [...seen.values()];
}
