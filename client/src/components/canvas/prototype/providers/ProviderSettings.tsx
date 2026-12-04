import { useState } from 'react';
import { AudioLines, Check, ChevronRight, Clapperboard, Image, Search, Type } from 'lucide-react';
import { Badge } from '../../../ui/badge';
import { Button } from '../../../ui/button';
import { Input } from '../../../ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../../ui/select';
import { Checkbox, Switch } from '../../../ui/switch';
import { cn } from '../../../ui/cn';
import { ModelOnboarding } from './ModelOnboarding';
import { media, type Media, type Model, type Policy } from './providerCatalog';

const icons = { Text: Type, Image, Video: Clapperboard, Voice: AudioLines, 'Sound effects': AudioLines, Music: AudioLines };

function status(model: Model, config: Policy[string]) {
  if (model.connected === false) return 'Needs connection';
  if (!config.enabled) return 'Disabled';
  if (!config.allowed.length) return 'No outputs allowed';
  return 'Ready';
}

export function ProviderSettings({ catalog, policy, filter, setFilter, defaults, onDefault, onPolicy, onAdd }: {
  catalog: Model[];
  policy: Policy;
  filter: Media | 'All';
  setFilter: (filter: Media | 'All') => void;
  defaults: Partial<Record<Media, string>>;
  onDefault: (type: Media, model?: string) => void;
  onPolicy: (id: string, policy: Policy[string]) => void;
  onAdd: (model: Model, policy: Policy[string]) => void;
}) {
  const [search, setSearch] = useState('');
  const [provider, setProvider] = useState('all');
  const [selected, setSelected] = useState('');
  const providers = [...new Set(catalog.map(model => model.provider))];
  const visible = catalog.filter(model =>
    (filter === 'All' || model.media.includes(filter)) &&
    (provider === 'all' || `provider:${model.provider}` === provider) &&
    [model.name, model.provider, model.identifier].some(value => value?.toLowerCase().includes(search.trim().toLowerCase())));
  const focused = visible.find(model => model.id === selected) ?? visible[0];
  const config = focused && policy[focused.id];

  function addModel(model: Model, access: Policy[string]) {
    onAdd(model, access);
    setSelected(model.id);
    setSearch('');
    setProvider('all');
    setFilter('All');
  }

  return (
    <>
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight md:text-4xl">AI providers</h1>
          <p className="mt-2 text-sm text-text-muted">Register models, control their outputs, and choose workspace defaults.</p>
        </div>
        <ModelOnboarding models={catalog} onAdd={addModel} />
      </div>

      <div className="mb-6 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-subtle bg-card sm:grid-cols-3 lg:grid-cols-6" aria-label="Media coverage">
        {media.map(type => {
          const Icon = icons[type];
          const count = catalog.filter(model => model.connected !== false && policy[model.id].enabled && policy[model.id].allowed.includes(type)).length;
          return (
            <button type="button" key={type} aria-pressed={filter === type} onClick={() => setFilter(filter === type ? 'All' : type)}
              className={cn('min-w-0 bg-surface px-4 py-4 text-left transition-colors hover:bg-hover focus-visible:z-10 focus-visible:outline-focus', filter === type && 'bg-hover')}>
              <span className="flex items-center gap-2 text-xs font-medium"><Icon className="size-4 shrink-0 text-text-muted" />{type}</span>
              <span className="mt-3 block font-mono text-2xl leading-none">{count}</span>
              <span className="mt-2 block text-xs text-text-muted">{count === 1 ? 'model ready' : 'models ready'}</span>
            </button>
          );
        })}
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(310px,0.65fr)]">
        <section className="min-w-0 overflow-hidden rounded-xl border border-subtle bg-surface" aria-label="Model catalog">
          <div className="space-y-4 border-b border-subtle p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">Model catalog</h2>
              <span className="text-xs text-text-muted">{visible.length} of {catalog.length} models{filter !== 'All' && ` · ${filter}`}</span>
            </div>
            <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
              <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-text-muted" />
                <Input aria-label="Search models" placeholder="Search models or providers" className="pl-9" value={search} onChange={event => setSearch(event.target.value)} />
              </div>
              <Select value={provider} onValueChange={setProvider}>
                <SelectTrigger aria-label="Filter by provider"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All providers</SelectItem>
                  {providers.map(name => <SelectItem key={name} value={`provider:${name}`}>{name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>

          {visible.length === 0 && <div className="p-6 text-sm text-text-muted">No models match these filters. <Button variant="quiet" onClick={() => { setSearch(''); setProvider('all'); setFilter('All'); }}>Clear filters</Button></div>}
          <ul className="max-h-[520px] divide-y divide-subtle overflow-auto">
            {visible.map(model => (
              <li key={model.id}>
                <button type="button" aria-pressed={focused?.id === model.id} onClick={() => setSelected(model.id)}
                  className={cn('grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-l-2 border-transparent px-4 py-3 text-left transition-colors hover:bg-hover focus-visible:outline-focus sm:px-5', focused?.id === model.id && 'border-l-focus bg-hover')}>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold">{model.name}</span>
                    <span className="mt-1 block truncate text-xs text-text-muted">{model.provider} · {model.media.join(' / ')}</span>
                  </span>
                  <span className="flex items-center gap-2 text-xs text-text-muted">
                    {status(model, policy[model.id]) === 'Ready' && <Check className="size-3.5" />}
                    {status(model, policy[model.id])}
                    <ChevronRight className="size-4" />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>

        <div className="min-w-0 space-y-5">
          {focused && config && (
            <section className="min-w-0 rounded-xl border border-subtle bg-surface p-5" aria-label="Model details">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <Badge>{focused.provider}</Badge>
                <label className="flex items-center gap-2 text-xs text-text-muted">
                  <Switch aria-label={`Enable ${focused.name}`} checked={config.enabled} onCheckedChange={enabled => onPolicy(focused.id, { ...config, enabled })} />
                  {config.enabled ? 'Enabled' : 'Disabled'}
                </label>
              </div>
              <h2 className="mt-4 break-words text-xl font-semibold">{focused.name}</h2>
              <p className="mt-1 break-all text-xs text-text-muted">{focused.source ?? 'Sample connection'}{focused.identifier && ` · ${focused.identifier}`}</p>
              {focused.connected === false && <p className="mt-3 text-sm text-text-muted">This sample entry needs a connection before it can run.</p>}
              <div className="mt-5 border-t border-subtle pt-4">
                <h3 className="text-sm font-semibold">Supported outputs</h3>
                <p className="mt-1 text-xs text-text-muted">{focused.media.join(' · ')}</p>
                {!!focused.capabilities?.length && <p className="mt-2 text-xs text-text-muted">{focused.capabilities.map(capability => capability === 'reference' ? 'Accepts reference images' : 'Supports image-to-video').join(' · ')}</p>}
              </div>
              <fieldset className="mt-5 space-y-1">
                <legend className="mb-1 text-sm font-semibold">Allowed in Shotgraph</legend>
                {focused.media.map(type => (
                  <div key={type} className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle py-2">
                    <label className="flex items-center gap-2 text-sm">
                      <Checkbox aria-label={`Allow ${type} for ${focused.name}`} checked={config.allowed.includes(type)}
                        onCheckedChange={checked => onPolicy(focused.id, { ...config, allowed: checked ? [...config.allowed, type] : config.allowed.filter(item => item !== type) })} />
                      {type}
                    </label>
                    {defaults[type] === focused.id
                      ? <Button size="sm" variant="quiet" onClick={() => onDefault(type)}>Clear {type.toLowerCase()} default</Button>
                      : <Button size="sm" variant="quiet" disabled={focused.connected === false || !config.enabled || !config.allowed.includes(type)} onClick={() => onDefault(type, focused.id)}>Set as {type.toLowerCase()} default</Button>}
                  </div>
                ))}
              </fieldset>
            </section>
          )}
        </div>
      </div>
    </>
  );
}
