import { invalidatePreflight } from '../../services/preflightCache';
import { LocalMediaSettings } from './LocalMediaSettings';
import { useEffect, useState } from 'react';
import { Accordion } from 'radix-ui';
import { Cable, Check, ChevronDown, Pencil, Plus, Server, SlidersHorizontal, Square } from 'lucide-react';
import { apiJson } from '../../services/api';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog';
import { Input } from '../ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { cn } from '../ui/cn';
import { ModelConnectionCard, type ConnectionModel, type ModelAccess } from './ModelConnectionCard';

type ProviderStatus = { pending?: boolean; message?: string; error?: boolean };
type Runtime = { supported: boolean; installed: boolean; phase: string; release: string; directory: string; endpoint: string; failure?: string };
type Settings = { comfyEndpoint: string; managedByEnvironment: boolean; warning?: string };

type Output = ConnectionModel['output'];
type Preferences = { ollamaModel?: string; models: Record<string, ModelAccess>; defaults: Partial<Record<Output, string>> };
type Workflow = { id: string; name: string; kind: 'image' | 'video'; reference?: boolean };
type PreferencePatch = { kind: 'ollama'; model: string | null } | { kind: 'access'; id: string; access: ModelAccess } | { kind: 'default'; media: Output; id: string | null };
const outputs = ['Text', 'Image', 'Video'] as const;
const engines = [
  ['antigravity-cli', 'Antigravity CLI'], ['codex-cli', 'Codex CLI'],
  ['claude-cli', 'Claude CLI'],
] as const;
const ollama: ConnectionModel = { id: 'engine:ollama', name: 'Ollama', output: 'Text' };
const languageModels: ConnectionModel[] = engines.map(([id, name]) => ({ id: 'engine:' + id, name, output: 'Text' }));

