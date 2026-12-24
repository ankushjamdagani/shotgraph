/**
 * Idea, Story, and Treatment start flush at the page's left edge (`PAGE_FLUSH`) with labels above their fields
 * (`FIELD_LABEL`). Only the screenplay keeps the left rail column (`PAGE_GRID` + `PAGE_COLUMN`) where scene cards
 * collect once the script has been read.
 *
 * The column gets its width from the room the page has beside the navigation, which can be collapsed, not from
 * the window: `.writing-column` in index.css sets `--cards`. Keep the widths there and here the same.
 */
export const RAIL_FROM = 620;
export const railWidth = (page: number) => (page >= 860 ? Math.min(320, Math.max(264, page * 0.26)) : page >= RAIL_FROM ? 190 : 0);

export const PAGE_GRID = '[@container_(min-width:620px)]:pl-[calc(var(--cards)+16px)]';

/** The screenplay beside the left rail. It fills the page, as the shots below it do. */
export const PAGE_COLUMN = 'w-full px-3 sm:px-6 [@container_(min-width:620px)]:px-0';

/** Flush left-edge measure shared by Idea, Story, Treatment, and section starters. */
export const PAGE_FLUSH =
  'mx-auto w-full max-w-[820px] px-3 sm:px-6 [@container_(min-width:620px)]:mx-0 [@container_(min-width:620px)]:px-0';

export const FIELD_LABEL = 'mb-1.5 block text-sm font-medium text-text-muted';
