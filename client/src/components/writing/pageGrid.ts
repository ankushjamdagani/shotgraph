/**
 * The writing page has one grid: a left column, then the text. Idea and Story hang their labels in that column,
 * and scene cards collect there once the script has been read, so the text keeps one left edge all the way down.
 *
 * The column gets its width from the room the page has beside the navigation, which can be collapsed, not from
 * the window: `.writing-column` in index.css sets `--rail`. Keep the widths there and here the same.
 */
export const RAIL_FROM = 620;
export const railWidth = (page: number) => (page >= 1030 ? 240 : page >= RAIL_FROM ? 190 : 0);

export const PAGE_GRID = '[@container_(min-width:620px)]:pl-[calc(var(--rail)+16px)]';

/** The measure of the text column. The same for every section, or their left edges drift apart. */
export const PAGE_COLUMN = 'mx-auto w-full max-w-[868px] px-3 sm:px-6 [@container_(min-width:620px)]:mx-0';

/** Puts a label in the left column, level with the first line of its field. Needs a `relative` parent. */
export const HANGING_LABEL =
  '[@container_(min-width:620px)]:absolute [@container_(min-width:620px)]:-left-[calc(var(--rail)+40px)] [@container_(min-width:620px)]:w-[var(--rail)]';
