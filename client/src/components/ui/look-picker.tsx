import { VisualChoiceList, type VisualListVariant, type VisualChoice } from './visual-choice-list';
import { Input, Label } from './input';
import { cn } from './cn';
import { LOOK_SLUGS, lookImage } from './mood-visuals';

export const visualLooks = [
  {
    value: 'Naturalistic Daylight',
    description: 'Available light, true-to-life color and natural skin tones.',
  },
  {
    value: 'Warm 35mm Film',
    description: 'Warm tones, soft highlight roll-off and subtle organic grain.',
  },
  {
    value: 'Gritty 16mm',
    description: 'Tactile heavy grain, muted earthy palette and raw texture.',
  },
  {
    value: 'Moody Chiaroscuro',
    description: 'Deep shadows, cool hard contrast and motivated key light.',
  },
  {
    value: 'Atmospheric Neon & Haze',
    description: 'Volumetric haze, saturated practicals and moody color washes.',
  },
  {
    value: 'Crisp Studio Digital',
    description: 'Clean, sharp, grain-free and neutral controlled color.',
  },
  {
    value: 'Graphic / Illustrated',
    description: 'Painterly, comic halftone or stylized animation look.',
  },
  {
    value: 'Stylised 3D Animation',
    description: 'Clean CG animated proportions, stylized materials and sculpted studio light.',
  },
  {
    value: '2D Illustrated',
    description: 'Hand-drawn cel shading, expressive linework and bold graphic color.',
  },
  {
    value: 'Stop-Motion',
    description: 'Tactile miniature craft, claymation texture and handmade frame-by-frame charm.',
  },
  {
    value: 'Monochrome Silver',
    description: 'Classic high-contrast black and white silver halide.',
  },
];

/** The look's reference still: the genre's scene (or a neutral one) rendered in that look. */
export function lookVisual(value: string, genre?: string) {
  const look = visualLooks.find((item) => item.value === value) || visualLooks[0];
  return { ...look, image: `/look-previews/${lookImage(LOOK_SLUGS[look.value], genre)}`, grade: undefined as string | undefined };
}

export function LookThumbnail({
  value,
  genre,
  className,
}: {
  value: string;
  genre?: string;
  className?: string;
}) {
  const look = lookVisual(value, genre);
  return (
    <img
      src={look.image}
      alt={`${look.value} visual reference`}
      className={cn('rounded-md object-cover', look.grade, className)}
      loading="lazy"
    />
  );
}

export interface LookPickerProps {
  label: string;
  value: string;
  customLook?: string;
  onChange: (value: string) => void;
  onCustomLookChange?: (value: string) => void;
  variant?: VisualListVariant;
  /** Genre or idea text; picks the photograph the photographic looks are graded on. */
  genre?: string;
}

export function LookPicker({
  label,
  value,
  customLook = '',
  onChange,
  onCustomLookChange,
  variant = 'Arched fan',
  genre,
}: LookPickerProps) {
  // Build options array with:
  // 1. Curated visual looks
  // 2. Custom look prompt card
  const options: VisualChoice[] = visualLooks.map((look) => ({
    ...lookVisual(look.value, genre),
    label: look.value,
  }));

  const isCustomActive = value === 'custom' || value === 'Custom look';

  const handleChoiceChange = (selectedKey: string) => {
    if (selectedKey === 'custom' || selectedKey === 'Custom look') {
      onChange('Custom look');
    } else {
      onChange(selectedKey);
    }
  };

  const handleCustomTextChange = (text: string) => {
    onCustomLookChange?.(text);
    onChange(text.trim() ? 'Custom look' : 'Warm 35mm Film');
  };

  return (
    <div className="space-y-4">
      {/* Main Focus: Horizontal Cards List */}
      <VisualChoiceList
        label={label}
        value={isCustomActive ? 'custom' : value}
        onChange={handleChoiceChange}
        variant={variant}
        options={options}
      />

      {/* Custom Look Input (only when Custom card is selected) */}
      {(
        <div className="mx-auto max-w-[832px] px-2 sm:px-4">
          <div className="space-y-2 pt-2 animate-in fade-in slide-in-from-top-1 duration-200">
            <Label htmlFor={`look-custom-${label}`} className="text-xs font-medium text-text-primary">
              Or describe your own visual look
            </Label>
            <Input
              variant="plain"
              id={`look-custom-${label}`}
              value={customLook}
              onChange={(e) => handleCustomTextChange(e.target.value)}
              placeholder="e.g. Anamorphic lens flare, Kodak 500T grain, high-contrast cyan shadows…"
              className="text-sm"
            />
          </div>
        </div>
      )}
    </div>
  );
}
