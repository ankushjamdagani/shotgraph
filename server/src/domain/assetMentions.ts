import type { AssetCategory, ProjectAsset } from './assets.js';

export type NamedAsset = Pick<ProjectAsset, 'id' | 'name' | 'category' | 'aliases'>;
/** `name` is the name or alias that matched, as stored on the asset. */
export interface AssetMention { start: number; end: number; assetId: string; name: string }

/** What a shared name means in one place of the script (`sceneNames.ts`). */
export interface NameMeaning {
  /** Which of the assets that have the name, or nothing when that is not clear. */
  of(key: string, assetIds: readonly string[]): string | undefined;
  /** Names that meant an asset here which is deleted: they mean nobody until the user says who. */
  gone: ReadonlySet<string>;
}

export const nameKey = (value: string) => value.trim().toLowerCase();
const key = nameKey;
const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wholeWord = (name: string) =>
  new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(name)}(?![\\p{L}\\p{N}_])`, 'giu');

/** "Will" is a person, "will" is a verb: one-word character names count only when capitalised. */
function countsAsName(found: string, name: string, category: AssetCategory): boolean {
  if (category !== 'character' || /\s/.test(name.trim())) return true;
  const first = found[0];
  return first.toLowerCase() === first.toUpperCase() || first !== first.toLowerCase();
}

/**
 * Where text names an asset. The longest name wins. A name several assets share links to the one `meaning` answers;
 * without it, to none of them.
 */
export function findAssetMentions(text: string, assets: readonly NamedAsset[], meaning?: NameMeaning): AssetMention[] {
  if (!text.trim()) return [];
  const owners = new Map<string, { name: string; assets: NamedAsset[] }>();
  for (const asset of assets) {
    for (const name of [asset.name, ...(asset.aliases ?? [])]) {
      const id = key(name);
      if (!id) continue;
      const owner = owners.get(id);
      if (!owner) owners.set(id, { name: name.trim(), assets: [asset] });
      else if (!owner.assets.includes(asset)) owner.assets.push(asset);
    }
  }
  const lower = text.toLowerCase();
  const mentions: AssetMention[] = [];
  const taken: Array<{ start: number; end: number }> = [];
  for (const [id, { name, assets: named }] of [...owners].sort((a, b) => b[0].length - a[0].length)) {
    if (!lower.includes(id)) continue;
    const asset = named.length > 1 ? named.find((entry) => entry.id === meaning?.of(id, named.map((one) => one.id)))
      : meaning?.gone.has(id) ? undefined : named[0];
    for (const match of text.matchAll(wholeWord(name))) {
      const start = match.index;
      const end = start + match[0].length;
      if (!countsAsName(match[0], name, (asset ?? named[0]).category)) continue;
      if (taken.some((range) => start < range.end && end > range.start)) continue;
      taken.push({ start, end });
      if (asset) mentions.push({ start, end, assetId: asset.id, name });
    }
  }
  return mentions.sort((a, b) => a.start - b.start);
}

/** Changes an asset's own name in text. Aliases, and names that belong to other assets, stay. */
export function renameInText(text: string, assets: readonly NamedAsset[], assetId: string, to: string, meaning?: NameMeaning): string {
  const from = key(assets.find((asset) => asset.id === assetId)?.name ?? '');
  let result = text;
  for (const { start, end } of findAssetMentions(text, assets, meaning)
    .filter((mention) => mention.assetId === assetId && key(mention.name) === from).reverse()) {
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
