import { useId } from 'react';
import type { LookFields } from '../../../../server/src/domain/treatment';

const GRAIN_STRENGTH = { none: 0, subtle: 0.2, moderate: 0.4, heavy: 0.65 } as const;

const HAZE_LAYER = {
  none: undefined,
  subtle: 'linear-gradient(rgba(235,225,205,.2), rgba(235,225,205,.1))',
  light_beams:
    'repeating-linear-gradient(115deg, rgba(255,240,205,0) 0 34px, rgba(255,240,205,.3) 60px 90px, rgba(255,240,205,0) 130px)',
  heavy: 'linear-gradient(rgba(235,228,214,.55), rgba(235,228,214,.34))',
} as const;

/**
 * The picture behind the Treatment form. Grain and Haze chosen by hand are drawn over a look's example as a hint;
 * a guide image is the film's own picture and is shown as it is.
 */
export function TreatmentPicture({
  src,
  alt,
  isExample,
  grain,
  haze,
}: {
  src?: string;
  alt: string;
  isExample: boolean;
  grain?: LookFields['grain'];
  haze?: LookFields['haze'];
}) {
  const filterId = useId();
  const strength = isExample && grain ? GRAIN_STRENGTH[grain] : 0;
  const hazeLayer = isExample && haze ? HAZE_LAYER[haze] : undefined;

  return (
    <div className="absolute inset-0 isolate overflow-hidden rounded-lg bg-card">
      {src && (
        <img src={src} alt={alt} className="absolute inset-0 h-full w-full object-cover object-[50%_18%]" />
      )}
      {strength > 0 && (
        <svg
          aria-hidden="true"
          data-picture-grain={grain}
          className="absolute inset-0 h-full w-full mix-blend-overlay"
          style={{ opacity: strength }}
        >
          <filter id={filterId}>
            <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" />
            <feColorMatrix type="matrix" values="2 0 0 0 -0.5 2 0 0 0 -0.5 2 0 0 0 -0.5 0 0 0 0 1" />
          </filter>
          <rect width="100%" height="100%" filter={`url(#${filterId})`} />
        </svg>
      )}
      {hazeLayer && (
        <div aria-hidden="true" data-picture-haze={haze} className="absolute inset-0" style={{ background: hazeLayer }} />
      )}
    </div>
  );
}
