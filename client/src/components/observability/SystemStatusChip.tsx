import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ExternalLink, Loader2, Play, RotateCw } from 'lucide-react';
import { Button, buttonVariants } from '../ui/button';
import { Popover, PopoverContent } from '../ui/popover';
import { backToMore, StatusTrigger } from '../project/HeaderMore';
import { Tooltip } from '../ui/tooltip';
import {
  MONITORING_BUSY_POLL_MS,
  MONITORING_POLL_MS,
  controlMonitoringService,
  fetchMonitoringServices,
  isBusy,
  isWired,
  monitoringPurpose,
  monitoringSummary,
  monitoringTone,
  wiringHint,
  type MonitoringService,
} from '../../services/monitoringServices';
import {
  attentionNote,
  backendDetail,
  backendLabel,
  backendSummary,
  backendTone,
  canRetryBackend,
  monitoringAttention,
  systemHeadline,
  systemSignals,
  systemTone,
  type BackendStatus,
  type StatusTone,
} from '../../services/systemStatus';

const DOT: Record<StatusTone, string> = {
  online: 'bg-[var(--connection-online)]',
  pending: 'bg-[var(--connection-pending)]',
  lost: 'bg-danger-solid',
  idle: 'bg-text-muted opacity-50',
};

function Dot({ tone, pulse = false, testId }: { tone: StatusTone; pulse?: boolean; testId?: string }) {
  return <span aria-hidden="true" data-testid={testId}
    className={`size-1.5 shrink-0 rounded-full ${DOT[tone]} ${pulse && tone === 'pending' ? 'animate-pulse motion-reduce:animate-none' : ''}`} />;
}

/** Polls Langfuse / GlitchTip status: slowly while steady, quickly while one is starting or stopping. */
function useMonitoringServices() {
  const [services, setServices] = useState<MonitoringService[]>();
  const request = useRef(0);

  const refresh = useCallback(async () => {
    const sequence = ++request.current;
    try {
      const next = await fetchMonitoringServices();
      if (sequence === request.current) setServices(next);
    } catch { /* Informational; keep the last known state. */ }
  }, []);

  const busy = isBusy(services);
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => { if (!document.hidden) void refresh(); }, busy ? MONITORING_BUSY_POLL_MS : MONITORING_POLL_MS);
    const onVisible = () => { if (!document.hidden) void refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [busy, refresh]);

  const replace = useCallback((service: MonitoringService) => {
    request.current += 1; // a poll already in flight must not overwrite this fresher state
    setServices(previous => previous?.map(item => item.id === service.id ? service : item));
  }, []);

  return { services, refresh, replace };
}

/** Status-bar chip combining the studio connection with Langfuse and GlitchTip. */
export function SystemStatusChip({ backend, onRetryBackend, ...header }: {
  backend: BackendStatus;
  onRetryBackend(): void;
  /** In the header: the button only shows while the studio service does not answer. */
  quiet?: boolean;
  open?: boolean;
  onOpenChange?(open: boolean): void;
}) {
  const { services, refresh, replace } = useMonitoringServices();
  return <SystemStatusView backend={backend} services={services} onRetryBackend={onRetryBackend} onServiceChange={replace} onRefresh={refresh} {...header} />;
}

