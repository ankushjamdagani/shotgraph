import { useState, type ReactNode } from 'react';
import { Accordion } from 'radix-ui';
import { ArrowRight, Cable, Check, ChevronDown, Cloud, Pencil, Power, Server, Square, SlidersHorizontal } from 'lucide-react';
import { Badge } from '../../../ui/badge';
import { Button } from '../../../ui/button';
import { Input } from '../../../ui/input';
import { Checkbox, Switch } from '../../../ui/switch';
import { cn } from '../../../ui/cn';
import { ModelOnboarding } from './ModelOnboarding';
import { media, type Media, type Model, type Policy } from './providerCatalog';

export function ProviderConnections({ catalog, policy, onPolicy, onAdd, onDefault, defaults, renderDefault, comfyConnected, onComfyConnection }: {
  catalog: Model[];
  comfyConnected: boolean;
  onComfyConnection: (connected: boolean) => void;
  policy: Policy;
  onPolicy: (id: string, policy: Policy[string]) => void;
  onAdd: (model: Model, policy: Policy[string]) => void;
  onDefault: (type: Media, model?: string) => void;
  defaults: Partial<Record<Media, string>>;
  renderDefault: (type: Media) => ReactNode;
}) {
  const [endpoint, setEndpoint] = useState('http://127.0.0.1:8190');
  const [savedEndpoint, setSavedEndpoint] = useState(endpoint);
  const [managed, setManaged] = useState(false);
  const [connectionOpen, setConnectionOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean }>();
  const [expanded, setExpanded] = useState(['ComfyUI']);
  const [checks, setChecks] = useState<Record<string, boolean>>({});
  const providers = [
    { id: 'ComfyUI', name: 'ComfyUI' },
    { id: 'Language engines', name: 'Language engines' },
    ...[...new Set(catalog.filter(model => !['ComfyUI', 'Local CLI', 'Local'].includes(model.provider))
      .map(model => model.provider))].map(name => ({ id: `provider:${name}`, name })),
  ];

  function addModel(model: Model, config: Policy[string]) {
    onAdd(model, config);
    const group = ['Local CLI', 'Local'].includes(model.provider) ? 'Language engines' : model.provider === 'ComfyUI' ? 'ComfyUI' : `provider:${model.provider}`;
    setExpanded(previous => previous.includes(group) ? previous : [...previous, group]);
  }

  function saveEndpoint() {
    if (!managed) return;
    try {
      const url = new URL(endpoint.trim());
      if (!['http:', 'https:'].includes(url.protocol) || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || url.username || url.password || url.search || url.hash) {
        throw new Error();
      }
      setSavedEndpoint(url.href.replace(/\/$/, ''));
      setEndpoint(url.href.replace(/\/$/, ''));
      onComfyConnection(true);
      setFeedback(undefined);
      setConnectionOpen(false);
    } catch {
      setFeedback({ text: 'Enter a local HTTP or HTTPS server URL without credentials, query parameters, or a fragment.', error: true });
    }
  }

  function stopRuntime() {
    setManaged(false);
    setEndpoint(savedEndpoint);
    setFeedback(undefined);
    setConnectionOpen(false);
    onComfyConnection(false);
  }

  const step = !managed ? 0 : comfyConnected && !connectionOpen ? 2 : 1;
  const connectionForm = (editing: boolean) => (
    <form className="space-y-3" onSubmit={event => { event.preventDefault(); saveEndpoint(); }}>
      <label className="block space-y-1.5 text-sm font-medium">
        <span>Local server URL</span>
        <Input value={endpoint} inputMode="url" spellCheck={false} autoComplete="off" aria-invalid={feedback?.error}
          aria-describedby={feedback ? 'comfy-connection-feedback' : undefined} onChange={event => {
            setEndpoint(event.target.value);
            setFeedback(undefined);
          }} />
      </label>
      {feedback && <p id="comfy-connection-feedback" role="alert" className="text-sm text-danger">{feedback.text}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit">{editing ? 'Save and connect' : 'Connect to server'}<ArrowRight /></Button>
        {editing && <Button variant="quiet" onClick={() => {
          setEndpoint(savedEndpoint);
          setFeedback(undefined);
          setConnectionOpen(false);
        }}>Cancel</Button>}
      </div>
    </form>
  );

  return (
    <>
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight md:text-4xl">AI providers</h1>
          <p className="mt-2 text-sm text-text-muted">Configure provider connections and choose which models appear in Shotgraph.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3"><Badge>Simulated connections</Badge><ModelOnboarding models={catalog} onAdd={addModel} /></div>
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Accordion.Root type="multiple" value={expanded} onValueChange={setExpanded} className="min-w-0 space-y-3">
        {providers.map(({ id, name }) => {
          const comfy = id === 'ComfyUI';
          const languages = id === 'Language engines';
          const entries = catalog.filter(model => languages ? ['Local CLI', 'Local'].includes(model.provider) : model.provider === name);
          const active = entries.filter(model => model.connected !== false && policy[model.id].enabled && policy[model.id].allowed.length);
          const activeMedia = media.filter(type => active.some(model => policy[model.id].allowed.includes(type)));
          return (
            <Accordion.Item key={id} value={id} className="rounded-xl border border-subtle bg-surface">
              <Accordion.Header>
                <Accordion.Trigger className="group flex min-h-16 w-full items-center gap-3 rounded-xl px-4 py-3 text-left hover:bg-hover focus-visible:outline-focus sm:px-5">
                  {comfy ? <Cable className="size-4 shrink-0 text-text-muted" /> : languages ? <Server className="size-4 shrink-0 text-text-muted" /> : <Cloud className="size-4 shrink-0 text-text-muted" />}
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-sm font-semibold">{name}</span>
                    <span className="mt-1 block text-xs text-text-muted">{activeMedia.length ? activeMedia.join(' · ') : 'No active outputs'}</span>
                  </span>
                  <Badge className="shrink-0 tabular-nums">{comfy && !comfyConnected ? managed ? 'Awaiting connection' : 'Runtime stopped' : `${active.length} of ${entries.length} ready`}</Badge>
                  <ChevronDown className="size-4 shrink-0 text-text-muted transition-transform group-data-[state=open]:rotate-180 motion-reduce:transition-none" />
                </Accordion.Trigger>
              </Accordion.Header>
              <Accordion.Content className="border-t border-subtle bg-app/40 px-4 pb-5 sm:px-5">
                {comfy && (
                  <div className="pt-4">
                    <ol className="grid grid-cols-3 overflow-hidden rounded-lg border border-subtle bg-surface" aria-label="ComfyUI setup progress">
                      {['Runtime', 'Connection', 'Workflows'].map((label, index) => (
                        <li key={label} aria-current={step === index ? 'step' : undefined}
                          className={cn('flex min-w-0 items-center justify-between gap-1 border-r border-subtle px-1.5 py-2 text-xs last:border-r-0 sm:px-3',
                            step === index ? 'bg-hover font-semibold text-text-primary' : 'text-text-muted')}>
                          <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
                            <span className={cn('hidden size-5 shrink-0 place-items-center rounded-full border border-subtle font-mono text-[11px] sm:grid', step === index && 'border-focus')}>
                              {index < step ? <Check aria-label="Complete" className="size-3.5" /> : index + 1}
                            </span>
                            <span>{label}</span>
                          </div>
                          {index === 0 && managed && (
                            <Button variant="quiet" size="sm" className="px-1 sm:px-2" aria-label="Stop runtime" title="Stop runtime" onClick={stopRuntime}><Square className="lg:hidden" /><span className="hidden lg:inline">Stop runtime</span></Button>
                          )}
                          {index === 1 && comfyConnected && !connectionOpen && (
                            <Button variant="quiet" size="sm" className="px-1 sm:px-2" aria-label="Edit connection" title="Edit connection" onClick={() => setConnectionOpen(true)}><Pencil className="lg:hidden" /><span className="hidden lg:inline">Edit</span></Button>
                          )}
                        </li>
                      ))}
                    </ol>

                    {!managed && (
                      <section className="mt-4 rounded-xl border border-subtle bg-surface px-4 py-5 sm:px-5">
                        <div className="flex items-start gap-3">
                          <div className="grid size-9 shrink-0 place-items-center rounded-lg border border-subtle bg-card"><Power className="size-4 text-text-muted" /></div>
                          <div>
                            <h3 className="text-base font-semibold">Start the local runtime</h3>
                            <p className="mt-1 text-sm leading-relaxed text-text-muted">Launch ComfyUI so Shotgraph can connect and use your image and video workflows.</p>
                            <Button className="mt-4" onClick={() => setManaged(true)}>Start runtime<ArrowRight /></Button>
                          </div>
                        </div>
                      </section>
                    )}

                    {step === 1 && (
                      <section className="mt-4 space-y-4 rounded-xl border border-subtle bg-surface p-4 sm:p-5">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div><h3 className="text-base font-semibold">{connectionOpen ? 'Edit connection' : 'Connect to ComfyUI'}</h3>
                            <p className="mt-1 text-sm text-text-muted">{connectionOpen
                              ? 'Your current connection stays active until you save a new address.'
                              : 'The runtime is running. Confirm the address to unlock your workflows.'}</p>
                          </div>
                        </div>
                        {connectionForm(connectionOpen)}
                      </section>
                    )}

                    <span className="sr-only" role="status">{comfyConnected ? 'Connected. Workflows are available.' : managed ? 'Runtime started. Connect to ComfyUI.' : 'Runtime stopped.'}</span>
                  </div>
                )}
                {(!comfy || step === 2) && (
                  <ul aria-label={comfy ? 'Workflows' : `${name} models`} className="mt-4 grid gap-3 xl:grid-cols-2">
                    {comfy && <li><ModelOnboarding models={catalog} onAdd={addModel} initialSource="ComfyUI workflow" triggerLabel="Register workflow" card /></li>}
                    {entries.map(model => {
                      const config = policy[model.id];
                      const capabilities = model.capabilities?.map(capability => capability === 'reference' ? 'Accepts reference images' : 'Supports image-to-video');
                      return <li key={model.id} className="min-w-0 rounded-xl border border-subtle bg-surface p-4">
                        <div className="flex items-center justify-between gap-3">
                          <h3 className="min-w-0 break-words text-sm font-semibold">{model.name}</h3>
                          <Switch checked={config.enabled} aria-label={`Enable ${model.name}`} onCheckedChange={enabled => onPolicy(model.id, { ...config, enabled })} />
                        </div>
                        {model.identifier && <p className="mt-1 break-all font-mono text-xs text-text-muted">{model.identifier}</p>}
                        {model.connected === false && <p className="mt-1 text-xs text-text-muted">Needs connection</p>}
                        <fieldset className="mt-2 min-w-0">
                          <legend className="text-xs font-semibold">Outputs</legend>
                          {model.media.map(type => <div key={type} className="flex flex-wrap items-center justify-between gap-x-2 border-b border-subtle py-1">
                            <label className="flex min-h-8 items-center gap-2 text-sm">
                              <Checkbox checked={config.allowed.includes(type)} aria-label={`Allow ${type} for ${model.name}`}
                                onCheckedChange={checked => onPolicy(model.id, { ...config, allowed: checked ? [...config.allowed, type] : config.allowed.filter(item => item !== type) })} />
                              {type}
                            </label>
                            {defaults[type] === model.id
                              ? <Button variant="quiet" size="sm" onClick={() => onDefault(type)} aria-label={`Clear ${type.toLowerCase()} default`}>Clear default</Button>
                              : <Button variant="quiet" size="sm" disabled={model.connected === false || !config.enabled || !config.allowed.includes(type)}
                                  onClick={() => onDefault(type, model.id)} aria-label={`Set ${model.name} as ${type.toLowerCase()} default`}>Set as default</Button>}
                          </div>)}
                        </fieldset>
                        {!!capabilities?.length && <p className="mt-2 text-xs text-text-muted">{capabilities.join(' · ')}</p>}
                        {languages && <div className="mt-3 flex flex-wrap items-center gap-2">
                          <Button variant="secondary" size="sm" aria-label={`Test ${model.name}`} onClick={() => setChecks(previous => ({ ...previous, [model.id]: true }))}>Test connection</Button>
                          {checks[model.id] && <p role="status" className="text-xs text-text-muted">Sample connection check passed.</p>}
                        </div>}
                      </li>;
                    })}
                  </ul>
                )}
              </Accordion.Content>
            </Accordion.Item>
          );
        })}
        </Accordion.Root>
        <aside aria-label="Workspace defaults" className="min-w-0 rounded-xl border border-subtle bg-surface lg:sticky lg:top-5">
          <div className="border-b border-subtle px-5 py-4">
            <h2 className="flex items-center gap-2 text-sm font-semibold"><SlidersHorizontal className="size-4 text-text-muted" />Workspace defaults</h2>
            <p className="mt-1 text-xs leading-relaxed text-text-muted">Used by generation actions that inherit their model.</p>
          </div>
          <ul className="divide-y divide-subtle px-5">
            {media.map(type => {
              const selected = catalog.find(model => model.id === defaults[type]);
              const unavailable = selected && (selected.connected === false || !policy[selected.id].enabled || !policy[selected.id].allowed.includes(type));
              return <li key={type} className="grid grid-cols-[96px_minmax(0,1fr)] items-center gap-x-2 py-2.5">
                <p className="text-xs font-medium">{type}</p>
                {renderDefault(type)}
                {unavailable && <p className="col-start-2 mt-1 text-xs text-text-muted">Default unavailable</p>}
              </li>;
            })}
          </ul>
        </aside>
      </div>
    </>
  );
}
