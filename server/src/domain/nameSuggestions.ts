import { findAssetMentions, nameKey, type NamedAsset, type NameMeaning } from './assetMentions.js';
import type { AssetCategory } from './assets.js';

export type NameReason = 'shared' | 'part' | 'typo';
/** Words in a text that probably mean an asset, but do not link to one. */
export interface NameSuggestion {
  start: number;
  end: number;
  words: string;
  key: string;
  reason: NameReason;
  /** One asset, or for `shared` everyone who has the name. */
  assetIds: string[];
}

const list = (words: string) => new Set(words.split(' '));
const ARTICLES = list('the a an');
/** Titles may stand before a name without being part of another one. */
const TITLES = list('captain doctor dr mr mrs ms miss sir lady lord king queen prince princess professor officer sergeant detective agent uncle aunt old young little big');
/** Never a name by themselves: also names that are ordinary words, such as Will. */
const COMMON = list(
  'and or but as at by for from in into of off on onto out over to up with then when while where who what now here there this that these those '
  + 'he she it they we you his her its their one two three first last new old young little big small tiny red blue green black white dark '
  + 'will may mark grace hope rose summer dawn faith joy art bill grant chance rich frank drew pat sue may jack brain close cut fade angle '
  + 'behind beside before after under above near inside outside suddenly slowly again still only just not no yes',
);
/** True of too many people, places and things to mean one of them. */
const GENERIC = list(
  'man woman men women boy girl child kid guy lady person people friend stranger figure voice crowd mother father brother sister son daughter wife husband '
  + 'place room house home building street road door office floor wall corner area side city town day night morning evening '
  + 'thing box bag car table chair light water hand head face eyes end top back other way time world',
);
const distinctive = (word: string) => word.length >= 3 && !ARTICLES.has(word) && !COMMON.has(word) && !GENERIC.has(word) && !TITLES.has(word);

const wordsOf = (name: string) => nameKey(name).split(/\s+/);
const contentOf = (words: string[]) => (ARTICLES.has(words[0]) ? words.slice(1) : words);
/** "Mara Vale" is someone's name; "The Tiny Kitten" describes them. */
const personal = (category: AssetCategory, words: string[]) => category === 'character' && !ARTICLES.has(words[0]);

/** A slip of the fingers. Another ending or another first letter is usually another word or name. */
export function isTypo(a: string, b: string, sure = false): boolean {
  if (a === b || a[0] !== b[0] || a.at(-1) !== b.at(-1)) return false;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  let at = 0;
  while (at < short.length && short[at] === long[at]) at += 1;
  if (long.length === short.length + 1) return short.length >= (sure ? 5 : 6) && short.slice(at) === long.slice(at + 1);
  if (long.length !== short.length) return false;
  const swapped = short[at] === long[at + 1] && short[at + 1] === long[at] && short.slice(at + 2) === long.slice(at + 2);
  return swapped ? short.length >= 5 : short.length >= (sure ? 5 : 7) && short.slice(at + 1) === long.slice(at + 1);
}

interface Owned { word: string; category: AssetCategory; assetId: string }
export interface NameIndex {
  assets: readonly NamedAsset[];
  ignored: ReadonlySet<string>;
  /** Everyone who has a name. */
  holders: Map<string, NamedAsset[]>;
  shared: string[];
  /** "the kitten" for The Tiny Kitten. */
  definite: Map<string, Set<string>>;
  /** "vale" for Mara Vale. */
  parts: Map<string, Set<string>>;
  /** One-word names, by first and last letter. */
  single: Map<string, Owned[]>;
  /** Longer names with one word left open. */
  open: Map<string, Owned[]>;
  longest: number;
  known: Set<string>;
  seen: Map<string, NameSuggestion[]>;
}

const push = <K, V>(map: Map<K, V[]>, key: K, value: V) => void (map.get(key)?.push(value) ?? map.set(key, [value]));
const add = (map: Map<string, Set<string>>, key: string, id: string) => void (map.get(key)?.add(id) ?? map.set(key, new Set([id])));
const ends = (word: string) => word[0] + word.at(-1);