export function SystemStatusView({ backend, services, onRetryBackend, onServiceChange, onRefresh, defaultOpen, open, onOpenChange, quiet = false, wired = isWired }: {
  backend: BackendStatus;
  /** Undefined until the first monitoring poll answers. */
  services?: MonitoringService[];
  onRetryBackend(): void;
  onServiceChange(service: MonitoringService): void;
  onRefresh(): Promise<void>;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?(open: boolean): void;
  quiet?: boolean;
  wired?: (service: MonitoringService) => boolean;
}) {
  const tone = systemTone(systemSignals(backend, services, wired));
  const label = backendLabel(backend.state);
  const attention = monitoringAttention(services, wired);
  const note = backend.state === 'connected' ? attentionNote(attention) : undefined;
  const description = [`Studio service: ${label}`, ...attention.map(service => `${service.label}: ${monitoringSummary(service, wired(service))}`)].join('\n');

  return (
    <Popover open={open} defaultOpen={defaultOpen} onOpenChange={next => { onOpenChange?.(next); if (next) void onRefresh(); }}>
      <StatusTrigger shown={!quiet || backend.state !== 'connected'}>
        <Button size="sm" variant="quiet" className="h-full gap-1.5 rounded-none px-1 text-xs" title={description} aria-label={`System status. ${description}`}>
          <Dot tone={tone} pulse testId="system-status-dot" />
          <span>{label}</span>
          {note && <span className="hidden opacity-80 md:inline">· {note}</span>}
        </Button>
      </StatusTrigger>
      <PopoverContent data-preserve-canvas-draft aria-label="System status" onCloseAutoFocus={quiet ? backToMore : undefined} className="max-h-[min(32rem,calc(100vh-48px))] w-[22rem] overflow-y-auto pb-1 text-xs">
          <header className="flex items-baseline justify-between gap-3 px-3 pb-1 pt-3">
            <h2 className="text-sm font-medium">System status</h2>
            <span className="truncate text-text-muted">{systemHeadline(backend, attention)}</span>
          </header>
          <BackendRow backend={backend} onRetry={onRetryBackend} />
          <div className="mx-3 border-t border-subtle" />
          <h3 className="px-3 pb-0.5 pt-2.5 text-text-muted">Optional monitoring</h3>
          {services === undefined
            ? <p className="flex items-center gap-2 px-3 py-2.5 text-text-muted"><Loader2 aria-hidden="true" className="size-3 animate-spin motion-reduce:animate-none" />Checking…</p>
            : services.map(service => <MonitoringRow key={service.id} service={service} wired={wired(service)} onChange={onServiceChange} />)}
      </PopoverContent>
    </Popover>
  );
}

function hasContent(node: ReactNode): boolean {
  return Array.isArray(node) ? node.some(hasContent) : node !== undefined && node !== null && node !== false && node !== '';
}

/** Commands, env vars and env-file paths in status copy, shown as code so they read as things to type. */
const CODE = /(npm run [\w:-]+|\b[A-Z][A-Z0-9]*_[A-Z0-9_]+\b|\b(?:server|client)\/\.env(?:\.local)?)/;
function Copy({ text }: { text: string }) {
  return <>{text.split(CODE).map((part, index) => index % 2
    ? <code key={index} className="whitespace-nowrap rounded bg-card px-1 font-mono text-[11px] text-text-primary">{part}</code>
    : part)}</>;
}

/** Dot column · name and summary · actions. Extra lines (hints, errors, confirmations) sit under the text column. */
function Row({ name, detail, indicator, summary, actions, children, label }: {
  name: string; detail?: string; indicator: ReactNode; summary: ReactNode; actions?: ReactNode; children?: ReactNode; label: string;
}) {
  return (
    <section aria-label={label} className="grid grid-cols-[12px_minmax(0,1fr)_auto] items-start gap-x-2 px-3 py-2.5">
      <span className="flex h-4 items-center justify-center">{indicator}</span>
      <div className="min-w-0">
        <p className="leading-4"><span className="font-medium">{name}</span>{detail && <span className="text-text-muted"> · {detail}</span>}</p>
        <p role="status" aria-live="polite" className="mt-0.5 leading-4 text-text-muted">{summary}</p>
      </div>
      {actions ? <div className="flex items-center gap-1 self-center">{actions}</div> : <span />}
      {hasContent(children) && <div className="col-start-2 col-end-4 mt-2 space-y-2">{children}</div>}
    </section>
  );
}

