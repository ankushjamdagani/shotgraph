import type { NameSuggestion } from '../../../../server/src/domain/nameSuggestions';
import { createContext, useContext, type KeyboardEvent, type PointerEvent } from 'react';

/** Going through all names to check, one after another. */
export interface NameSteps {
  at: number;
  of: number;
  next: () => void;
  /** This one is saved: the next opens once the script no longer asks about it. */
  answered: () => void;
}

/** The line some words are in. Its Script and ids are stable; the index is only where it stands now. */
export interface NamePlace { scriptId: string; sceneId: string; elementId: string; sceneIndex: number }

/** What a card is about, and the name, face or picture it opens at. */
export type HoverTarget = { at: Element; sceneIndex?: number } & (
  | { assetId: string; check?: undefined }
  /** Words that may mean something, to ask about. */
  | { check: NameSuggestion; place: NamePlace; steps?: NameSteps }
);

export interface HoverCards {
  /** The pointer or the keyboard is on it: opens after a moment. */
  over(target: HoverTarget, now?: boolean): void;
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
