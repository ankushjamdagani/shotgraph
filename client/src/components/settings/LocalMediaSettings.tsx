import { useState } from 'react';
import { Accordion } from 'radix-ui';
import { ChevronDown, Image } from 'lucide-react';
import { apiJson } from '../../services/api';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';

type Descriptor = { id: string; availability: { status: string; reason?: string } };
const runtimes = [
  { id: 'bonsai', label: 'Bonsai Image 4B', media: 'Image', detail: 'MLX 1-bit', href: 'https://github.com/PrismML-Eng/Bonsai-Image-Demo' },
  { id: 'klein', label: 'FLUX.2 Klein 4B', media: 'Image', detail: 'MLX 4-bit', href: 'https://github.com/mflux-community/mflux' },
  { id: 'kokoro', label: 'Kokoro 82M', media: 'Voice', detail: 'Local speech', href: 'https://github.com/remsky/Kokoro-FastAPI' },
] as const;

export function LocalMediaSettings() {
  const [providers, setProviders] = useState<Record<string, Descriptor['availability']>>({});
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');

  async function check() {
    setChecking(true);
    setError('');
    const results = await Promise.allSettled(['/api/assets/providers', '/api/voice/providers'].map(url =>
      apiJson<{ providers: Descriptor[] }>(url, { errorToast: false })));
    setProviders(Object.fromEntries(results.flatMap(result => result.status === 'fulfilled'
      ? result.value.providers.map(provider => [provider.id, provider.availability])
      : [])));
    const failure = results.find(result => result.status === 'rejected');
    if (failure) setError(failure.reason instanceof Error ? failure.reason.message : 'Could not check local providers.');
    setChecking(false);
  }

  return (
    <Accordion.Item value="local-media" className="rounded-xl border border-subtle bg-surface">
      <Accordion.Header asChild><h3>
        <Accordion.Trigger onClick={() => { if (!checking && !Object.keys(providers).length) void check(); }}
          className="group flex min-h-16 w-full items-center gap-3 rounded-xl px-4 text-left hover:bg-hover focus-visible:outline-focus">
          <Image className="size-4 shrink-0 text-text-muted" />
          <span className="flex-1"><span className="block text-sm font-semibold">Local media</span><span className="mt-1 block text-xs text-text-muted">Bonsai, FLUX.2 Klein, and Kokoro</span></span>
          <ChevronDown className="size-4 shrink-0 transition-transform group-data-[state=open]:rotate-180 motion-reduce:transition-none" />
        </Accordion.Trigger>
      </h3></Accordion.Header>
      <Accordion.Content className="space-y-3 border-t border-subtle bg-app/40 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-text-muted">Ready models appear in the image and character voice pickers.</p>
          <Button variant="secondary" size="sm" loading={checking} onClick={() => void check()}>Refresh status</Button>
        </div>
        {error && <p role="alert" className="text-xs text-danger">{error}</p>}
        <ul className="grid gap-3 sm:grid-cols-2">
          {runtimes.map(runtime => {
            const status = providers[runtime.id];
            return <li key={runtime.id} className="space-y-2 rounded-xl border border-subtle bg-surface p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h4 className="text-sm font-semibold">{runtime.label}</h4>
                <Badge>{status ? status.status === 'ready' ? 'Ready' : 'Setup needed' : 'Unchecked'}</Badge>
              </div>
              <p className="text-xs text-text-muted">{runtime.media} · {runtime.detail}</p>
              {status?.reason && <p className="text-xs leading-relaxed text-text-muted">{status.reason}</p>}
              <a className="inline-flex min-h-7 items-center text-xs underline underline-offset-2" href={runtime.href} target="_blank" rel="noreferrer">Setup guide</a>
            </li>;
          })}
        </ul>
      </Accordion.Content>
    </Accordion.Item>
  );
}
