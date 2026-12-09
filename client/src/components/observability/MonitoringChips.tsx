import { useCallback, useEffect, useRef, useState } from 'react';
import { ExternalLink, Loader2, Play, Square } from 'lucide-react';
import { Popover } from 'radix-ui';
import { Button, buttonVariants } from '../ui/button';
import { cn } from '../ui/cn';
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
  type MonitoringTone,
} from '../../services/monitoringServices';

const DOT: Record<MonitoringTone, string> = {
  online: 'bg-[var(--connection-online)]',
  pending: 'bg-[var(--connection-pending)]',
  lost: 'bg-danger-solid',
  idle: 'bg-text-muted opacity-50',
};

/** Status-bar dots for Langfuse and GlitchTip, each with a popover to open the dashboard or start/stop the local stack. */
export function MonitoringChips() {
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

  if (!services) return null;
  return <>{services.map(service => <MonitoringChip key={service.id} service={service} onChange={replace} onRefresh={refresh} />)}</>;
}

function MonitoringChip({ service, onChange, onRefresh }: { service: MonitoringService; onChange(service: MonitoringService): void; onRefresh(): Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [confirmStop, setConfirmStop] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const wired = isWired(service);
  const tone = monitoringTone(service, wired);
  const summary = monitoringSummary(service, wired);
  const hint = wiringHint(service, wired);
  const transitioning = service.health === 'starting' || service.health === 'stopping';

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
  return (
    <Popover.Root open={open} onOpenChange={next => { setOpen(next); setConfirmStop(false); setError(undefined); if (next) void onRefresh(); }}>
      <Popover.Trigger asChild>
        <Button size="sm" variant="quiet" className="h-full gap-1.5 rounded-none px-1 text-xs" title={`${service.label}: ${summary}`} aria-label={`${service.label}: ${summary}`}>
          <span aria-hidden="true" data-testid={`monitoring-dot-${service.id}`}
            className={`size-1.5 shrink-0 rounded-full ${DOT[tone]} ${tone === 'pending' ? 'animate-pulse motion-reduce:animate-none' : ''}`} />
          <span className="hidden md:inline">{service.label}</span>
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content data-preserve-canvas-draft side="top" align="end" sideOffset={8} collisionPadding={12} aria-label={`${service.label} monitoring`}
          className="z-50 w-80 max-w-[calc(100vw-24px)] rounded-lg bg-surface p-3 text-xs text-text-primary shadow-dialog outline-none data-[state=open]:animate-enter motion-reduce:animate-none">
          <div className="mb-1 flex items-baseline justify-between gap-2">
            <span className="text-sm font-medium">{service.label}</span>
            <span className="text-text-muted">{monitoringPurpose(service.id)}</span>
          </div>
          <p role="status" aria-live="polite" className="flex items-center gap-1.5">
            {transitioning ? <Loader2 aria-hidden="true" className="size-3 shrink-0 animate-spin motion-reduce:animate-none" />
              : <span aria-hidden="true" className={`size-1.5 shrink-0 rounded-full ${DOT[tone]}`} />}
            {summary}
          </p>
          <p className="mt-1 truncate font-mono text-text-muted" title={service.dashboardUrl}>{service.dashboardUrl}</p>
          {hint && <p className="mt-2 text-text-muted">{hint}</p>}
          {failure && <p role="alert" className="mt-2 max-h-24 overflow-auto whitespace-pre-wrap break-words text-[var(--danger)]">{failure}</p>}
          {!service.control.available && service.control.reason && service.health !== 'up' && (
            <p className="mt-2 text-text-muted">{service.control.reason}</p>
          )}

          {confirmStop ? (
            <div className="mt-3 rounded-md border border-subtle p-2">
              <p>Stop {service.label}?{service.id === 'langfuse' && wired ? ' Queued traces are sent first; later ones stay on disk until you replay them.' : ''}</p>
              <div className="mt-2 flex gap-2">
                <Button size="sm" variant="destructive" className="flex-1" onClick={() => void act('stop')} disabled={pending}>Stop</Button>
                <Button size="sm" variant="secondary" className="flex-1" onClick={() => setConfirmStop(false)}>Cancel</Button>
              </div>
            </div>
          ) : (
            <div className="mt-3 flex gap-2">
              {service.health === 'up'
                ? <a href={service.dashboardUrl} target="_blank" rel="noreferrer" className={cn(buttonVariants({ variant: 'secondary', size: 'sm' }), 'flex-1')}><ExternalLink aria-hidden="true" />Open dashboard</a>
                : <Button size="sm" variant="secondary" className="flex-1" disabled><ExternalLink aria-hidden="true" />Open dashboard</Button>}
              {service.control.available && (service.health === 'down' || service.health === 'starting') && (
                <Button size="sm" variant="secondary" onClick={() => void act('start')} disabled={pending || transitioning}>
                  {pending || service.health === 'starting' ? <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" /> : <Play aria-hidden="true" />}Start
                </Button>
              )}
              {service.control.available && (service.health === 'up' || service.health === 'stopping') && (
                <Button size="sm" variant="quiet" onClick={() => setConfirmStop(true)} disabled={pending || transitioning}>
                  {service.health === 'stopping' ? <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" /> : <Square aria-hidden="true" />}Stop
                </Button>
              )}
            </div>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
