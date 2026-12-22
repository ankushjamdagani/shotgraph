import { flushSync } from 'react-dom';

export const ROOM_MORPH_NAME = 'shot-room';

export const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Runs a state change as a shared-element transition between a shot's frame and its room.
 * `before` is the element on screen now, `after` finds its counterpart once the change is applied.
 * Elements that carry the name in their own styles (the room) don't need to be passed.
 */
export async function morphRoom(
  update: () => void,
  elements: { before?: HTMLElement | null; after?: () => HTMLElement | null | undefined } = {},
): Promise<void> {
  if (prefersReducedMotion() || typeof document.startViewTransition !== 'function') {
    flushSync(update);
    elements.after?.();
    return;
  }
  const { before } = elements;
  if (before) before.style.viewTransitionName = ROOM_MORPH_NAME;
  let landed: HTMLElement | null | undefined;
  const transition = document.startViewTransition(() => {
    if (before) before.style.viewTransitionName = '';
    flushSync(update);
    landed = elements.after?.();
    if (landed) landed.style.viewTransitionName = ROOM_MORPH_NAME;
  });
  try {
    await transition.finished;
  } finally {
    if (landed) landed.style.viewTransitionName = '';
  }
}
