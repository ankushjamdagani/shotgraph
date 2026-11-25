import { useEffect, useState } from 'react';
import { apiJson } from '../../services/api';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog';
import { Input } from '../ui/input';

type ProviderStatus = { pending?: boolean; message?: string; error?: boolean };
type Runtime = { supported: boolean; installed: boolean; phase: string; release: string; directory: string; endpoint: string; failure?: string };
type Settings = { comfyEndpoint: string; managedByEnvironment: boolean; warning?: string };

export function AIProvidersPanel({ projectId }: { projectId?: string }) {
  const [settings, setSettings] = useState<Settings>();
  const [runtime, setRuntime] = useState<Runtime>();
  const [confirmInstall, setConfirmInstall] = useState(false);
  const [endpoint, setEndpoint] = useState('');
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
    if (runtime?.phase === 'ready') {
      setEndpoint(runtime.endpoint);
      setSettings((previous) => previous && { ...previous, warning: undefined });
    }
  }, [runtime?.phase, runtime?.endpoint]);

  const manage = async (action: 'install' | 'start' | 'stop') => {
    setConfirmInstall(false);
    try {
      setRuntime(await apiJson<Runtime>('/api/ai/providers/comfyui/runtime', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }), errorToast: false,
      }));
    } catch (error) {
      setStatus((previous) => ({ ...previous, comfy: { error: true, message: error instanceof Error ? error.message : 'Setup failed.' } }));
    }
  };
  const setupBusy = runtime && ['checking', 'downloading', 'starting'].includes(runtime.phase);

  const check = async (key: string, route: string, body: object, success: string) => {
    setStatus((previous) => ({ ...previous, [key]: { pending: true } }));
    try {
      await apiJson(route, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), errorToast: false,
      });
      if (key === 'comfy') setSettings((previous) => previous && { ...previous, warning: undefined });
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
      setImportStatus({ message: `${workflow.name} is ready to select on an Asset or Shot.${bindingNote}${unsupportedNote}` });
    } catch (error) {
      setImportStatus({ error: true, message: error instanceof Error ? error.message : 'Could not import the workflow.' });
    }
  };

  return <div>
      <section className="mt-6 space-y-3">
        <h3 className="text-sm font-semibold">ComfyUI</h3>
        <p className="text-sm text-text-muted">Connect a running ComfyUI server for image and video workflows.</p>
        <label className="block space-y-1 text-xs text-text-muted">
          <span>Local server URL</span>
          <Input value={endpoint} onChange={(event) => {
            setEndpoint(event.target.value);
            setStatus((previous) => ({ ...previous, comfy: {} }));
          }} disabled={!settings || settings.managedByEnvironment || status.comfy?.pending} />
        </label>
        {settings?.managedByEnvironment && <p className="text-xs text-text-muted">The server environment sets this address.</p>}
        {settings?.warning && <p role="alert" className="text-sm text-danger">{settings.warning}</p>}
        <Button disabled={!settings || !endpoint.trim() || status.comfy?.pending}
          onClick={() => void check('comfy', '/api/ai/providers/comfyui/connect', { endpoint: endpoint.trim() }, 'ComfyUI is reachable. You can import a workflow in project settings.')}>
          {settings?.managedByEnvironment ? 'Check connection' : 'Connect and save'}
        </Button>
        {feedback('comfy')}
        {runtime?.supported && <div className="space-y-2 rounded-md border border-subtle p-3">
          <h4 className="text-sm font-medium">Managed runtime</h4>
          <p className="text-sm text-text-muted">Shotgraph can install and start ComfyUI {runtime.release}. Models and workflows are configured separately.</p>
          {confirmInstall && <>
            <p className="break-all text-xs text-text-muted">Install from the official GitHub release using Git and uv. Python and PyTorch may require several GB of downloads.</p>
            <p className="break-all text-xs text-text-muted">{runtime.directory}</p>
          </>}
          <div className="flex flex-wrap gap-2">
            {!runtime.installed && !confirmInstall && <Button variant="quiet" disabled={setupBusy} onClick={() => setConfirmInstall(true)}>Set up for me</Button>}
            {confirmInstall && <>
              <Button onClick={() => void manage('install')}>Download and install</Button>
              <Button variant="quiet" onClick={() => setConfirmInstall(false)}>Cancel</Button>
            </>}
            {runtime.installed && <Button variant="quiet" disabled={setupBusy}
              onClick={() => void manage(runtime.phase === 'ready' ? 'stop' : 'start')}>
              {runtime.phase === 'ready' ? 'Stop managed runtime' : 'Start managed runtime'}
            </Button>}
          </div>
          {setupBusy && <p role="status" className="text-sm text-text-muted">{runtime.phase === 'downloading' ? 'Downloading the runtime and installing dependencies…' : 'Starting and checking the local runtime…'}</p>}
          {runtime.phase === 'ready' && <p role="status" className="text-sm text-text-muted">Managed runtime is running.</p>}
          {runtime.failure && <p role="alert" className="break-words text-sm text-danger">{runtime.failure}</p>}
        </div>}
        {projectId && <label className="block space-y-1 text-xs text-text-muted">
          <span>Import mapped workflow JSON</span>
          <Input type="file" accept=".json,application/json" disabled={importStatus?.pending} onChange={event => {
            const file = event.target.files?.[0];
            if (file) void importWorkflow(file);
            event.target.value = '';
          }} />
        </label>}
        {importStatus?.message && <p role={importStatus.error ? 'alert' : 'status'}
          className={importStatus.error ? 'text-sm text-danger' : 'text-sm text-text-muted'}>{importStatus.message}</p>}
      </section>
      <section className="mt-6 space-y-3 border-t border-subtle pt-5">
        <h3 className="text-sm font-semibold">Language engines</h3>
        {([['antigravity-cli', 'Antigravity'], ['codex-cli', 'Codex CLI'], ['claude-cli', 'Claude'], ['ollama', 'Ollama']] as const).map(([key, name]) =>
          <div key={key}>
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm">{name}</span>
              <Button variant="quiet" disabled={status[key]?.pending}
                onClick={() => void check(key, '/api/ai/test-connection', { modelEngine: key }, name + ' responded successfully.')}>
                Test {name}
              </Button>
            </div>
            {feedback(key)}
          </div>)}
      </section>
  </div>;
}

export function AIProvidersDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return <Dialog open={open} onOpenChange={next => { if (!next) onClose(); }}>
    <DialogContent>
      <DialogTitle>Settings</DialogTitle>
      <DialogDescription>AI providers for Shotgraph projects</DialogDescription>
      {open && <AIProvidersPanel />}
    </DialogContent>
  </Dialog>;
}
