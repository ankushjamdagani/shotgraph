import { useState } from 'react';
import { Loader2, Plus, Sparkles, Upload } from 'lucide-react';
import type { AiActionState } from '../ai/useAiAction';
import {
  Button,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from '../ui';
import { cn } from '../ui/cn';

const COUNTS = [1, 2, 3, 4, 5, 6];

/** An empty image card, or a small button. Clicking it offers every way to add an image: upload, link or generation. */
export function AddImageCard({
  busy,
  generating,
  room,
  action,
  onUpload,
  onFiles,
  onUrl,
  onGenerate,
  small,
}: {
  busy: boolean;
  generating: boolean;
  /** How many more images fit. */
  room: number;
  action: AiActionState;
  onUpload: () => void;
  onFiles: (files: FileList) => void;
  /** Resolves true once the image is added; the popover stays open otherwise. */
  onUrl: (url: string) => Promise<boolean>;
  onGenerate: (count: number) => void;
  small?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState('');
  const [adding, setAdding] = useState(false);
  const [count, setCount] = useState('4');
  const [dragOver, setDragOver] = useState(false);

  const addLink = async () => {
    if (!url.trim() || adding) return;
    setAdding(true);
    const added = await onUrl(url.trim());
    setAdding(false);
    if (!added) return;
    setUrl('');
    setOpen(false);
  };

  const wanted = Math.min(Number(count), room);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Add image"
          disabled={room <= 0 || (busy && !open)}
          className={cn(
            'grid place-items-center border border-dashed border-control text-sm outline-none transition hover:border-text-muted hover:text-text-primary focus-visible:ring-1 focus-visible:ring-focus disabled:pointer-events-none disabled:opacity-50 data-[state=open]:border-text-primary data-[state=open]:text-text-primary',
            small ? 'h-7 shrink-0 rounded px-2 text-text-primary' : 'aspect-video w-full rounded-md bg-surface text-text-muted',
          )}
        >
          <span className="flex items-center gap-1.5">
            {busy ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Plus className="size-3.5" aria-hidden="true" />
            )}
            {small ? 'Add' : 'Add image'}
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="bottom"
        align="end"
        aria-label="Add image"
        className="grid w-[540px] gap-3 p-3 sm:grid-cols-[200px_minmax(0,1fr)]"
      >
        <button
          type="button"
          aria-label="Upload images"
          onClick={() => {
            setOpen(false);
            onUpload();
          }}
          onDragOver={(event) => {
            if (!event.dataTransfer.types.includes('Files')) return;
            event.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragOver(false);
            if (!event.dataTransfer.files.length) return;
            setOpen(false);
            onFiles(event.dataTransfer.files);
          }}
          className={cn(
            'flex min-h-[112px] flex-col items-center justify-center gap-1 rounded-md border border-dashed bg-card px-4 text-center outline-none transition hover:border-text-muted hover:bg-hover focus-visible:ring-1 focus-visible:ring-focus',
            dragOver ? 'border-focus' : 'border-control',
          )}
        >
          <Upload className="mb-1 size-5" aria-hidden="true" />
          <span className="text-sm font-medium">Upload images</span>
          <span className="text-xs text-text-muted">Click, or drop files here</span>
        </button>

        <div className="min-w-0">
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void addLink();
            }}
          >
            <Input
              type="url"
              aria-label="Image link"
              placeholder="Paste an image link"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              className="h-8 text-sm"
            />
            <Button type="submit" size="sm" variant="secondary" className="h-8" disabled={!url.trim() || adding}>
              {adding ? <Loader2 className="animate-spin" aria-label="Adding" /> : 'Add'}
            </Button>
          </form>

          <div className="my-3 flex items-center gap-3 text-xs text-text-muted">
            <span className="h-px flex-1 bg-subtle" />
            or
            <span className="h-px flex-1 bg-subtle" />
          </div>

          <Select
            value={action.model?.id ?? ''}
            disabled={action.loading || action.choosing || !action.options.length}
            onValueChange={(id) => void action.choose(id)}
          >
            <SelectTrigger aria-label="Image model" className="h-8 w-full min-w-0 text-sm">
              <span className="truncate">
                {action.model?.label ?? (action.loading ? 'Loading models…' : 'Choose a model')}
              </span>
            </SelectTrigger>
            <SelectContent className="max-w-[320px]">
              {action.options.map((option) => (
                <SelectItem key={option.id} value={option.id} disabled={!option.available}>
                  {option.label}
                  <span className="ml-1.5 text-xs text-text-muted">
                    {option.available
                      ? [option.location === 'local' ? 'Local' : 'Hosted', option.cost].filter(Boolean).join(', ')
                      : option.reason}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {!action.loading && action.unavailableReason && (
            <p className="mt-1.5 text-xs text-text-muted">{action.unavailableReason}</p>
          )}
          <div className="mt-2 flex gap-2">
            <Select value={String(wanted)} onValueChange={setCount}>
              <SelectTrigger aria-label="Number of images" className="h-8 w-16 min-w-0 gap-1 px-2.5 text-sm">
                <span>×{wanted}</span>
              </SelectTrigger>
              <SelectContent>
                {COUNTS.map((option) => (
                  <SelectItem key={option} value={String(option)} disabled={option > room}>
                    ×{option}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              type="button"
              size="sm"
              variant="primary"
              className="h-8 flex-1"
              disabled={!action.ready || generating || wanted < 1}
              onClick={() => {
                setOpen(false);
                onGenerate(wanted);
              }}
            >
              {generating ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Sparkles aria-hidden="true" />}
              {generating ? 'Generating…' : 'Generate'}
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
