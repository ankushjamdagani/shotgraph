import { coverRect, blend, type Rect, type arrivalAt } from './stageLayout';

/** Where the open editor shows the film, measured from the top left of the film stage. */
export interface CutPlaces {
  /** By the plan of the shot. A shot that was split is at its first part. */
  shots: Map<string, Rect>;
  /** The clips of scenes without shots, by scene node. */
  empty: Map<string, Rect>;
  /** The names over the timeline, by scene node. */
  scenes: Map<string, Rect>;
  /** The plan of the shot the preview is on. */
  inHand?: string;
  /** Its clip, which may be one the stage has no frame for. */
  held?: Rect;
  preview?: Rect;
}

/** Reads the editor's own layout, so the bars of the map land on their clips however the cut was trimmed, reordered or zoomed. */
export function measureCut(lap: HTMLElement, stage: HTMLElement): CutPlaces {
  const origin = stage.getBoundingClientRect();
  const local = (box: DOMRect): Rect => ({ x: box.left - origin.left, y: box.top - origin.top, w: box.width, h: box.height });
  const places: CutPlaces = { shots: new Map(), empty: new Map(), scenes: new Map() };
  // A zoomed timeline shows a part of the film; the rest has no place to land in.
  const seen = lap.querySelector('[data-arrive="tracks"]')?.getBoundingClientRect();
  const add = (map: Map<string, Rect>, key: string | undefined, element: HTMLElement) => {
    if (!key || map.has(key)) return;
    const box = element.getBoundingClientRect();
    if (seen && (box.left >= seen.right || box.right <= seen.left)) return;
    map.set(key, local(box));
  };
  for (const clip of lap.querySelectorAll<HTMLElement>('[data-clip]')) {
    const { clipPlan, clipScene } = clip.dataset;
    if (clipPlan) add(places.shots, clipPlan, clip);
    else add(places.empty, clipScene, clip);
    if (clip.dataset.inHand !== undefined) {
      places.inHand = clipPlan;
      places.held = local(clip.getBoundingClientRect());
    }
  }
  for (const name of lap.querySelectorAll<HTMLElement>('[data-cut-scene]')) add(places.scenes, name.dataset.cutScene, name);
  // The preview may be drawn elsewhere right now, so its place comes from the row it leads.
  const preview = lap.querySelector<HTMLElement>('[data-arrive="preview"]');
  const row = preview?.parentElement?.getBoundingClientRect();
  if (preview && row) places.preview = { x: row.left - origin.left, y: row.top - origin.top, w: preview.offsetWidth, h: preview.offsetHeight };
  return places;
}

/** Shows as much of the editor as has arrived. The preview grows out of the frame of the shot in hand. */
export function showArrival(lap: HTMLElement, progress: number, arrived: ReturnType<typeof arrivalAt>, cut: CutPlaces | null, inHand: Rect | undefined) {
  const section = lap.querySelector<HTMLElement>(':scope > [data-section="edit"]');
  if (!section) return;
  const landed = progress === 1;
  section.style.visibility = arrived.tracks > 0 || arrived.preview > 0 ? '' : 'hidden';
  section.style.pointerEvents = landed ? '' : 'none';
  section.style.backgroundColor = `color-mix(in srgb, var(--bg-app) ${(arrived.ground * 100).toFixed(1)}%, transparent)`;
  section.toggleAttribute('data-arriving', !landed);
  const fade = (part: string, opacity: number) => section.querySelectorAll<HTMLElement>(`[data-arrive="${part}"]`).forEach((element) => {
    element.style.opacity = opacity < 1 ? opacity.toFixed(3) : '';
  });
  fade('rest', arrived.rest);
  fade('tracks', arrived.tracks);

  const preview = section.querySelector<HTMLElement>('[data-arrive="preview"]');
  if (!preview) return;
  const from = inHand ?? cut?.held;
  if (landed || !cut?.preview || !from || cut.preview.w === 0) {
    for (const name of ['transform', 'transform-origin', 'clip-path', 'z-index', 'opacity']) preview.style.removeProperty(name);
    if (!landed) preview.style.opacity = arrived.rest.toFixed(3);
    return;
  }
  const { x, y, scale, insetX, insetY } = coverRect(cut.preview, blend(from, cut.preview, arrived.preview));
  preview.style.transformOrigin = '0 0';
  preview.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${scale.toFixed(4)})`;
  preview.style.clipPath = `inset(${insetY.toFixed(1)}px ${insetX.toFixed(1)}px round ${(6 / scale).toFixed(1)}px)`;
  preview.style.zIndex = '10';
  preview.style.opacity = Math.min(1, arrived.preview * 12).toFixed(3);
}