/** Everything about the names that does not depend on the text. Make it once per change of the assets. */
export function nameIndex(assets: readonly NamedAsset[], ignored: readonly string[] = []): NameIndex {
  const index: NameIndex = {
    assets, ignored: new Set(ignored.map(nameKey)), holders: new Map(), shared: [], definite: new Map(), parts: new Map(),
    single: new Map(), open: new Map(), longest: 1, known: new Set(), seen: new Map(),
  };
  for (const asset of assets) {
    for (const name of [asset.name, ...(asset.aliases ?? [])]) {
      const key = nameKey(name);
      if (!key) continue;
      if (!index.holders.get(key)?.includes(asset)) push(index.holders, key, asset);
      const words = wordsOf(name);
      const content = contentOf(words);
      content.forEach((word) => index.known.add(word));
      if (personal(asset.category, words)) {
        if (content.length > 1) content.filter(distinctive).forEach((word) => add(index.parts, word, asset.id));
      } else {
        for (let from = 1; from < content.length; from += 1) {
          const tail = content.slice(from);
          if (tail.some(distinctive)) add(index.definite, tail.join(' '), asset.id);
        }
      }
      if (words.length === 1) push(index.single, ends(key), { word: key, category: asset.category, assetId: asset.id });
      else {
        index.longest = Math.max(index.longest, Math.min(words.length, 5));
        words.forEach((word, at) => {
          if (words.length > 5 || !words.some((other, i) => i !== at && !ARTICLES.has(other))) return;
          push(index.open, words.map((other, i) => (i === at ? '*' : other)).join(' '), { word, category: asset.category, assetId: asset.id });
        });
      }
    }
  }
  index.shared = [...index.holders].filter(([, assets]) => assets.length > 1).map(([key]) => key);
  return index;
}

const only = (ids: Iterable<string>) => {
  const all = [...new Set(ids)];
  return all.length === 1 ? all : undefined;
};
const typoOf = (index: NameIndex, word: string) => (index.single.get(ends(word)) ?? []).filter((entry) => isTypo(word, entry.word));
const openTypoOf = (index: NameIndex, words: string[]) =>
  words.flatMap((word, at) => (index.open.get(words.map((other, i) => (i === at ? '*' : other)).join(' ')) ?? [])
    .filter((entry) => isTypo(word, entry.word, true)));

interface Token { text: string; key: string; start: number; end: number; capital: boolean; opens: boolean; hyphen: boolean }

