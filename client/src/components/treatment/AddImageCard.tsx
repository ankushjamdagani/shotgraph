import { useState } from 'react';
import { ImagePlus, Link, Loader2, Sparkles, Upload } from 'lucide-react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Input,
} from '../ui';
import { cn } from '../ui/cn';

/** An empty image card. Clicking it offers every way to add an image. */
export function AddImageCard({
  label,
  hint,
  busy,
  disabled,
  generateLabel,
  canGenerate,
  onUpload,
  onUrl,
  onGenerate,
  className,
}: {
  label: string;
  hint?: string;
  busy?: boolean;
  disabled?: boolean;
  generateLabel: string;
  canGenerate: boolean;
  onUpload: () => void;
  /** Resolves true once the image is added; the dialog stays open otherwise. */
  onUrl: (url: string) => Promise<boolean>;
  onGenerate: () => void;
  className?: string;
}) {
  const [askUrl, setAskUrl] = useState(false);
  const [url, setUrl] = useState('');
  const [adding, setAdding] = useState(false);

  const submit = async () => {
    if (!url.trim() || adding) return;
    setAdding(true);
    const added = await onUrl(url.trim());
    setAdding(false);
    if (!added) return;
    setUrl('');
    setAskUrl(false);
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={label}
            disabled={disabled || busy}
            className={cn(
              'flex min-h-[134px] flex-col items-center justify-center gap-1.5 rounded-md border border-dashed border-control px-3 text-center text-xs text-text-muted outline-none transition hover:border-text-muted hover:text-text-primary focus-visible:ring-1 focus-visible:ring-focus disabled:pointer-events-none disabled:opacity-60 data-[state=open]:border-text-muted data-[state=open]:text-text-primary',
              className,
            )}
          >
            {busy ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <ImagePlus className="size-4" aria-hidden="true" />
            )}
            <span>{hint ?? label}</span>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem onSelect={onUpload}>
            <Upload aria-hidden="true" />
            Upload
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setAskUrl(true)}>
            <Link aria-hidden="true" />
            From a link
          </DropdownMenuItem>
          <DropdownMenuItem disabled={!canGenerate} onSelect={onGenerate}>
            <Sparkles aria-hidden="true" />
            {generateLabel}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={askUrl} onOpenChange={(open) => !adding && setAskUrl(open)}>
        <DialogContent className="max-w-md" aria-describedby={undefined}>
          <DialogTitle>Add an image from a link</DialogTitle>
          <form
            className="mt-3 flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <Input
              autoFocus
              type="url"
              aria-label="Image link"
              placeholder="https://"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
            />
            <Button type="submit" variant="primary" disabled={!url.trim() || adding}>
              {adding && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
              Add
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
