const MAX_ITEMS = 30;
const MAX_ITEM_LENGTH = 300;

/** Reads the Avoid field: things separated by commas, each listed once. */
export function parseAvoid(text: string): string[] {
  const items: string[] = [];
  for (const part of text.split(',')) {
    const item = part.trim().slice(0, MAX_ITEM_LENGTH).trim();
    if (item && !items.some((other) => other.toLowerCase() === item.toLowerCase())) items.push(item);
  }
  return items.slice(0, MAX_ITEMS);
}

/** What the field shows: the words as typed while they still mean the stored list, otherwise the list. */
export function avoidText(typed: string, stored: readonly string[] | undefined): string {
  const list = stored ?? [];
  return JSON.stringify(parseAvoid(typed)) === JSON.stringify(list) ? typed : list.join(', ');
}

export function toggleAvoid(stored: readonly string[] | undefined, item: string): string[] {
  const list = stored ?? [];
  const without = list.filter((other) => other.toLowerCase() !== item.toLowerCase());
  return without.length < list.length ? without : [...list, item].slice(0, MAX_ITEMS);
}
