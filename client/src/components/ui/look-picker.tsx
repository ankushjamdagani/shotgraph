import { VisualChoiceList, type VisualListVariant, type VisualChoice } from './visual-choice-list';
import { Input, Label } from './input';
import { cn } from './cn';

export const visualLooks = [
  {
    value: 'Naturalistic Daylight',
    image: '/look-previews/editorial.jpg',
    description: 'Available light, true-to-life color and natural skin tones.',
  },
  {
    value: 'Warm 35mm Film',
    image: '/look-previews/editorial.jpg',
    description: 'Warm tones, soft highlight roll-off and subtle organic grain.',
  },
  {
    value: 'Gritty 16mm',
    image: '/look-previews/editorial.jpg',
    description: 'Tactile heavy grain, muted earthy palette and raw texture.',
  },
  {
    value: 'Moody Chiaroscuro',
    image: '/look-previews/cyber-noir.jpg',
    description: 'Deep shadows, cool hard contrast and motivated key light.',
  },
  {
    value: 'Atmospheric Neon & Haze',
    image: '/look-previews/cyber-noir.jpg',
    description: 'Volumetric haze, saturated practicals and moody color washes.',
  },
  {
    value: 'Crisp Studio Digital',
    image: '/look-previews/liquid-glass.svg',
    description: 'Clean, sharp, grain-free and neutral controlled color.',
  },
  {
    value: 'Graphic / Illustrated',
    image: '/look-previews/pop-kinetic.svg',
    description: 'Painterly, comic halftone or stylized animation look.',
  },
  {
    value: 'Monochrome Silver',
    image: '/look-previews/cyber-noir.jpg',
    description: 'Classic high-contrast black and white silver halide.',
  },
];

export function LookThumbnail({
  value,
  className,
}: {
  value: string;
  className?: string;
}) {
  const look = visualLooks.find((item) => item.value === value) || visualLooks[0];
  return (
    <img
      src={look.image}
      alt={`${look.value} visual reference`}
      className={cn(
        'rounded-md object-cover',
        look.value === 'Warm 35mm Film' && 'sepia-[.35] saturate-75',
        look.value === 'Gritty 16mm' && 'sepia-[.45] contrast-110 saturate-50',
        look.value === 'Monochrome Silver' && 'grayscale contrast-125',
        className,
      )}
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
}

export function LookPicker({
  label,
  value,
  customLook = '',
  onChange,
  onCustomLookChange,
  variant = 'Arched fan',
}: LookPickerProps) {
  // Build options array with:
  // 1. Curated visual looks
  // 2. Custom look prompt card
  const options: VisualChoice[] = visualLooks.map((look) => ({
    ...look,
    label: look.value,
    grade: look.value === 'Editorial 35mm' ? 'sepia-[.35] saturate-75' : undefined,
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
    onChange(text.trim() ? 'Custom look' : 'Liquid Glass');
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
