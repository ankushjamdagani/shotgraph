import { useState } from 'react';
import { ArrowLeft, ArrowRight, AudioLines, Clapperboard, Image, Settings2, Sparkles, Type } from 'lucide-react';
import { Button, buttonVariants } from '../../../ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../../ui/select';
import { ProviderConnections } from './ProviderConnections';
import { ProviderSettings } from './ProviderSettings';
import { models, newPolicy, stages, unavailableReason, type Media, type Model, type Operation, type Policy } from './providerCatalog';

const icons = { Text: Type, Image, Video: Clapperboard, Voice: AudioLines, 'Sound effects': AudioLines, Music: AudioLines };
const operations = stages.flatMap(stage => stage.operations);
type Selections = Partial<Record<string, string>>;
const inherit = 'inherit';

function ModelPicker({ catalog, operation, policy, value, onChange, label, inherited }: {
  catalog: Model[];
  operation: Operation;
  policy: Policy;
  value?: string;
  onChange: (value: string | undefined) => void;
  label: string;
  inherited?: string;
}) {
  const candidates = catalog.filter(model => model.media.includes(operation.output));
  return (
    <Select value={value ?? inherit} onValueChange={id => onChange(id === inherit ? undefined : id)}>
      <SelectTrigger aria-label={label} className="w-full min-w-0 [&>span:first-child]:truncate"><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value={inherit}>{inherited ?? 'First available model'}</SelectItem>
        {candidates.map(model => {
          const reason = unavailableReason(model, operation, policy);
          return (
            <SelectItem key={model.id} value={model.id} disabled={!!reason}>
              {model.name}{reason ? ` · ${reason}` : ''}
            </SelectItem>
          );
        })}
      </SelectContent>
    </Select>
  );
}

