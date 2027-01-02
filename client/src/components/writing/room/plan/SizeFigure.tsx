import type { SeenFrom, ShotType } from '../../../../../../server/src/domain/storyboard';

const FIGURE_CROP: Record<Exclude<ShotType, 'Insert'>, { x: number; y: number; w: number; h: number }> = {
  ECU: { x: 22, y: 6, w: 20, h: 12.5 },
  CU: { x: 18, y: 4, w: 28, h: 17.5 },
  MCU: { x: 14, y: 3, w: 36, h: 22.5 },
  MS: { x: 10, y: 2, w: 44, h: 27.5 },
  WS: { x: 0, y: 0, w: 64, h: 40 },
  EWS: { x: -16, y: -6, w: 96, h: 60 },
};

/**
 * Simple drawing in code for the 7 shot sizes and 3 viewpoints,
 * cropping the same figure into a 16:10 frame.
 */
export function SizeFigure({ size, seenFrom }: { size?: ShotType; seenFrom?: SeenFrom | 'straight' }) {
  if (seenFrom === 'shoulder') {
    return (
      <svg viewBox="0 0 64 40" aria-hidden="true" className="h-9 w-14 rounded bg-app text-text-primary">
        <ellipse cx="14" cy="36" rx="14" ry="18" fill="currentColor" opacity="0.35" />
        <circle cx="10" cy="18" r="7" fill="currentColor" opacity="0.35" />
        <circle cx="43" cy="13" r="5" fill="currentColor" />
        <path d="M35 32c0-6 3.5-10 8-10s8 4 8 10" fill="currentColor" />
      </svg>
    );
  }
  if (seenFrom === 'eyes') {
    return (
      <svg viewBox="0 0 64 40" aria-hidden="true" className="h-9 w-14 rounded bg-app text-text-primary">
        <path d="M8 20c6-9 15-13 24-13s18 4 24 13c-6 9-15 13-24 13S14 29 8 20z" fill="none" stroke="currentColor" strokeWidth="2" opacity="0.7" />
        <circle cx="32" cy="20" r="5" fill="currentColor" />
      </svg>
    );
  }
  // A detail shows a thing, not a person.
  if (size === 'Insert') {
    return (
      <svg viewBox="0 0 64 40" aria-hidden="true" className="h-9 w-14 rounded bg-app text-text-primary">
        <circle cx="20" cy="20" r="9" fill="none" stroke="currentColor" strokeWidth="5" />
        <path d="M30 20h24M44 20v8M52 20v6" fill="none" stroke="currentColor" strokeWidth="5" />
      </svg>
    );
  }
  const crop = FIGURE_CROP[size ?? 'MCU'];
  return (
    <svg
      viewBox={`${crop.x} ${crop.y} ${crop.w} ${crop.h}`}
      aria-hidden="true"
      className="h-9 w-14 rounded bg-app text-text-primary"
    >
      <circle cx="32" cy="11" r="5.5" fill="currentColor" />
      <path d="M21 38v-11c0-5 4.5-9 11-9s11 4 11 9v11" fill="currentColor" />
    </svg>
  );
}
