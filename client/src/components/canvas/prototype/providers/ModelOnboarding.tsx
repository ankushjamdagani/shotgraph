import { useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, Cable, Cloud, Plus, Server } from 'lucide-react';
import { Button } from '../../../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '../../../ui/dialog';
import { Input } from '../../../ui/input';
import { Checkbox, Switch } from '../../../ui/switch';
import { media, type Media, type Model, type Policy } from './providerCatalog';

type Source = 'Hosted API' | 'Local runtime' | 'ComfyUI workflow';
const sources = [
  { name: 'Hosted API', description: 'Register a provider and its model ID.', icon: Cloud },
  { name: 'Local runtime', description: 'Register a model served on this machine.', icon: Server },
  { name: 'ComfyUI workflow', description: 'Register a named workflow for image or video.', icon: Cable },
] as const;

export function ModelOnboarding({ models, onAdd, initialSource, initialProvider = '', triggerLabel = 'Add model', card = false }: {
  models: Model[];
  initialSource?: Source;
  initialProvider?: string;
  triggerLabel?: string;
  card?: boolean;
  onAdd: (model: Model, policy: Policy[string]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState<Source>();
  const [review, setReview] = useState(false);
  const [name, setName] = useState('');
  const [provider, setProvider] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [supported, setSupported] = useState<Media[]>([]);
  const [allowed, setAllowed] = useState<Media[]>([]);
  const [reference, setReference] = useState(false);
  const [animate, setAnimate] = useState(false);
  const [enabled, setEnabled] = useState(true);

  const providerName = source === 'ComfyUI workflow' ? 'ComfyUI' : provider.trim();
  const duplicate = models.some(model => model.provider.toLowerCase() === providerName.toLowerCase()
    && (model.identifier ?? model.id).toLowerCase() === identifier.trim().toLowerCase());
  const valid = !!(name.trim() && identifier.trim() && providerName && supported.length && !duplicate);

  function begin() {
    setSource(initialSource);
    setReview(false);
    setName('');
    setProvider(initialProvider);
    setIdentifier('');
    setSupported([]);
    setAllowed([]);
    setReference(false);
    setAnimate(false);
    setEnabled(true);
  }

  function goBack() {
    if (review) {
      setReview(false);
      return;
    }
    setSource(undefined);
    setSupported([]);
    setReference(false);
    setAnimate(false);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid || !source) return;
    if (!review) {
      setAllowed(supported);
      setReview(true);
      return;
    }
    const capabilities: Model['capabilities'] = [];
    if (reference && supported.includes('Image')) capabilities.push('reference');
    if (animate && supported.includes('Video')) capabilities.push('image-to-video');
    onAdd({
      id: crypto.randomUUID(),
      identifier: identifier.trim(),
      name: name.trim(),
      provider: providerName,
      media: supported,
      capabilities,
      source,
    }, { enabled, allowed });
    setOpen(false);
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {card ? (
          <button type="button" onClick={begin} className="flex min-h-24 w-full items-center gap-3 rounded-xl border border-dashed border-control bg-surface px-4 py-3 text-left transition-colors hover:bg-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-focus">
            <span className="grid size-8 shrink-0 place-items-center rounded-md border border-subtle bg-card"><Plus className="size-4" /></span>
            <span className="text-sm font-semibold">{triggerLabel}</span>
          </button>
        ) : <Button size="lg" onClick={begin}><Plus /> {triggerLabel}</Button>}
      </DialogTrigger>
      <DialogContent className="max-w-xl">
        <DialogTitle>{review ? 'Review model access' : source ? 'Register model' : 'Add a model'}</DialogTitle>
        <DialogDescription>{review
          ? 'Choose which outputs become available in Shotgraph.'
          : 'This prototype registers sample connections. Use sample identifiers and keep credentials out of the form.'}</DialogDescription>
        {!source ? (
          <div className="mt-6 grid gap-2">
            {sources.map(item => <Button key={item.name} variant="secondary" className="h-auto justify-start gap-4 whitespace-normal p-4 text-left" onClick={() => setSource(item.name)}>
              <item.icon />
              <span className="flex-1"><span className="block text-sm">{item.name}</span><span className="mt-1 block font-normal text-text-muted">{item.description}</span></span>
              <ArrowRight />
            </Button>)}
          </div>
        ) : (
          <form className="mt-6 space-y-5" onSubmit={submit}>
            {review ? (
              <>
                <div className="rounded-xl border border-subtle bg-app p-4">
                  <p className="font-semibold">{name}</p><p className="mt-1 break-all font-mono text-xs text-text-muted">{providerName} / {identifier}</p>
                </div>
                <fieldset className="flex flex-wrap gap-4">
                  <legend className="mb-2 text-sm font-medium">Allowed outputs</legend>
                  {supported.map(type => <label key={type} className="flex items-center gap-2 text-sm">
                    <Checkbox checked={allowed.includes(type)} onCheckedChange={checked => setAllowed(previous => checked ? [...previous, type] : previous.filter(item => item !== type))} />{type}
                  </label>)}
                </fieldset>
                <label className="flex items-center gap-3 text-sm"><Switch checked={enabled} onCheckedChange={setEnabled} />Enable in model pickers</label>
              </>
            ) : (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="space-y-1 text-sm">Display name<Input value={name} onChange={event => setName(event.target.value)} required maxLength={80} /></label>
                  {source !== 'ComfyUI workflow' && <label className="space-y-1 text-sm">Provider or runtime<Input value={provider} onChange={event => setProvider(event.target.value)} required maxLength={80} /></label>}
                  <label className="space-y-1 text-sm sm:col-span-2">{source === 'ComfyUI workflow' ? 'Workflow ID' : 'Model ID'}<Input value={identifier} onChange={event => setIdentifier(event.target.value)} required aria-invalid={duplicate} maxLength={150} /></label>
                </div>
                {duplicate && <p role="alert" className="text-sm text-text-primary">This provider and model ID are already in the catalog.</p>}
                <fieldset className="flex flex-wrap gap-4">
                  <legend className="mb-2 text-sm font-medium">Supported outputs</legend>
                  {media.filter(type => source !== 'ComfyUI workflow' || type === 'Image' || type === 'Video').map(type => <label key={type} className="flex items-center gap-2 text-sm">
                    <Checkbox checked={supported.includes(type)} onCheckedChange={checked => setSupported(previous => checked ? [...previous, type] : previous.filter(item => item !== type))} />{type}
                  </label>)}
                </fieldset>
                {supported.includes('Image') && <label className="flex items-center gap-2 text-sm"><Checkbox checked={reference} onCheckedChange={checked => setReference(checked === true)} />Accepts reference images</label>}
                {supported.includes('Video') && <label className="flex items-center gap-2 text-sm"><Checkbox checked={animate} onCheckedChange={checked => setAnimate(checked === true)} />Supports image-to-video</label>}
              </>
            )}
            <div className="flex justify-between gap-3 border-t border-subtle pt-4">
              <Button variant="quiet" onClick={goBack}><ArrowLeft /> Back</Button>
              <Button type="submit" disabled={!valid}>{review ? 'Add to catalog' : 'Review access'} <ArrowRight /></Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