export function AIProvidersPanel({ projectId }: { projectId?: string }) {
  const [settings, setSettings] = useState<Settings>();
  const [runtime, setRuntime] = useState<Runtime>();
  const [confirmInstall, setConfirmInstall] = useState(false);
  const [endpoint, setEndpoint] = useState('');
  const [runtimePending, setRuntimePending] = useState(false);
  const [external, setExternal] = useState(false);
  const [connected, setConnected] = useState(false);
  const [editing, setEditing] = useState(false);
  const [workflows, setWorkflows] = useState<Workflow[]>([]);
  const [workflowError, setWorkflowError] = useState('');
  const [workflowVersion, setWorkflowVersion] = useState(0);
  const [preferences, setPreferences] = useState<Preferences>();
  const [preferencePending, setPreferencePending] = useState(false);
  const [preferenceError, setPreferenceError] = useState('');
  const [preferenceVersion, setPreferenceVersion] = useState(0);
  const [ollamaModels, setOllamaModels] = useState<{ installed: string[]; loaded: string[] | null }>();
  const [ollamaStatus, setOllamaStatus] = useState<ProviderStatus>();
  const [eleven, setEleven] = useState<{ availability: { status: string; reason?: string }; models: { id: string; label: string }[] }>();

  useEffect(() => {
    const controller = new AbortController();
    void apiJson<{ providers: Array<NonNullable<typeof eleven> & { id: string }> }>('/api/voice/providers', {
      signal: controller.signal, errorToast: false,
    }).then(result => setEleven(result.providers.find(provider => provider.id === 'elevenlabs'))).catch(() => {});
    return () => controller.abort();
  }, []);

  async function refreshOllama() {
    setOllamaStatus({ pending: true });
    try {
      setOllamaModels(await apiJson('/api/ai/providers/ollama', { errorToast: false }));
      setOllamaStatus(undefined);
    } catch (error) {
      setOllamaStatus({ error: true, message: error instanceof Error ? error.message : 'Ollama is unavailable.' });
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    void apiJson<Preferences>('/api/ai/providers/preferences', { signal: controller.signal, errorToast: false })
      .then(value => { if (!controller.signal.aborted) { setPreferences(value); setPreferenceError(''); } })
      .catch(error => { if (!controller.signal.aborted) setPreferenceError(error.message); });
    return () => controller.abort();
  }, [preferenceVersion]);

  useEffect(() => {
    setWorkflows([]);
    setWorkflowError('');
    if (!projectId) return;
    const controller = new AbortController();
    void apiJson<{ workflows: Workflow[] }>(`/api/projects/${projectId}/comfy/workflows?includeDisabled=true`, { signal: controller.signal, errorToast: false })
      .then(value => { if (!controller.signal.aborted) setWorkflows(value.workflows); })
      .catch(error => { if (!controller.signal.aborted) setWorkflowError(error.message); });
    return () => controller.abort();
  }, [projectId, workflowVersion]);
  const [status, setStatus] = useState<Record<string, ProviderStatus>>({});
  useEffect(() => {
    const controller = new AbortController();
    void apiJson<Settings>('/api/ai/providers', { signal: controller.signal }).then((data) => {
      setSettings(data);
      setEndpoint(data.comfyEndpoint);
    }).catch((error) => {
      if (!controller.signal.aborted) setStatus((previous) => ({ ...previous, comfy: { error: true, message: error.message } }));
    });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const result = await apiJson<Runtime>('/api/ai/providers/comfyui/runtime', { signal: controller.signal });
        if (controller.signal.aborted) return;
        setRuntime(result);
      } catch {
        // The rest of the provider settings remains usable.
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(poll, 1800);
      }
    };
    void poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, []);

  useEffect(() => {
    if (runtime?.phase === 'failed' && !external && !settings?.managedByEnvironment) setConnected(false);
  }, [runtime?.phase, external, settings?.managedByEnvironment]);

  useEffect(() => {
    if (runtime?.phase === 'ready') {
      setEndpoint(runtime.endpoint);
      setSettings((previous) => previous && { ...previous, comfyEndpoint: runtime.endpoint, warning: undefined });
    }
  }, [runtime?.phase, runtime?.endpoint]);

  const manage = async (action: 'install' | 'start' | 'stop') => {
    setConfirmInstall(false);
    setRuntimePending(true);
    try {
      setRuntime(await apiJson<Runtime>('/api/ai/providers/comfyui/runtime', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }), errorToast: false,
      }));
      if (action === 'stop') {
        setConnected(false);
        setEditing(false);
        setExternal(false);
        setStatus(previous => ({ ...previous, comfy: {} }));
      }
    } catch (error) {
      setStatus((previous) => ({ ...previous, comfy: { error: true, message: error instanceof Error ? error.message : 'Setup failed.' } }));
    } finally { setRuntimePending(false); }
  };
  const setupBusy = runtime && ['checking', 'downloading', 'starting'].includes(runtime.phase);

  const check = async (key: string, route: string, body: object, success: string) => {
    setStatus((previous) => ({ ...previous, [key]: { pending: true } }));
    try {
      const result = await apiJson<Partial<Settings>>(route, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), errorToast: false,
      });
      if (key === 'comfy') {
        if (result.comfyEndpoint) setEndpoint(result.comfyEndpoint);
        setSettings(previous => previous && { ...previous, ...result, warning: undefined });
        setConnected(true);
        setEditing(false);
      }
      setStatus((previous) => ({ ...previous, [key]: { message: success } }));
    } catch (error) {
      setStatus((previous) => ({ ...previous, [key]: { error: true, message: error instanceof Error ? error.message : 'Connection check failed.' } }));
    }
  };
  const feedback = (key: string) => {
    const result = status[key];
    return result?.pending || result?.message
      ? <p className={result.error ? 'text-sm text-danger' : 'text-sm text-text-muted'} role={result.error ? 'alert' : 'status'}>
        {result.pending ? 'Checking connection…' : result.message}
      </p>
      : null;
  };
  const [importStatus, setImportStatus] = useState<ProviderStatus>();
  const importWorkflow = async (file: File) => {
    if (!projectId) return;
    setImportStatus({ pending: true, message: 'Importing workflow…' });
    try {
      if (file.size > 1024 * 1024) throw new Error('Workflow files must be under 1 MB.');
      const configuration = JSON.parse(await file.text());
      const { workflow, capabilities } = await apiJson<{ workflow: { name: string }; capabilities?: { bindings?: string[]; unsupportedSettings?: string[] } }>(`/api/projects/${projectId}/comfy/workflows`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(configuration), errorToast: false,
      });
      const bindingNote = capabilities?.bindings?.length ? ` Bound: ${capabilities.bindings.join(', ')}.` : '';
      const unsupportedNote = capabilities?.unsupportedSettings?.length ? ` Unbound in workflow: ${capabilities.unsupportedSettings[0]}` : '';
      setWorkflowVersion(previous => previous + 1);
      setImportStatus({ message: `${workflow.name} is ready to select on an Asset or Shot.${bindingNote}${unsupportedNote}` });
    } catch (error) {
      setImportStatus({ error: true, message: error instanceof Error ? error.message : 'Could not import the workflow.' });
    }
  };

  async function updatePreference(patch: PreferencePatch) {
    setPreferencePending(true);
    setPreferenceError('');
    try {
      setPreferences(await apiJson<Preferences>('/api/ai/providers/preferences', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch), errorToast: false,
      }));
      invalidatePreflight();
    } catch (error) {
      setPreferenceError(error instanceof Error ? error.message : 'Could not save model settings.');
    } finally {
      setPreferencePending(false);
    }
  }

  const runtimeReady = runtime?.phase === 'ready';
  const canConnect = Boolean(external || runtimeReady || settings?.managedByEnvironment || runtime?.supported === false);
  const step = !canConnect ? 0 : connected && !editing ? 2 : 1;
  const workflowModels: ConnectionModel[] = workflows.map(workflow => ({
    id: 'workflow:' + workflow.id,
    name: workflow.name,
    output: workflow.kind === 'image' ? 'Image' : 'Video',
    detail: workflow.reference ? 'Accepts a reference image' : undefined,
    available: step === 2 || connected,
  }));
  const models = [...languageModels, ollama, ...workflowModels];
  const accessFor = (model: ConnectionModel): ModelAccess =>
    preferences?.models[model.id] ?? { enabled: true, allowed: [model.output] };

  function renderCard(model: ConnectionModel, engine?: string) {
    const isDefault = preferences?.defaults[model.output] === model.id;
    return (
      <ModelConnectionCard key={model.id} model={model} access={accessFor(model)} isDefault={isDefault}
        pending={!preferences || preferencePending}
        onAccess={access => void updatePreference({ kind: 'access', id: model.id, access })}
        onDefault={() => void updatePreference({ kind: 'default', media: model.output, id: isDefault ? null : model.id })}>
        {engine && <div className="mt-3 space-y-2">
          <Button variant="secondary" size="sm" disabled={status[engine]?.pending} aria-label={`Test ${model.name}`}
            onClick={() => void check(engine, '/api/ai/test-connection', { modelEngine: engine }, model.name + ' responded successfully.')}>Test connection</Button>
          {feedback(engine)}
        </div>}
      </ModelConnectionCard>
    );
  }

  return (
    <div className="space-y-4">
      {preferenceError && <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-danger">
        <span>{preferenceError}</span>
        <Button variant="secondary" size="sm" onClick={() => setPreferenceVersion(previous => previous + 1)}>Reload model settings</Button>
      </div>}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_280px]">
        <Accordion.Root type="multiple" defaultValue={['comfy']} className="min-w-0 space-y-3" onValueChange={values => {
          if (values.includes('ollama') && !ollamaModels && !ollamaStatus?.pending) void refreshOllama();
        }}>
          <Accordion.Item value="comfy" className="rounded-xl border border-subtle bg-surface">
            <Accordion.Header asChild><h3>
              <Accordion.Trigger className="group flex min-h-16 w-full items-center gap-3 rounded-xl px-4 text-left hover:bg-hover focus-visible:outline-focus">
                <Cable className="size-4 text-text-muted" />
                <span className="flex-1"><span className="block text-sm font-semibold">ComfyUI</span><span className="mt-1 block text-xs text-text-muted">Image and video workflows</span></span>
                <span className="text-xs text-text-muted">{connected ? 'Connected' : runtimeReady ? 'Runtime running' : 'Setup available'}</span>
                <ChevronDown className="size-4 shrink-0 transition-transform group-data-[state=open]:rotate-180 motion-reduce:transition-none" />
              </Accordion.Trigger>
            </h3></Accordion.Header>
            <Accordion.Content className="border-t border-subtle bg-app/40 p-4">
              <ol aria-label="ComfyUI setup progress" className="grid grid-cols-3 overflow-hidden rounded-lg border border-subtle bg-surface">
                {['Runtime', 'Connection', 'Workflows'].map((label, index) => (
                  <li key={label} aria-current={step === index ? 'step' : undefined}
                    className={cn('flex min-w-0 items-center justify-between gap-1 border-r border-subtle px-2 py-2 text-xs last:border-r-0 sm:px-3',
                      step === index ? 'bg-hover font-semibold text-text-primary' : 'text-text-muted')}>
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span className="hidden size-5 shrink-0 place-items-center rounded-full border border-subtle sm:grid">
                        {index < step ? <Check aria-label="Complete" className="size-3" /> : index + 1}
                      </span>{label}
                    </span>
                    {index === 0 && runtimeReady && <Button size="icon-sm" variant="quiet" title="Stop runtime" aria-label="Stop runtime"
                      disabled={runtimePending || status.comfy?.pending} onClick={() => void manage('stop')}><Square /></Button>}
                    {index === 1 && connected && !editing && <Button size="icon-sm" variant="quiet" title="Edit connection" aria-label="Edit connection"
                      onClick={() => { setEditing(true); setStatus(previous => ({ ...previous, comfy: {} })); }}><Pencil /></Button>}
                  </li>
                ))}
              </ol>

              {step === 0 && <section className="mt-4 space-y-3 rounded-xl border border-subtle bg-surface p-4">
                <h4 className="text-sm font-semibold">Start the local runtime</h4>
                <p className="text-sm text-text-muted">Launch managed ComfyUI or connect to a server that is already running.</p>
                {confirmInstall && <p className="break-words text-xs text-text-muted">Install ComfyUI {runtime?.release} in {runtime?.directory}. Git and uv are required. Dependencies may need several GB of downloads.</p>}
                <div className="flex flex-wrap gap-2">
                  {runtime?.supported && (runtime.installed || confirmInstall
                    ? <Button disabled={setupBusy || runtimePending} onClick={() => void manage(runtime.installed ? 'start' : 'install')}>{runtime.installed ? 'Start runtime' : 'Download and install'}</Button>
                    : <Button disabled={setupBusy || runtimePending} onClick={() => setConfirmInstall(true)}>Set up runtime</Button>)}
                  {confirmInstall && <Button variant="quiet" onClick={() => setConfirmInstall(false)}>Cancel</Button>}
                  <Button variant="secondary" disabled={runtimePending || setupBusy} onClick={() => setExternal(true)}>Use a running server</Button>
                </div>
                {setupBusy && <p role="status" className="text-sm text-text-muted">{runtime.phase === 'downloading' ? 'Downloading runtime and dependencies…' : 'Starting the local runtime…'}</p>}
                {runtime?.failure && <p role="alert" className="text-sm text-danger">{runtime.failure}</p>}
                {feedback('comfy')}
              </section>}

              {step === 1 && <section className="mt-4 space-y-3 rounded-xl border border-subtle bg-surface p-4">
                <h4 className="text-sm font-semibold">{editing ? 'Edit connection' : 'Connect to ComfyUI'}</h4>
                {settings?.warning && <p role="alert" className="text-xs text-danger">{settings.warning}</p>}
                <form className="space-y-3" onSubmit={event => {
                  event.preventDefault();
                  if (endpoint.trim() && !status.comfy?.pending) void check('comfy', '/api/ai/providers/comfyui/connect', { endpoint: endpoint.trim() }, 'ComfyUI is reachable.');
                }}>
                  <label className="block space-y-1 text-xs text-text-muted">
                    <span>Local server URL</span>
                    <Input value={endpoint} inputMode="url" spellCheck={false} disabled={!settings || settings.managedByEnvironment || status.comfy?.pending}
                      onChange={event => { setEndpoint(event.target.value); setStatus(previous => ({ ...previous, comfy: {} })); }} />
                  </label>
                  {settings?.managedByEnvironment && <p className="text-xs text-text-muted">The server environment sets this address.</p>}
                  <div className="flex flex-wrap gap-2">
                    <Button type="submit" disabled={!settings || !endpoint.trim() || status.comfy?.pending}>
                      {settings?.managedByEnvironment ? 'Check connection' : editing ? 'Save and connect' : 'Connect to server'}
                    </Button>
                    {editing && <Button variant="quiet" onClick={() => { setEndpoint(settings?.comfyEndpoint ?? ''); setEditing(false); }}>Cancel</Button>}
                    {external && !editing && <Button variant="quiet" onClick={() => setExternal(false)}>Back</Button>}
                  </div>
                </form>
                {feedback('comfy')}
              </section>}

              {step === 2 && <>
                {!projectId && <p className="mt-4 rounded-lg border border-subtle bg-surface p-4 text-sm text-text-muted">Open a project’s AI Providers settings to import and manage its workflows.</p>}
                {projectId && <ul aria-label="Workflows" className="mt-4 grid gap-3 sm:grid-cols-2">
                  <li className="flex">
                    <label className="relative flex min-h-24 w-full items-center gap-3 rounded-xl border border-dashed border-control bg-surface px-4 py-3 text-sm font-semibold hover:bg-hover focus-within:ring-1 focus-within:ring-focus">
                      <Plus className="size-4 shrink-0" />Import workflow
                      <input aria-label="Import workflow" className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-wait" type="file"
                        accept=".json,application/json" disabled={importStatus?.pending} onChange={event => {
                          const file = event.target.files?.[0];
                          if (file) void importWorkflow(file);
                          event.target.value = '';
                        }} />
                    </label>
                  </li>
                  {workflowModels.map(model => renderCard(model))}
                </ul>}
                {workflowError && <p role="alert" className="mt-3 text-sm text-danger">{workflowError}</p>}
                {importStatus?.message && <p role={importStatus.error ? 'alert' : 'status'} className={cn('mt-3 text-sm', importStatus.error ? 'text-danger' : 'text-text-muted')}>{importStatus.message}</p>}
              </>}
            </Accordion.Content>
          </Accordion.Item>

          <Accordion.Item value="language" className="rounded-xl border border-subtle bg-surface">
            <Accordion.Header asChild><h3>
              <Accordion.Trigger className="group flex min-h-16 w-full items-center gap-3 rounded-xl px-4 text-left hover:bg-hover focus-visible:outline-focus">
                <Server className="size-4 text-text-muted" />
                <span className="flex-1"><span className="block text-sm font-semibold">Language engines</span><span className="mt-1 block text-xs text-text-muted">Local command-line engines</span></span>
                <ChevronDown className="size-4 transition-transform group-data-[state=open]:rotate-180 motion-reduce:transition-none" />
              </Accordion.Trigger>
            </h3></Accordion.Header>
            <Accordion.Content className="border-t border-subtle bg-app/40 p-4">
              <ul aria-label="Language engine models" className="grid gap-3 sm:grid-cols-2">
                {languageModels.map((model, index) => renderCard(model, engines[index][0]))}
              </ul>
            </Accordion.Content>
          </Accordion.Item>
          <Accordion.Item value="ollama" className="rounded-xl border border-subtle bg-surface">
            <Accordion.Header asChild><h3>
              <Accordion.Trigger className="group flex min-h-16 w-full items-center gap-3 rounded-xl px-4 text-left hover:bg-hover focus-visible:outline-focus">
                <Server className="size-4 text-text-muted" />
                <span className="flex-1"><span className="block text-sm font-semibold">Ollama</span><span className="mt-1 block text-xs text-text-muted">Installed and loaded local models</span></span>
                <ChevronDown className="size-4 transition-transform group-data-[state=open]:rotate-180 motion-reduce:transition-none" />
              </Accordion.Trigger>
            </h3></Accordion.Header>
            <Accordion.Content className="space-y-3 border-t border-subtle bg-app/40 p-4">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-sm font-semibold">Local models</h4>
                <Button variant="secondary" size="sm" disabled={ollamaStatus?.pending} onClick={() => void refreshOllama()}>Refresh models</Button>
              </div>
              {ollamaStatus?.pending && <p role="status" className="text-sm text-text-muted">Checking Ollama…</p>}
              {ollamaStatus?.error && <p role="alert" className="text-sm text-danger">{ollamaStatus.message}</p>}
              {ollamaModels && <div className="space-y-2">
                <p className="text-xs text-text-muted">{ollamaModels.loaded === null ? 'Loaded model status unavailable.' : ollamaModels.loaded.length
                  ? `Loaded: ${ollamaModels.loaded.join(', ')}` : 'No model currently loaded.'}</p>
                <Select value={preferences?.ollamaModel ?? 'auto'} disabled={!preferences || preferencePending}
                  onValueChange={model => void updatePreference({ kind: 'ollama', model: model === 'auto' ? null : model })}>
                  <SelectTrigger aria-label="Default Ollama model" className="w-full min-w-0 [&>span:first-child]:truncate"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="auto">Use qwen3:4b fallback</SelectItem>
                    {preferences?.ollamaModel && !ollamaModels.installed.includes(preferences.ollamaModel) &&
                      <SelectItem value={preferences.ollamaModel} disabled>{preferences.ollamaModel} · unavailable</SelectItem>}
                    {ollamaModels.installed.filter(model => model !== 'auto').map(model => <SelectItem key={model} value={model}>{model}</SelectItem>)}
                  </SelectContent>
                </Select>
                <p className="text-xs text-text-muted">{ollamaModels.installed.length
                  ? 'Used when an Ollama action has no model override.'
                  : 'Install a model in Ollama, then refresh this list.'}</p>
              </div>}
              <ul aria-label="Ollama model access">{renderCard(ollama, 'ollama')}</ul>
            </Accordion.Content>
          </Accordion.Item>

          <Accordion.Item value="elevenlabs" className="rounded-xl border border-subtle bg-surface">
            <Accordion.Header asChild><h3>
              <Accordion.Trigger className="group flex min-h-16 w-full items-center gap-3 rounded-xl px-4 text-left hover:bg-hover focus-visible:outline-focus">
                <Cable className="size-4 text-text-muted" />
                <span className="flex-1"><span className="block text-sm font-semibold">ElevenLabs</span><span className="mt-1 block text-xs text-text-muted">Text to speech</span></span>
                <ChevronDown className="size-4 transition-transform group-data-[state=open]:rotate-180 motion-reduce:transition-none" />
              </Accordion.Trigger>
            </h3></Accordion.Header>
            <Accordion.Content className="space-y-3 border-t border-subtle bg-app/40 p-4">
              <p className="text-sm text-text-muted">{eleven?.availability.status === 'ready'
                ? 'API key configured. Test the connection before selecting a character voice.'
                : 'Set ELEVENLABS_API_KEY in the Shotgraph server environment and restart the server.'}</p>
              {eleven && <ul className="grid gap-3 sm:grid-cols-2">
                {eleven.models.map(model => <li key={model.id} className="rounded-xl border border-subtle bg-surface p-4">
                  <h4 className="text-sm font-semibold">{model.label}</h4><p className="mt-1 text-xs text-text-muted">Voice</p>
                </li>)}
              </ul>}
              <Button variant="secondary" size="sm" disabled={eleven?.availability.status !== 'ready' || status.elevenlabs?.pending}
                onClick={() => void check('elevenlabs', '/api/ai/providers/elevenlabs/test', {}, 'ElevenLabs voice catalog is reachable.')}>Test ElevenLabs connection</Button>
              {feedback('elevenlabs')}
            </Accordion.Content>
          </Accordion.Item>
          <LocalMediaSettings />
        </Accordion.Root>

        <aside aria-label="Workspace defaults" className="min-w-0 rounded-xl border border-subtle bg-surface lg:sticky lg:top-0">
          <div className="border-b border-subtle px-4 py-4">
            <h3 className="flex items-center gap-2 text-sm font-semibold"><SlidersHorizontal className="size-4 text-text-muted" />Workspace defaults</h3>
            <p className="mt-1 text-xs text-text-muted">Used when a supported generation action inherits its model.</p>
          </div>
          <ul className="divide-y divide-subtle px-4">
            {outputs.map(output => {
              const selected = preferences?.defaults[output];
              const options = models.filter(model => model.output === output && model.available !== false
                && accessFor(model).enabled && accessFor(model).allowed.includes(output));
              const unavailable = selected && !options.some(model => model.id === selected);
              return <li key={output} className="grid grid-cols-[72px_minmax(0,1fr)] items-center gap-x-2 py-2.5">
                <span className="text-xs font-medium">{output}</span>
                <Select value={selected ?? 'auto'} disabled={!preferences || preferencePending || (!selected && !options.length)}
                  onValueChange={id => void updatePreference({ kind: 'default', media: output, id: id === 'auto' ? null : id })}>
                  <SelectTrigger aria-label={`${output} workspace default`} className="w-full min-w-0 [&>span:first-child]:truncate"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="auto">{options.length ? 'Automatic' : 'No available models'}</SelectItem>
                    {unavailable && <SelectItem value={selected} disabled>Default unavailable</SelectItem>}
                    {options.map(model => <SelectItem key={model.id} value={model.id}>{model.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </li>;
            })}
          </ul>
        </aside>
      </div>
    </div>
  );
}

export function AIProvidersDialog({ open, onClose, projectId }: { open: boolean; onClose: () => void; projectId?: string }) {
  return <Dialog open={open} onOpenChange={next => { if (!next) onClose(); }}>
    <DialogContent className="max-w-5xl">
      <DialogTitle>AI Providers</DialogTitle>
      <DialogDescription className="mb-5">Connect your providers and manage the models available in Shotgraph.</DialogDescription>
      {open && <AIProvidersPanel projectId={projectId} />}
    </DialogContent>
  </Dialog>;
}
