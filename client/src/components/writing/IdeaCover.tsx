import { cn } from '../ui/cn';
import { useRef, useState } from 'react';
import { ImagePlus, Loader2, Pencil, Trash2, Upload } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { COVER_COLORS, coverBackground } from './coverColors';

interface IdeaCoverProps {
  className?: string;
  title: string;
  imageUrl?: string;
  colorId?: string;
  busy: boolean;
  onUpload: (file: File) => void;
  onPickColor: (id: string) => void;
  onRemove: () => void;
}

/** The cover for the Idea: a band across the column when set, or a dashed box/row to add one. */
export function IdeaCover({ className, title, imageUrl, colorId, busy, onUpload, onPickColor, onRemove }: IdeaCoverProps) {
  const [open, setOpen] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const background = imageUrl ? undefined : coverBackground(colorId);
  const hasCover = Boolean(imageUrl || background);

  return (
    <div
      data-testid={hasCover ? 'idea-cover' : undefined}
      className={cn('relative rounded-2xl', className)}
    >
      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        aria-label="Cover image file"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onUpload(file);
          event.currentTarget.value = '';
        }}
      />
      {hasCover ? (
        <div aria-hidden={!imageUrl} className="absolute inset-0 overflow-hidden rounded-2xl" style={{ background }}>
          {imageUrl && <img src={imageUrl} alt={`${title || 'Project'} cover`} className="size-full object-cover" />}
          <div aria-hidden="true" className="idea-cover-shade absolute inset-0" />
        </div>
      ) : (
        <div aria-hidden="true" className="absolute inset-0 rounded-2xl border border-dashed border-control bg-[var(--project-body-background)]" />
      )}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            disabled={busy}
            className={cn(
              'absolute z-20 flex items-center gap-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-focus motion-reduce:transition-none',
              hasCover
                ? 'right-4 top-4 h-8 rounded-full bg-black/60 px-3 text-white hover:bg-black/80'
                : 'inset-0 justify-center rounded-2xl text-text-muted hover:bg-hover hover:text-text-primary aria-expanded:bg-hover',
            )}
          >
            {busy ? <Loader2 aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />
              : hasCover ? <Pencil aria-hidden="true" className="size-4" />
                : <ImagePlus aria-hidden="true" className="size-4" />}
            {hasCover ? 'Edit cover' : 'Add cover'}
          </button>
        </PopoverTrigger>
        <PopoverContent side="bottom" align={hasCover ? 'end' : 'center'} aria-label="Cover options" className="w-64 p-2">
          <button
            type="button"
            onClick={() => { setOpen(false); fileInput.current?.click(); }}
            className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-xs font-medium hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus"
          >
            <Upload aria-hidden="true" className="size-3.5 text-text-muted" />
            {imageUrl ? 'Replace image…' : 'Upload image…'}
          </button>
          <div className="mt-1 border-t border-subtle px-2 pb-1 pt-2.5">
            <div className="mb-2 text-xs text-text-muted">Colours</div>
            <div role="group" aria-label="Cover colours" className="grid grid-cols-6 gap-2">
              {COVER_COLORS.map((color) => (
                <button
                  key={color.id}
                  type="button"
                  aria-label={color.label}
                  title={color.label}
                  aria-pressed={Boolean(background) && color.id === colorId}
                  onClick={() => { setOpen(false); onPickColor(color.id); }}
                  style={{ background: color.background }}
                  className="aspect-square rounded-md ring-1 ring-inset ring-white/15 transition hover:scale-110 motion-reduce:transition-none aria-pressed:outline aria-pressed:outline-2 aria-pressed:outline-offset-2 aria-pressed:outline-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                />
              ))}
            </div>
          </div>
          {hasCover && (
            <div className="mt-2 border-t border-subtle pt-1">
              <button
                type="button"
                onClick={() => { setOpen(false); onRemove(); }}
                className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-xs font-medium text-danger hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus"
              >
                <Trash2 aria-hidden="true" className="size-3.5" />
                Remove cover
              </button>
            </div>
          )}
        </PopoverContent>
      </Popover>
    </div>
  );
}