function BackendRow({ backend, onRetry }: { backend: BackendStatus; onRetry(): void }) {
  const detail = backendDetail(backend);
  return (
    <Row label="Studio service" name="Studio service" indicator={<Dot tone={backendTone(backend.state)} pulse testId="connection-dot" />}
      summary={backendSummary(backend)}
      actions={canRetryBackend(backend.state) && (
        <Button size="sm" variant="secondary" borderTone="subtle" onClick={onRetry}>
          <RotateCw aria-hidden="true" />{backend.state === 'sync-failed' ? 'Reload' : 'Reconnect'}
        </Button>
      )}>
      {detail && <p className="tabular-nums text-text-muted">{detail}</p>}
    </Row>
  );
}

function MonitoringRow({ service, wired, onChange }: { service: MonitoringService; wired: boolean; onChange(service: MonitoringService): void }) {
  const [confirmStop, setConfirmStop] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const hint = wiringHint(service, wired);
  const transitioning = service.health === 'starting' || service.health === 'stopping';
  const canStart = service.control.available && (service.health === 'down' || service.health === 'starting');
  const canStop = service.control.available && (service.health === 'up' || service.health === 'stopping');

  const act = async (action: 'start' | 'stop') => {
    setConfirmStop(false);
    setPending(true);
    setError(undefined);
    try {
      onChange(await controlMonitoringService(service.id, action));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : `Could not ${action} ${service.label}.`);
    } finally {
      setPending(false);
    }
  };

  const failure = error ?? service.failure;
  const reason = !service.control.available && service.control.reason && service.health !== 'up' ? service.control.reason : undefined;
  const actions = confirmStop ? undefined : <>
    {service.health === 'up' && (
      <Tooltip label={`Open ${service.label} · ${service.dashboardUrl.replace(/^https?:\/\//, '')}`}>
        <a href={service.dashboardUrl} target="_blank" rel="noreferrer" aria-label={`Open ${service.label} dashboard`}
          className={buttonVariants({ variant: 'quiet', size: 'icon-sm' })}><ExternalLink aria-hidden="true" /></a>
      </Tooltip>
    )}
    {canStart && (
      <Button size="sm" variant="secondary" borderTone="subtle" onClick={() => void act('start')} disabled={pending || transitioning}>
        {pending || service.health === 'starting' ? <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" /> : <Play aria-hidden="true" />}Start
      </Button>
    )}
    {canStop && (
      <Button size="sm" variant="quiet" onClick={() => setConfirmStop(true)} disabled={pending || transitioning}>
        {service.health === 'stopping' && <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" />}Stop
      </Button>
    )}
  </>;

  return (
    <Row label={`${service.label} monitoring`} name={service.label} detail={monitoringPurpose(service.id)}
      indicator={transitioning
        ? <Loader2 aria-hidden="true" className="size-3 animate-spin text-[var(--connection-pending)] motion-reduce:animate-none" />
        : <Dot tone={monitoringTone(service, wired)} testId={`monitoring-dot-${service.id}`} />}
      summary={<Copy text={monitoringSummary(service, wired)} />} actions={actions}>
      {hint && <p className="text-text-muted"><Copy text={hint} /></p>}
      {reason && <p className="text-text-muted">{reason}</p>}
      {failure && <p role="alert" className="max-h-24 overflow-auto whitespace-pre-wrap break-words text-[var(--danger)]">{failure}</p>}
      {confirmStop && (
        <div className="flex items-center justify-between gap-2 rounded-md bg-card px-2 py-1.5">
          <p className="min-w-0">Stop {service.label}?{service.id === 'langfuse' && wired ? <span className="text-text-muted"> Later traces stay on disk.</span> : null}</p>
          <div className="flex shrink-0 gap-1">
            <Button size="sm" variant="quiet" onClick={() => setConfirmStop(false)}>Cancel</Button>
            <Button size="sm" variant="destructive" onClick={() => void act('stop')} disabled={pending}>Stop</Button>
          </div>
        </div>
      )}
    </Row>
  );
}
