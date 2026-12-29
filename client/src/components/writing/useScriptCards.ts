import { useLayoutEffect } from 'react';
import { PICTURE_GAP, fitSceneCard } from './cardFit';
import { RAIL_FROM, railWidth } from './pageGrid';
import { STAGE, cardsBesideScript, clamp01, stageRows } from './stageLayout';

/** Page left under the cards. */
const FOOT = 20;
/** What `fitSceneCard` keeps free for a card's buttons: one row of them and the space under it. */
const ACTIONS_ROW = 42;

/** Keeps a card's heading readable as its row gets thin, and gives its place the room that is left. */
function fitCard(el: HTMLElement, full: number, width: number, actions: number) {
  // Its buttons may wrap, and what they take beyond one row is not there for the text.
  const left = full - Math.max(0, actions - ACTIONS_ROW);
  const fit = fitSceneCard({
    height: left >= STAGE.minRow ? left : full,
    width,
    titleLength: Number(el.dataset.titleLength ?? 0),
    noteLength: Number(el.dataset.noteLength ?? 0),
    faces: (el.querySelector<HTMLElement>('[data-scene-faces]')?.dataset.sceneFaces as 'place' | 'others' | undefined) ?? 'none',
    place: Boolean(el.querySelector('[data-scene-place]')),
  });
  el.toggleAttribute('data-faceless', !fit.faces);
  el.toggleAttribute('data-tight', fit.noteLines < 1);
  el.toggleAttribute('data-thin', fit.thin);
  if (el.dataset.picture !== fit.picture) el.dataset.picture = fit.picture;
  const { style } = el;
  style.setProperty('--title', `${fit.title.toFixed(1)}px`);
  style.setProperty('--pad', `${fit.pad.toFixed(1)}px`);
  style.setProperty('--title-lines', String(fit.titleLines));
  style.setProperty('--note', fit.noteLines > 0 ? '1' : '0');
  style.setProperty('--note-lines', String(Math.max(1, fit.noteLines)));
  style.setProperty('--picture-w', `${fit.pictureWidth}px`);
  style.setProperty('--picture-top', `${fit.pictureTop.toFixed(1)}px`);
  style.setProperty('--beside', fit.picture === 'beside' ? `${fit.pictureWidth + PICTURE_GAP}px` : '0px');
}

/**
 * Places the scenes' cards beside the script. Each comes up with its scene, collects at the top with those before it,
 * and all leave with the end of the script. The browser scrolls and holds them, so they never trail the page.
 */
export function useScriptCards(scrollRef: React.RefObject<HTMLElement | null>, railHost: HTMLElement | null) {
  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    const script = railHost?.parentElement;
    if (!scroller || !script || !railHost) return;
    let raf = 0;
    const draw = () => {
      raf = 0;
      const page = railHost.clientWidth;
      const articles = Array.from(script.querySelectorAll<HTMLElement>('[data-scene-index]'));
      const height = Math.max(420, scroller.clientHeight - FOOT);
      const beside = page >= RAIL_FROM;
      // Scenes on the page are at least as tall as their cards, so a short one stays level with its own.
      const share = articles.length ? (height - STAGE.top - STAGE.bottom) / articles.length : 0;
      const least = !beside ? '' : `${Math.ceil(articles.length ? (share >= STAGE.minRow ? Math.min(STAGE.maxRow, share) : 170) : height)}px`;
      if (script.style.getPropertyValue('--scene-height') !== least) script.style.setProperty('--scene-height', least);
      if (!beside || articles.length === 0) return;

      const width = railWidth(page);
      const top = scroller.getBoundingClientRect().top;
      const scriptTop = script.getBoundingClientRect().top;
      // A card's top edge runs on from the rule above its scene.
      const sceneTops = articles.map((el) => el.getBoundingClientRect().top - scriptTop - 1);
      const end = articles[articles.length - 1].getBoundingClientRect().bottom - scriptTop;
      const read = sceneTops.reduce((sum, y, i) => (i === 0 ? 0 : sum + clamp01((height * 0.6 - (y + scriptTop - top)) / (height * 0.4))), 0);
      const seats = stageRows(articles.length, height, read);
      const bottom = height - STAGE.bottom;
      const cards = cardsBesideScript(seats, sceneTops, top - scriptTop, bottom, end + scriptTop - top);
      const foot = seats[seats.length - 1].y + seats[seats.length - 1].h;
      const rails = Array.from(railHost.querySelectorAll<HTMLElement>('[data-rail-track]'));
      const actions = rails.map((rail) => rail.querySelector<HTMLElement>('[data-card-actions]')?.offsetHeight ?? 0);
      rails.forEach((rail, i) => {
        const box = rail.firstElementChild as HTMLElement | null;
        const card = cards[i];
        if (!box || !card) return;
        const next = cards[i + 1];
        // It runs on a little under the next card, which would otherwise come away from it in a fast scroll.
        const under = !next || next.y >= bottom ? 0 : Math.min(24, next.h);
        // Every card is let go of at the same moment, so they leave as they stand.
        const last = Math.max(end, cards[cards.length - 1].track + cards[cards.length - 1].h) - (foot - seats[i].y - seats[i].h);
        rail.style.top = `${card.track.toFixed(1)}px`;
        rail.style.height = `${Math.max(card.h, last - card.track + under).toFixed(1)}px`;
        rail.style.width = `${width}px`;
        box.style.top = `${seats[i].y.toFixed(1)}px`;
        box.style.height = `${(card.h + under).toFixed(1)}px`;
        const above = i === 0 ? 12 : 0;
        const below = next ? Math.min(12, Math.max(0, next.y - bottom)) : 12;
        box.style.borderRadius = `${above}px ${above}px ${below.toFixed(1)}px ${below.toFixed(1)}px`;
        fitCard(box, card.h, width, actions[i]);
      });
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(draw);
    };
    draw();
    scroller.addEventListener('scroll', schedule, { passive: true });
    script.addEventListener('focusin', schedule);
    script.addEventListener('focusout', schedule);
    // Typing, showing or hiding a section moves everything below it.
    const observer = new ResizeObserver(schedule);
    observer.observe(script);
    observer.observe(scroller);
    // Scenes added, deleted or reordered bring cards that have no place yet.
    const added = new MutationObserver(draw);
    added.observe(railHost, { childList: true, subtree: true });
    return () => {
      if (raf) cancelAnimationFrame(raf);
      scroller.removeEventListener('scroll', schedule);
      script.removeEventListener('focusin', schedule);
      script.removeEventListener('focusout', schedule);
      observer.disconnect();
      added.disconnect();
      script.style.removeProperty('--scene-height');
    };
  }, [scrollRef, railHost]);
}
