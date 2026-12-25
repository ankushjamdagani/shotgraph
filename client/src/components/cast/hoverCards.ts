import { createContext, useContext, type KeyboardEvent, type PointerEvent } from 'react';

/** What a card is about, and the name, face or picture it opens at. */
export interface HoverTarget {
  at: Element;
  assetId: string;
  sceneIndex?: number;
}

export interface HoverCards {
  /** The pointer or the keyboard is on it: opens after a moment. */
  over(target: HoverTarget): void;
  /** It has left: closes after a moment, unless it went into the card. */
  leave(): void;
  /** At once, with the focus in the card and back to `from` afterwards. */
  open(target: HoverTarget, from: HTMLElement): void;
  close(): void;
}

const none: HoverCards = { over() {}, leave() {}, open() {}, close() {} };
const Cards = createContext<HoverCards>(none);
export const HoverCardsProvider = Cards.Provider;
export const useHoverCards = () => useContext(Cards);

const MOVES = new Set(['Tab', 'ArrowUp', 'ArrowDown', 'Home', 'End']);

/** For anything that stands for an asset. A press still does what it did, and Alt+Enter goes into the card. */
export function useAssetHover(assetId: string | undefined, sceneIndex?: number) {
  const cards = useHoverCards();
  if (!assetId) return {};
  const target = (at: Element): HoverTarget => ({ at, assetId, sceneIndex });
  return {
    'aria-keyshortcuts': 'Alt+Enter',
    onPointerEnter: (event: PointerEvent<HTMLElement>) => { if (event.pointerType !== 'touch') cards.over(target(event.currentTarget)); },
    onPointerLeave: () => cards.leave(),
    onPointerDown: () => cards.close(),
    // The key that brought the focus here comes up here. Focus given back by a closing panel brings no such key.
    onKeyUp: (event: KeyboardEvent<HTMLElement>) => { if (MOVES.has(event.key)) cards.over(target(event.currentTarget)); },
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      if (event.key !== 'Enter') return;
      if (!event.altKey) return cards.close();
      event.preventDefault();
      cards.open(target(event.currentTarget), event.currentTarget);
    },
    onBlur: () => cards.leave(),
  };
}