export function ProviderLab() {
  const [tab, setTab] = useState<'workflow' | 'settings'>('settings');
  const [settingsView, setSettingsView] = useState<'catalog' | 'connections'>('connections');
  const [operationId, setOperationId] = useState('motion');
  const [registeredModels, setCatalog] = useState(models);
  const [comfyConnected, setComfyConnected] = useState(false);
  const catalog = registeredModels.map(model => model.provider === 'ComfyUI' ? { ...model, connected: comfyConnected } : model);
  const [policy, setPolicy] = useState(newPolicy);
  const [defaults, setDefaults] = useState<Selections>({});
  const [overrides, setOverrides] = useState<Selections>({});
  const [once, setOnce] = useState<Selections>({});
  const [filter, setFilter] = useState<Media | 'All'>('All');
  const [runs, setRuns] = useState<{ action: string; model: string }[]>([]);
  const operation = operations.find(item => item.id === operationId)!;
  const OutputIcon = icons[operation.output];
  const available = catalog.filter(model => model.media.includes(operation.output) && !unavailableReason(model, operation, policy));
  const savedDefault = defaults[operation.output];
  const nodeOverride = overrides[operationId];
  const runOverride = once[operationId];
  const selected = runOverride ?? nodeOverride ?? savedDefault;
  const effective = selected ? available.find(model => model.id === selected) : available[0];
  const source = runOverride ? 'This run' : nodeOverride ? 'Node override' : savedDefault ? 'Workspace default' : 'First available';
  const blockedModel = catalog.find(model => model.id === selected);

  function updatePolicy(id: string, next: Policy[string]) {
    setPolicy(previous => ({ ...previous, [id]: next }));
  }

  function setWorkspaceDefault(type: Media, value?: string) {
    setDefaults(previous => ({ ...previous, [type]: value }));
  }

  const settingsProps = {
    catalog,
    policy,
    onPolicy: updatePolicy,
    onAdd: (model: Model, access: Policy[string]) => {
      setCatalog(previous => [...previous, model]);
      updatePolicy(model.id, access);
    },
    renderDefault: (type: Media) => <ModelPicker catalog={catalog} operation={{ id: 'default', label: type, output: type, surface: 'Workspace' }}
      policy={policy} value={defaults[type]} onChange={value => setDefaults(previous => ({ ...previous, [type]: value }))}
      label={`${type} workspace default`} />,
  };

  return (
    <div className="min-h-screen bg-app text-text-primary">
      <header className="border-b border-subtle bg-surface">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-5 py-4 md:px-10">
          <div className="flex items-center gap-3">
            <a className={buttonVariants({ variant: "quiet", size: "icon" })} href="/prototypes" aria-label="Back to prototypes"><ArrowLeft /></a>
            <span className="font-semibold">Shotgraph<span className="mx-3 text-text-muted">/</span>AI provider lab</span>
          </div>
          <nav aria-label="Prototype views" className="flex gap-1 rounded-lg border border-subtle p-1">
            <Button variant={tab === 'workflow' ? 'soft' : 'quiet'} aria-pressed={tab === 'workflow'} onClick={() => setTab('workflow')}><Sparkles />Workflow</Button>
            <Button variant={tab === 'settings' ? 'soft' : 'quiet'} aria-pressed={tab === 'settings'} onClick={() => setTab('settings')}><Settings2 />Settings</Button>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-5 py-8 md:px-10 md:py-12">
        {tab === 'workflow' ? (
          <>
          <div className="mb-8">
            <h1 className="text-3xl font-semibold tracking-tight md:text-4xl">Model selection</h1>
            <p className="mt-2 max-w-2xl text-sm text-text-muted">Choose a model where you work. Keep a workspace default, override it on a node, or change it for a single run.</p>
          </div>
          <div className="grid items-start gap-6 md:grid-cols-[240px_minmax(0,1fr)] lg:grid-cols-[260px_minmax(0,1fr)]">
            <aside aria-label="AI actions" className="rounded-xl border border-subtle bg-surface max-h-48 overflow-auto p-3 md:max-h-[72vh]">
              {stages.map(stage => (
                <div key={stage.label} className="mb-3 last:mb-0">
                  <h2 className="px-2 py-2 text-xs font-semibold text-text-muted">{stage.label}</h2>
                  {stage.operations.map(item => {
                    const Icon = icons[item.output];
                    return <Button key={item.id} variant={item.id === operationId ? 'soft' : 'quiet'} aria-pressed={item.id === operationId}
                      className="h-auto min-h-9 w-full justify-start whitespace-normal py-2 text-left" onClick={() => setOperationId(item.id)}>
                      <Icon />{item.label}
                    </Button>;
                  })}
                </div>
              ))}
            </aside>

            <div className="min-w-0 space-y-5 md:sticky md:top-5">
              <section className="overflow-hidden rounded-xl border border-subtle bg-surface" aria-label="Generation action">
                {['motion', 'frames', 'reference-frame'].includes(operationId) && (
                  <img src="/experience-lab/frame-1.webp" alt="Storyboard frame from the prototype scene" className="h-40 w-full object-cover object-center sm:h-56" />
                )}
                <div className="space-y-5 p-5 sm:p-6">
                  <div>
                    <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-text-muted"><OutputIcon className="size-4" />{operation.surface}{operation.existing === false && ' · Proposed'}{operation.rules && ' · Rules today · AI option proposed'}</div>
                    <h2 className="text-xl font-semibold">{operation.label}</h2>
                  </div>
                  {operationId === 'motion' && (
                    <Button variant="secondary" onClick={() => setOperationId('motion-code')}>Choose the motion source model <ArrowRight /></Button>
                  )}
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <p className="mb-2 text-sm font-medium">Node model</p>
                      <ModelPicker catalog={catalog} operation={operation} policy={policy} value={nodeOverride}
                        onChange={value => setOverrides(previous => ({ ...previous, [operationId]: value }))}
                        label="Node model" inherited="Use workspace default" />
                    </div>
                    <div>
                      <p className="mb-2 text-sm font-medium">Run model</p>
                      <ModelPicker catalog={catalog} operation={operation} policy={policy} value={runOverride}
                        onChange={value => setOnce(previous => ({ ...previous, [operationId]: value }))}
                        label="Run model" inherited="Use node or workspace model" />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-subtle pt-4">
                    <div className="text-sm" aria-live="polite">
                      <p className="font-medium">{effective?.name ?? 'Choose an available model'}</p>
                      <p className="mt-1 text-xs text-text-muted">
                        {effective ? `${source} · ${operation.output}`
                          : blockedModel ? `${blockedModel.name} · ${unavailableReason(blockedModel, operation, policy)}`
                          : `No enabled model can produce ${operation.output.toLowerCase()} for this action.`}
                      </p>
                    </div>
                    {effective ? <Button onClick={() => {
                      setRuns(previous => [{ action: operation.label, model: effective.name }, ...previous]);
                      setOnce(previous => ({ ...previous, [operationId]: undefined }));
                    }}>Simulate run <ArrowRight /></Button> : <Button onClick={() => { setFilter(operation.output); setSettingsView('catalog'); setTab('settings'); }}>Open provider settings</Button>}
                  </div>
                </div>
              </section>

              <section className="rounded-xl border border-subtle bg-surface p-5" aria-label="Run history">
                <h2 className="text-sm font-semibold">Simulated runs</h2>
                {runs.length === 0 ? <p className="mt-2 text-sm text-text-muted">Run an action to see the model recorded with its output.</p> :
                  <ul className="mt-2 max-h-52 divide-y divide-subtle overflow-auto" aria-live="polite">
                    {runs.map((run, index) => <li key={runs.length - index} className="flex flex-wrap justify-between gap-1 py-2 text-sm"><span>{run.action}</span><span className="text-text-muted">{run.model}</span></li>)}
                  </ul>}
              </section>
            </div>
          </div>
          </>
        ) : null}
        <div hidden={tab !== 'settings'}>
            <nav aria-label="Settings variants" className="mb-5 flex flex-wrap gap-1 border-b border-subtle pb-2">
              <Button variant={settingsView === 'connections' ? 'soft' : 'quiet'} aria-pressed={settingsView === 'connections'} onClick={() => setSettingsView('connections')}>Connections</Button>
              <Button variant={settingsView === 'catalog' ? 'soft' : 'quiet'} aria-pressed={settingsView === 'catalog'} onClick={() => setSettingsView('catalog')}>Catalog</Button>
            </nav>
            <div hidden={settingsView !== 'connections'}><ProviderConnections {...settingsProps} defaults={defaults} onDefault={setWorkspaceDefault} comfyConnected={comfyConnected} onComfyConnection={setComfyConnected} /></div>
            <div hidden={settingsView !== 'catalog'}>
              <ProviderSettings {...settingsProps} filter={filter} setFilter={setFilter} defaults={defaults}
                onDefault={setWorkspaceDefault} />
            </div>
        </div>
      </main>
    </div>
  );
}
