import { Fragment, useEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { Camera, ChevronDown, Film, ImageIcon, Plus, RefreshCw, Sparkles, Trash2, Upload } from 'lucide-react';
import { Popover } from 'radix-ui';
import { Button } from '../../ui/button';
import { cn } from '../../ui/cn';
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '../../ui/dropdown-menu';
import { CardFrame, ProtoCard } from './primitives';
import type { PrototypeVariant } from './variantTypes';

type Variant = 'gaps' | 'edges' | 'picker';
type Model = { id: string; label: string };
type Panel = {
  id: string;
  label: string;
  action: string;
  duration: number;
  framing: string;
  lens: string;
  move: string;
  ratio?: string;
  image?: string;
  previs?: boolean;
};
type Insert = { mode: 'panel' | 'scene'; gap: number };
const ratios = ['16:9', '2.39:1', '9:16'];
const textModels: Model[] = [{ id: 'claude', label: 'Claude Sonnet' }, { id: 'gemini', label: 'Gemini Pro' }, { id: 'local', label: 'Local text model' }];
const imageModels: Model[] = [{ id: 'sketch', label: 'Storyboard Sketch · ComfyUI' }, { id: 'gemini-image', label: 'Gemini Flash Image' }];
const frames = [1, 4, 2, 3].map((i) => `/experience-lab/frame-${i}.webp`);
const scenePanels: Panel[] = [
  { id: 'wide', label: 'Inside the signal box', action: 'Mara watches the red signal through the rain. Eli waits behind her.', duration: 4, framing: 'Wide shot', lens: '35mm', move: 'Static', image: frames[0] },
  { id: 'eli', label: 'Eli looks up', action: 'Eli turns toward Mara. Hold on him long enough for the hesitation to register.', duration: 3.5, framing: 'Close-up', lens: '85mm', move: 'Static', image: frames[1], previs: true },
  { id: 'mara', label: 'Mara at the window', action: 'Mara lifts the ticket and looks past her reflection toward the signal.', duration: 4, framing: 'Medium close-up', lens: '50mm', move: 'Push in', image: frames[2] },
  { id: 'lever', label: 'Hand on the lever', action: 'A gloved hand closes around the lever. Leave the movement unresolved.', duration: 2, framing: 'Insert', lens: '85mm', move: 'Static', image: frames[3] },
];
const duration = (seconds: number) => `${seconds.toFixed(1)}s`;

function switchingMenu(event: Event) {
  if (event.target instanceof Element && event.target.closest('[data-storyboard-menu-trigger]')) {
    event.preventDefault();
  }
}

function AiSplit({ label, id, active, setActive, model, models, onModel, run, primary, icon, disabled }: {
  label: string; id: string; active: string | null; setActive: Dispatch<SetStateAction<string | null>>;
  model: string; models: Model[]; onModel: (id: string) => void; run: () => void;
  primary?: boolean; icon?: ReactNode; disabled?: boolean;
}) {
  return (
    <div className={cn('inline-flex min-w-0 rounded-md', primary ? 'bg-[var(--action-primary)] text-[var(--action-primary-text)]' : 'border border-control bg-surface')}>
      <Button variant="ghost" size="sm" className="min-w-0 flex-1 justify-start rounded-r-none px-2 text-inherit hover:bg-current/10" onClick={run} disabled={disabled}>
        {icon ?? <Sparkles />}<span className="truncate">{label}</span>
      </Button>
      <DropdownMenu modal={false} open={active === id} onOpenChange={(open) => setActive((current) => open ? id : current === id ? null : current)}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" data-storyboard-menu-trigger aria-label={`Model for ${label}`}
            title={models.find(({ id }) => id === model)?.label} className="rounded-l-none border-l border-current/20 text-inherit hover:bg-current/10">
            <ChevronDown />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="z-[90]" onInteractOutside={switchingMenu}
          onCloseAutoFocus={(event) => { if (active && active !== id) event.preventDefault(); }}>
          <DropdownMenuRadioGroup value={model} onValueChange={onModel} aria-label="Generation model">
            {models.map(({ id, label }) => <DropdownMenuRadioItem key={id} value={id}>{label}</DropdownMenuRadioItem>)}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

function DraftForm({ insert, items, prompt, onPrompt, ratio, setRatio, model, onModel, active, setActive, placementOptions, onGap, onDraft, onBlank }: {
  insert: Insert; items: Panel[]; prompt: string; onPrompt: (value: string) => void; ratio: string; setRatio: (value: string) => void;
  model: string; onModel: (value: string) => void; active: string | null; setActive: Dispatch<SetStateAction<string | null>>;
  placementOptions?: { label: string; gap: number }[]; onGap?: (gap: number) => void; onDraft: () => void; onBlank: () => void;
}) {
  const before = items[insert.gap - 1];
  const after = items[insert.gap];
  const position = before && after ? `Between ${before.label} and ${after.label}` : before ? `After ${before.label}` : after ? `Before ${after.label}` : 'First panel';
  return (
    <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); onDraft(); }}>
      <div>
        <p className="text-sm font-semibold">{insert.mode === 'scene' ? 'Draft the scene' : 'Insert a panel'}</p>
        <p className="mt-0.5 text-xs leading-relaxed text-text-muted">{insert.mode === 'scene' ? items.length ? 'Replace the current sequence with a new draft.' : 'Start a new shot sequence from the scene.' : position}</p>
      </div>
      {onGap && items.length > 0 && (
        <fieldset className="flex flex-wrap gap-1">
          <legend className="mb-1 text-xs text-text-muted">Placement</legend>
          {placementOptions?.map(({ label, gap }) => (
            <Button key={label} variant={insert.gap === gap ? 'secondary' : 'quiet'} aria-pressed={insert.gap === gap}
              size="sm" onClick={() => onGap(gap)}>{label}</Button>
          ))}
        </fieldset>
      )}
      <label className="block space-y-1 text-xs">
        <span>Direction <span className="text-text-muted">(optional)</span></span>
        <textarea value={prompt} onChange={(event) => onPrompt(event.target.value)} rows={2}
          placeholder="Hold on her hand before the cut…"
          className="w-full resize-none rounded-md border border-control bg-canvas px-2 py-1.5 text-xs focus-visible:outline-focus" />
      </label>
      <fieldset className="flex flex-wrap items-center gap-1">
        <legend className="mb-1 text-xs text-text-muted">Aspect ratio</legend>
        {ratios.map((value) => (
          <Button key={value} variant={ratio === value ? 'secondary' : 'quiet'} size="sm" aria-pressed={ratio === value}
            onClick={() => setRatio(value)}>{value}</Button>
        ))}
      </fieldset>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {insert.mode === 'panel' && <Button size="sm" variant="quiet" onClick={onBlank}>Add blank</Button>}
        <AiSplit id="draft-model" label={insert.mode === 'scene' ? 'Draft scene' : 'Draft panel'} active={active} setActive={setActive}
          model={model} models={textModels} onModel={onModel} run={onDraft} primary />
      </div>
    </form>
  );
}

