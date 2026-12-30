import { useEffect, useState, type RefObject } from 'react';

const WRITING = 'textarea, input:not([type=range], [type=checkbox], [type=radio], [type=file]), [contenteditable=true]';

/**
 * Whether somebody is writing on a phone, and how much of the page its keyboard leaves. Safari lays the keyboard over the
 * page and moves the page under it, so what is left is written into `--view-top`, `--view-height` and `--keyboard`.
 */
export function useKeyboard(room: RefObject<HTMLElement | null>, phone: boolean): boolean {
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const el = room.current;
    const view = window.visualViewport;
    // With a mouse there is no keyboard on the screen.
    if (!phone || !el || !view || !window.matchMedia('(pointer: coarse)').matches) return;
    const root = document.documentElement.style;
    const measure = () => {
      root.setProperty('--view-top', `${view.offsetTop}px`);
      root.setProperty('--view-height', `${view.height}px`);
      root.setProperty('--keyboard', `${Math.max(0, window.innerHeight - view.height - view.offsetTop)}px`);
    };
    const look = () => {
      const field = document.activeElement;
      // The name of the shot is written in the header, which would go away.
      setTyping(Boolean(field?.matches(WRITING) && el.contains(field) && !field.closest('header')));
    };
    // Going from one field to the next leaves the first one before it reaches the second.
    let wait = 0;
    const later = () => { cancelAnimationFrame(wait); wait = requestAnimationFrame(look); };
    measure();
    view.addEventListener('resize', measure);
    view.addEventListener('scroll', measure);
    el.addEventListener('focusin', later);
    el.addEventListener('focusout', later);
    return () => {
      cancelAnimationFrame(wait);
      view.removeEventListener('resize', measure);
      view.removeEventListener('scroll', measure);
      el.removeEventListener('focusin', later);
      el.removeEventListener('focusout', later);
      for (const name of ['--view-top', '--view-height', '--keyboard']) root.removeProperty(name);
      setTyping(false);
    };
  }, [room, phone]);

  // The rest of the room has made way by then, so the field has moved.
  useEffect(() => {
    if (!typing) return;
    const show = () => document.activeElement?.scrollIntoView({ block: 'nearest' });
    const wait = requestAnimationFrame(show);
    window.visualViewport?.addEventListener('resize', show);
    return () => { cancelAnimationFrame(wait); window.visualViewport?.removeEventListener('resize', show); };
  }, [typing]);
  return typing;
}
