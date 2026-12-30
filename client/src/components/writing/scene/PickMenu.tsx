import { useState } from 'react';
import { resolveMediaPreviewSrc } from '../../../utils/storyboardPreview';
import { cn } from '../../ui/cn';
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/popover';
import { ON_PICTURE } from './onPicture';

export interface PickOption {
  id: string;
  label: string;
  mediaUrl: string;
  video: boolean;
}

/** Everything made for a shot, large enough to judge, to pick one from where the shot stands. */
export function PickMenu({ projectId, name, options, onPick }: {
  projectId: string;
  /** What it is called to a screen reader. */
  name: string;
  options: PickOption[];
  onPick: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" aria-label={name} title={name} className={cn(ON_PICTURE, 'border-[#f5a524]')}>Pick</button>
      </PopoverTrigger>
      <PopoverContent align="start" aria-label={name} className="flex max-w-[min(90vw,640px)] gap-2 overflow-x-auto p-3">
        {options.map((option) => {
          const src = resolveMediaPreviewSrc(projectId, option.mediaUrl);
          const media = 'h-56 w-auto max-w-80 rounded bg-black object-contain';
          return (
            <button
              key={option.id}
              type="button"
              onClick={() => {
                setOpen(false);
                onPick(option.id);
              }}
              className="shrink-0 space-y-1.5 rounded-md p-1 text-left text-xs hover:bg-hover focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus"
            >
              {option.video ? <video src={src} className={media} autoPlay muted loop playsInline /> : <img src={src} alt="" className={media} />}
              <span className="block">{option.label}</span>
            </button>
          );
        })}
      </PopoverContent>
    </Popover>
  );
}