function tokensOf(text: string): Token[] {
  return [...text.matchAll(/[\p{L}\p{N}_]+/gu)].map((match) => {
    const start = match.index;
    const end = start + match[0].length;
    return {
      text: match[0], key: match[0].toLowerCase(), start, end,
      capital: match[0][0] !== match[0][0].toLowerCase(),
      opens: /(^|[.!?:\n]["'”’)]*\s*["'“‘(]*)$/.test(text.slice(Math.max(0, start - 6), start)),
      hyphen: text[start - 1] === '-' || text[end] === '-',
    };
  });
}

/** Strong matches only, by plain rules. When it is not clear who is meant, there is no suggestion. */
export function suggestNames(text: string, index: NameIndex, meaning?: NameMeaning): NameSuggestion[] {
  const lower = text.toLowerCase();
  /** Shared names in the text, and those of a deleted asset, with whom they mean here. */
  const open = [...new Set([...index.shared, ...(meaning?.gone ?? [])])].filter((key) => lower.includes(key) && index.holders.has(key))
    .map((key) => ({ key, assets: index.holders.get(key)!, means: meaning?.of(key, index.holders.get(key)!.map((asset) => asset.id)) }));
  const seenAs = JSON.stringify([text, ...open.map(({ key, means }) => [key, means ?? null])]);
  const before = index.seen.get(seenAs);
  if (before) return before;
  const found: NameSuggestion[] = [];
  const offer = (start: number, end: number, reason: NameReason, assetIds: string[] | undefined) => {
    const words = text.slice(start, end);
    const key = nameKey(words);
    if (assetIds && !index.ignored.has(key)) found.push({ start, end, words, key, reason, assetIds });
  };

  for (const { key, assets, means } of open) {
    if (means) continue;
    // One of them alone is found by the same rules that link a name.
    const seen = new Map(assets.flatMap((asset) => findAssetMentions(text, [{ ...asset, name: key, aliases: undefined }]))
      .map((mention) => [mention.start, mention.end]));
    for (const [start, end] of seen) offer(start, end, 'shared', assets.map((asset) => asset.id));
  }

  const tokens = tokensOf(text);
  const joined = (a: Token | undefined, b: Token | undefined) => Boolean(a && b && b.start - a.end === 1 && text[a.end] === ' ');
  /** Part of a longer name, such as Vale Street or John Vale. */
  const inOtherName = (at: number) => {
    const [prev, next] = [tokens[at - 1], tokens[at + 1]];
    return (joined(prev, tokens[at]) && prev.capital && !COMMON.has(prev.key) && !TITLES.has(prev.key) && !ARTICLES.has(prev.key))
      || (joined(tokens[at], next) && next.capital);
  };
  tokens.forEach((token, at) => {
    const window = [token];
    while (window.length < Math.max(index.longest, 4) && joined(window.at(-1), tokens[at + window.length])) window.push(tokens[at + window.length]);
    if (token.key === 'the') {
      for (let size = window.length; size > 1; size -= 1) {
        const ids = index.definite.get(window.slice(1, size).map((entry) => entry.key).join(' '));
        if (ids && !window[size - 1].hyphen) offer(token.start, window[size - 1].end, 'part', only(ids));
      }
    }
    for (let size = 2; size <= window.length; size += 1) {
      offer(token.start, window[size - 1].end, 'typo', only(openTypoOf(index, window.slice(0, size).map((entry) => entry.key)).map((entry) => entry.assetId)));
    }
    if (token.hyphen) return;
    if (token.capital && distinctive(token.key) && !inOtherName(at)) {
      const ids = index.parts.get(token.key);
      if (ids) offer(token.start, token.end, 'part', only(ids));
    }
    if (index.known.has(token.key) || !distinctive(token.key)) return;
    const near = typoOf(index, token.key).filter(({ category }) => (category === 'character'
      ? token.capital && !inOtherName(at) && (!token.opens || token.key.length >= 6)
      : token.key.length >= 6));
    offer(token.start, token.end, 'typo', only(near.map((entry) => entry.assetId)));
  });

  const linked = findAssetMentions(text, index.assets, meaning);
  const clash = (a: { start: number; end: number }, b: { start: number; end: number }) => a.start < b.end && a.end > b.start;
  const kept: NameSuggestion[] = [];
  const rank = { shared: 0, part: 1, typo: 1 };
  for (const entry of found.sort((a, b) => rank[a.reason] - rank[b.reason] || (b.end - b.start) - (a.end - a.start) || a.start - b.start)) {
    if (!linked.some((mention) => clash(mention, entry)) && !kept.some((other) => clash(other, entry))) kept.push(entry);
  }
  kept.sort((a, b) => a.start - b.start);
  // One entry is added for each pause in typing, so a long session must not keep them all.
  if (index.seen.size > 5000) index.seen.clear();
  index.seen.set(seenAs, kept);
  return kept;
}

/** The one asset a new speaker or place probably is: "KITTEN", "MARA (V.O.)", "HARBOR". The whole name counts, in any case. */
export function likelyAsset<T extends NamedAsset>(name: string, assets: readonly T[]): T | undefined {
  const clean = nameKey(name.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' '));
  if (!clean) return undefined;
  const words = wordsOf(clean);
  const content = contentOf(words).join(' ');
  const index = nameIndex(assets);
  const pick = (ids: Iterable<string>) => assets.find((asset) => asset.id === only(ids)?.[0]);
  const exact = assets.filter((asset) => [asset.name, ...(asset.aliases ?? [])].some((entry) => nameKey(entry) === clean));
  if (exact.length) return pick(exact.map((asset) => asset.id));
  const parts = [...(index.definite.get(content) ?? []), ...(index.parts.get(content) ?? [])];
  if (parts.length) return pick(parts);
  if (words.length > 1) return pick(openTypoOf(index, words).map((entry) => entry.assetId));
  return distinctive(clean) ? pick(typoOf(index, clean).map((entry) => entry.assetId)) : undefined;
}