function DraftAnchor({ open, onOpenChange, children, form }: {
  open: boolean; onOpenChange: (open: boolean) => void; children: ReactNode; form: ReactNode;
}) {
  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Popover.Trigger asChild>{children}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content role="dialog" aria-label="Draft or insert panels" align="start" sideOffset={8} collisionPadding={12}
          onInteractOutside={(event) => {
            if (event.target instanceof Element && event.target.closest('[role="menu"]')) event.preventDefault();
          }}
          className="z-[80] w-72 max-w-[calc(100vw-24px)] rounded-xl border border-subtle bg-surface p-3 text-text-primary shadow-dialog">
          {form}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function StripHud({ variant }: { variant: Variant }) {
  const [items, setItems] = useState(scenePanels);
  const [selectedId, setSelected] = useState(scenePanels[1].id);
  const [overlay, setOverlay] = useState<string | null>(null);
  const [insert, setInsert] = useState<Insert | null>(null);
  const [prompt, setPrompt] = useState('');
  const [ratio, setRatio] = useState('2.39:1');
  const [textModel, setTextModel] = useState(textModels[0].id);
  const [refineModel, setRefineModel] = useState(textModels[0].id);
  const [imageModel, setImageModel] = useState(imageModels[0].id);
  const [feedback, setFeedback] = useState('');
  const [refine, setRefine] = useState('');
  const nextId = useRef(0);
  const strip = useRef<HTMLDivElement>(null);
  const upload = useRef<HTMLInputElement>(null);
  const selectedIndex = items.findIndex(({ id }) => id === selectedId);
  const panel = items[selectedIndex];
  const previewRatio = (panel?.ratio ?? '16:9').replace(':', ' / ');
  useEffect(() => {
    const item = strip.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!item || !strip.current) return;
    const pane = strip.current;
    const bound = pane.getBoundingClientRect();
    const rect = item.getBoundingClientRect();
    if (rect.left < bound.left) pane.scrollLeft += rect.left - bound.left - 4;
    if (rect.right > bound.right) pane.scrollLeft += rect.right - bound.right + 4;
  }, [selectedId]);

  const select = (id: string) => { setSelected(id); setOverlay(null); setInsert(null); setFeedback(''); };
  const setOpen = (id: string, open: boolean) => setOverlay((current) => open ? id : current === id ? null : current);
  const updatePanel = (patch: Partial<Panel>) => setItems((current) => current.map((item) => item.id === selectedId ? { ...item, ...patch } : item));
  const openDraft = (mode: Insert['mode'], gap: number, open: boolean) => {
    setOverlay(null);
    setInsert(open ? { mode, gap } : null);
    if (open) { setPrompt(''); setRatio(panel?.ratio ?? '2.39:1'); }
  };
  const addPanel = (blank = false) => {
    if (!insert) return;
    if (insert.mode === 'scene') {
      setItems(scenePanels.map((panel, index) => ({ ...panel, ratio, image: undefined, previs: false, action: index === 0 && prompt.trim() ? prompt.trim() : panel.action })));
      select(scenePanels[0].id);
      setFeedback('4 sample panels drafted');
      return;
    }
    const id = `new-${++nextId.current}`;
    const panel: Panel = { id, label: blank ? 'Untitled panel' : 'A moment before the cut', action: prompt.trim() || (blank ? '' : 'Hold a beat on the signal before cutting back to Mara.'), framing: 'Insert', lens: '50mm', move: 'Static', duration: 2, ratio };
    setItems((current) => [...current.slice(0, insert.gap), panel, ...current.slice(insert.gap)]);
    select(id);
    setFeedback(blank ? 'Blank panel added' : 'Sample panel drafted');
  };
  const remove = () => {
    const next = items.filter(({ id }) => id !== selectedId);
    setItems(next);
    select(next[Math.min(selectedIndex, next.length - 1)]?.id ?? '');
  };
  const placementOptions = [
    { label: 'First', gap: 0 },
    { label: 'Before selected', gap: selectedIndex },
    { label: 'After selected', gap: selectedIndex + 1 },
    { label: 'Last', gap: items.length },
  ].filter(({ gap }, index, options) => gap >= 0 && options.findIndex((option) => option.gap === gap) === index);
  const form = insert && <DraftForm insert={insert} items={items} prompt={prompt} onPrompt={setPrompt} ratio={ratio} setRatio={setRatio}
    model={textModel} onModel={setTextModel} active={overlay} setActive={setOverlay}
    placementOptions={placementOptions} onGap={variant === 'picker' && insert.mode === 'panel' ? (gap) => setInsert({ mode: 'panel', gap }) : undefined}
    onDraft={() => addPanel()} onBlank={() => addPanel(true)} />;
  const gapAnchor = (gap: number) => {
    const label = gap === 0 ? 'Insert before first panel' : gap === items.length ? 'Insert after last panel' : `Insert between panels ${gap} and ${gap + 1}`;
    return (
      <DraftAnchor open={insert?.mode === 'panel' && insert.gap === gap} onOpenChange={(open) => openDraft('panel', gap, open)} form={form}>
        <Button size="icon-sm" variant="quiet" aria-label={label} title={label} className="w-6 shrink-0 self-start rounded-md border border-dashed border-subtle text-text-muted aria-expanded:border-focus aria-expanded:bg-hover" style={{ marginTop: 19 }}>
          <Plus />
        </Button>
      </DraftAnchor>
    );
  };
  const field = (label: string, key: 'framing' | 'lens' | 'move', values: string[]) => panel && (
    <div className="min-w-0 space-y-1">
      <p className="text-xs text-text-muted">{label}</p>
      <DropdownMenu modal={false} open={overlay === key} onOpenChange={(open) => setOpen(key, open)}>
        <DropdownMenuTrigger asChild>
          <Button variant="secondary" size="sm" data-storyboard-menu-trigger aria-label={label} className="w-full justify-between gap-1">
            <span className="truncate">{panel[key]}</span><ChevronDown />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" onInteractOutside={switchingMenu}
          onCloseAutoFocus={(event) => { if (overlay && overlay !== key) event.preventDefault(); }}>
          <DropdownMenuRadioGroup value={panel[key]} onValueChange={(value) => updatePanel({ [key]: value })}>
            {values.map((value) => <DropdownMenuRadioItem key={value} value={value}>{value}</DropdownMenuRadioItem>)}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );

  return (
    <section aria-label="Storyboard HUD prototype" className="flex h-[570px] w-[460px] max-w-full flex-col overflow-hidden rounded-2xl border border-subtle bg-surface text-text-primary shadow-dialog">
      <header className="flex shrink-0 items-center gap-2 border-b border-subtle px-4 py-3">
        <Film aria-hidden className="size-4 text-text-muted" />
        <h2 className="text-sm font-semibold">Storyboard</h2>
        <span className="ml-auto truncate text-xs text-text-muted">INT. SIGNAL BOX · NIGHT</span>
      </header>
      <div className="shrink-0 border-b border-subtle bg-surface">
        <div className="flex h-10 items-center justify-between gap-2 px-4">
          <span className="text-xs text-text-muted"><span className="font-medium text-text-primary">{items.length} panels</span> · {duration(items.reduce((sum, item) => sum + item.duration, 0))}</span>
          <div className="flex items-center">
          {variant === 'picker' && items.length > 0 && (
            <DraftAnchor open={insert?.mode === 'panel'} onOpenChange={(open) => openDraft('panel', Math.max(0, selectedIndex + 1), open)} form={form}>
              <Button size="sm" variant="quiet"><Plus /> Insert <ChevronDown /></Button>
            </DraftAnchor>
          )}
            <DraftAnchor open={insert?.mode === 'scene'} onOpenChange={(open) => openDraft('scene', 0, open)} form={form}>
              <Button size="sm" variant="quiet"><Sparkles /> Draft scene <ChevronDown /></Button>
            </DraftAnchor>
          </div>
        </div>
        <div ref={strip} role="group" aria-label="Storyboard thumbnails" className="flex min-h-[106px] items-start gap-1.5 overflow-x-auto px-4 pb-2 pt-1">
          {items.map((item, index) => (
            <Fragment key={item.id}>
              {(variant === 'gaps' || (variant === 'edges' && (index === selectedIndex || index === selectedIndex + 1))) && gapAnchor(index)}
              <button type="button" aria-label={`Panel ${index + 1}: ${item.label}`} aria-pressed={item.id === selectedId} data-thumb-id={item.id}
                onKeyDown={(event) => {
                  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
                  const next = items[index + (event.key === 'ArrowLeft' ? -1 : 1)];
                  if (!next) return;
                  event.preventDefault();
                  select(next.id);
                  strip.current?.querySelector<HTMLElement>(`[data-thumb-id="${CSS.escape(next.id)}"]`)?.focus({ preventScroll: true });
                }}
                onClick={() => select(item.id)} className="w-[86px] shrink-0 rounded-md p-1 text-left hover:bg-hover focus-visible:outline-focus aria-pressed:bg-hover">
                <div className={cn('relative grid aspect-video place-items-center overflow-hidden rounded border border-subtle bg-canvas text-text-muted', item.id === selectedId && 'border-focus')}>
                  {item.image ? <img src={item.image} alt="" className="size-full object-cover" /> : <ImageIcon aria-hidden className="size-4" />}
                  <span className="absolute left-1 top-1 rounded bg-black/75 px-1 text-[10px] tabular-nums text-white">{index + 1}</span>
                </div>
                <span title={item.label} className="mt-1 block truncate text-xs font-medium">{item.label}</span>
                <span className="block text-[10px] tabular-nums text-text-muted">{duration(item.duration)}</span>
              </button>
            </Fragment>
          ))}
          {(variant === 'gaps' || (variant === 'edges' && selectedIndex === items.length - 1)) && gapAnchor(items.length)}
          {variant !== 'gaps' && !items.length && gapAnchor(0)}
        </div>
      </div>

      <div aria-label="Panel editor scroll area" className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {panel ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="truncate text-sm font-semibold">{panel.label}</h3>
              <Button size="icon-sm" variant="quiet" aria-label="Delete selected panel" title="Delete selected panel" onClick={remove}><Trash2 /></Button>
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(152px,38%)] items-start gap-3">
              <div className="relative grid aspect-video place-items-center overflow-hidden rounded-lg bg-canvas text-xs text-text-muted">
                {panel.image ? <img src={panel.image} alt={panel.label} className="h-full w-auto max-w-full object-cover" style={{ aspectRatio: previewRatio }} /> : <span className="flex items-center gap-2"><ImageIcon aria-hidden className="size-4" />No frame yet</span>}
                {panel.ratio && <span className="absolute bottom-1.5 left-1.5 rounded bg-surface/90 px-1.5 py-0.5 text-[10px]">{panel.ratio}</span>}
              </div>
              <div className="grid gap-2">
                <AiSplit label={panel.image ? 'Regenerate' : 'Generate frame'} id="frame-model" model={imageModel} models={imageModels}
                  active={overlay} setActive={setOverlay} onModel={setImageModel} icon={<RefreshCw />}
                  run={() => { updatePanel({ image: panel.image ?? frames[3] }); setFeedback('Sample frame ready'); }} />
                <Button size="sm" variant="secondary" onClick={() => upload.current?.click()}><Upload /> Import frame</Button>
                <input ref={upload} type="file" hidden accept="image/*" onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = () => { if (typeof reader.result === 'string') updatePanel({ image: reader.result }); };
                  reader.readAsDataURL(file);
                  event.target.value = '';
                }} />
                <label className="flex items-center justify-between gap-1 text-xs text-text-muted">Duration
                  <input type="number" min={0.5} step={0.5} value={panel.duration} onChange={(event) => updatePanel({ duration: Math.max(0.5, Number(event.target.value)) })}
                    className="h-7 w-14 rounded-md border border-control bg-canvas p-1 text-right text-text-primary" />
                </label>
                <Button size="sm" variant="quiet" onClick={() => { updatePanel({ previs: true }); setFeedback(panel.previs ? 'Previs is linked in this sample' : 'Sample Previs linked'); }}>
                  <Camera />{panel.previs ? 'Open Previs' : 'Create Previs'}
                </Button>
              </div>
            </div>
            <div className="space-y-3 border-t border-subtle pt-3">
              <h4 className="text-xs font-semibold">Shot &amp; continuity</h4>
              <div className="grid grid-cols-3 gap-2">
                {field('Framing', 'framing', ['Wide shot', 'Medium shot', 'Medium close-up', 'Close-up', 'Insert'])}
                {field('Lens', 'lens', ['24mm', '35mm', '50mm', '85mm'])}
                {field('Movement', 'move', ['Static', 'Push in', 'Pan', 'Tilt'])}
              </div>
              <label className="block space-y-1 text-xs text-text-muted">Action in frame
                <textarea rows={3} value={panel.action} onChange={(event) => updatePanel({ action: event.target.value })}
                  className="w-full resize-y rounded-md border border-control bg-canvas p-2 text-xs leading-relaxed text-text-primary focus-visible:outline-focus" />
              </label>
            </div>
          </div>
        ) : <p className="py-5 text-sm text-text-muted">Add a panel or draft the scene to start the storyboard.</p>}
      </div>

      <footer className="shrink-0 space-y-2 border-t border-subtle px-4 py-2">
        {panel && <div className="flex gap-2">
          <input aria-label="Refine direction" placeholder="Refine the selected panel…" value={refine} onChange={(event) => setRefine(event.target.value)}
            className="min-w-0 flex-1 rounded-md border border-control bg-canvas px-2 text-xs focus-visible:outline-focus" />
          <AiSplit label="Refine" id="refine-model" model={refineModel} models={textModels} active={overlay} setActive={setOverlay}
            onModel={setRefineModel} disabled={!refine.trim()} run={() => { updatePanel({ action: refine.trim() }); setRefine(''); setFeedback('Sample panel refined'); }} />
        </div>}
        <p role="status" className="text-[11px] text-text-muted">{feedback ? `${feedback} · prototype only` : 'Sample scene · AI actions are simulated'}</p>
      </footer>
    </section>
  );
}

function SampleCard() {
  return (
    <ProtoCard kind="storyboard" title="Signal box" body={<>
      <CardFrame><img src={frames[1]} alt="Eli turns toward Mara in the signal box" className="size-full object-cover" /></CardFrame>
      <div className="mt-2 flex items-center justify-between text-xs text-text-primary">Eli looks up <span className="tabular-nums text-text-muted">3.5s</span></div>
    </>} />
  );
}

export const storyboardStripVariants: PrototypeVariant[] = [
  { id: 'insert-gaps', name: 'Visible gaps', idea: 'A plus in each gap shows exactly where a new panel will land.', Card: SampleCard, Panel: () => <StripHud variant="gaps" /> },
  { id: 'insert-edges', name: 'Selected edges', idea: 'Two insertion handles appear beside the selected thumbnail. Choose a neighboring thumbnail to work in another gap.', Card: SampleCard, Panel: () => <StripHud variant="edges" /> },
  { id: 'insert-picker', name: 'Strip toolbar', idea: 'Thumbnails stay uninterrupted. A single Insert control opens the draft form with placement options.', Card: SampleCard, Panel: () => <StripHud variant="picker" /> },
];
