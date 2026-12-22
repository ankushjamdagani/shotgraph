import { useRef, useState } from 'react';
import { ImagePlus, Loader2, Pencil, Trash2, Upload } from 'lucide-react';
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '../ui/popover';
import { COVER_COLORS, coverBackground } from './coverColors';

interface IdeaCoverProps {
  title: string;
  imageUrl?: string;
  colorId?: string;
  busy: boolean;
  onUpload: (file: File) => void;
  onPickColor: (id: string) => void;
  onRemove: () => void;
}

/** The cover across the top of the Idea: a picture, a colour, or an empty box. Clicking anywhere on it opens its menu. */
export function IdeaCover({ title, imageUrl, colorId, busy, onUpload, onPickColor, onRemove }: IdeaCoverProps) {
  const [open, setOpen] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const background = imageUrl ? undefined : coverBackground(colorId);
  const hasCover = Boolean(imageUrl || background);

  return (
    <>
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
      <div
        data-art-exclusion
        data-testid={hasCover ? 'idea-cover' : undefined}
        className={`relative w-full overflow-hidden rounded-dialog border border-dashed border-control ${hasCover
          ? 'h-[clamp(180px,36vh,380px)]'
          : 'h-[clamp(90px,18vh,190px)] bg-card/40'}`}
      >
        {/* Inside the border, so the dashes stay on the page's colour. */}
        {background && <div aria-hidden="true" className="absolute inset-0" style={{ background }} />}
        {imageUrl && <img src={imageUrl} alt={`${title || 'Project'} cover`} className="size-full object-cover" />}
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              disabled={busy}
              className={`absolute inset-0 flex items-center justify-center text-sm font-medium transition motion-reduce:transition-none focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-focus ${hasCover
                ? `bg-black/15 text-white [@media(hover:none)]:bg-transparent ${open || busy ? '' : '[@media(hover:hover)]:opacity-0 hover:opacity-100 focus-visible:opacity-100'}`
                : 'text-text-muted hover:bg-hover hover:text-text-primary aria-expanded:bg-hover aria-expanded:text-text-primary'}`}
            >
              {/* The menu opens by these words, not below the whole box. On a cover they carry their own soft shade. */}
              <PopoverAnchor asChild>
                <span className={`inline-flex items-center gap-2 ${hasCover
                  ? 'rounded-full bg-black/45 px-3 py-1.5' : ''}`}>
                  {busy ? <Loader2 aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />
                    : hasCover ? <Pencil aria-hidden="true" className="size-4" />
                      : <ImagePlus aria-hidden="true" className="size-4" />}
                  {hasCover ? 'Edit cover' : 'Add cover'}
                </span>
              </PopoverAnchor>
            </button>
          </PopoverTrigger>
          <PopoverContent side="bottom" align="center" aria-label="Cover options" className="w-64 p-2">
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
    </>
  );
}
