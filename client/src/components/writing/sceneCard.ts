/** What a scene's card shares between the script, where it is edited, and the film stage, where it is read. */
export const SCREENPLAY_FONT = '"Courier Prime", "Courier New", Courier, monospace';

export const CARD =
  'group/card pointer-events-auto left-0 z-[1] overflow-hidden border border-subtle bg-[var(--project-body-background)]';

/** The stage sets these variables from the card's height, so its text always fits. */
export const CARD_TITLE = 'font-bold uppercase leading-[1.4] tracking-[0.02em] text-text-primary';
export const CARD_NOTE = 'text-[13px] italic leading-[1.45] text-text-secondary';

/** Under the card's text, over the button that covers the card. A row too thin for them has none. */
export const CARD_ACTIONS =
  'relative z-[1] mt-2 flex shrink-0 items-center gap-0.5 px-3 font-sans group-data-[thin]/card:hidden';

export const CARD_ACTION =
  'inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-1.5 text-[11px] font-medium text-text-muted transition hover:bg-hover hover:text-text-primary disabled:pointer-events-none disabled:opacity-30 focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus';
