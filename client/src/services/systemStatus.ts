import { monitoringTone, type MonitoringService, type MonitoringTone } from './monitoringServices';

export type StatusTone = MonitoringTone;

/**
 * The browser's link to the local studio service, derived from the AG-UI WebSocket in `App`.
 * `sync-failed`: the socket is open but refetching the project after (re)connecting failed, so the canvas may be stale.
 */
export type BackendState = 'connecting' | 'connected' | 'reconnecting' | 'offline' | 'sync-failed';

export interface BackendStatus {
  state: BackendState;
  /** Retries since the last successful connection. */
  attempt: number;
  lastConnectedAt?: string;
}

/** One row of the combined status: `required` services make the whole app unusable when they fail. */
export interface StatusSignal {
  tone: StatusTone;
  required: boolean;
}

export function backendTone(state: BackendState): StatusTone {
  if (state === 'connected') return 'online';
  if (state === 'offline') return 'lost';
  return 'pending';
}

const BACKEND_LABEL: Record<BackendState, string> = {
  connecting: 'Connecting…',
  connected: 'Connected',
  reconnecting: 'Reconnecting…',
  offline: 'Offline',
  'sync-failed': 'Sync failed',
};

export function backendLabel(state: BackendState): string {
  return BACKEND_LABEL[state];
}

export function backendSummary(backend: BackendStatus): string {
  switch (backend.state) {
    case 'connected': return 'Live updates from the local studio service.';
    case 'connecting': return 'Connecting to the local studio service…';
    case 'reconnecting': return 'Connection lost. Retrying…';
    case 'offline': return 'The local studio service is unreachable. Check that the server is running.';
    case 'sync-failed': return 'Connected, but the latest project could not be loaded. The canvas may be out of date.';
  }
}

/** Secondary line while not connected: retry count once backoff has started, and when the link was last good. */
export function backendDetail(backend: BackendStatus, formatTime = (iso: string) => new Date(iso).toLocaleTimeString()): string | undefined {
  if (backend.state === 'connected') return undefined;
  const parts = [
    backend.attempt > 1 && `Attempt ${backend.attempt}`,
    backend.lastConnectedAt && `last connected ${formatTime(backend.lastConnectedAt)}`,
  ].filter(Boolean) as string[];
  if (!parts.length) return undefined;
  const text = parts.join(' · ');
  return text[0].toUpperCase() + text.slice(1);
}

/** Whether the user can usefully force a retry now instead of waiting for the backoff. */
export function canRetryBackend(state: BackendState): boolean {
  return state === 'reconnecting' || state === 'offline' || state === 'sync-failed';
}

/**
 * One dot for everything. A required service decides red and amber; optional ones (monitoring) can at most turn it amber,
 * because their data is buffered rather than lost and the app works without them. Stopped, unwired monitoring is ignored.
 */
export function systemTone(signals: StatusSignal[]): StatusTone {
  if (signals.some(signal => signal.required && signal.tone === 'lost')) return 'lost';
  if (signals.some(signal => signal.tone === 'pending' || (signal.tone === 'lost' && !signal.required))) return 'pending';
  return 'online';
}

export function systemSignals(backend: BackendStatus, services: MonitoringService[] = [], wired: (service: MonitoringService) => boolean): StatusSignal[] {
  return [
    { tone: backendTone(backend.state), required: true },
    ...services.map(service => ({ tone: monitoringTone(service, wired(service)), required: false })),
  ];
}

/** Optional services that need a look: wired but down, or mid start/stop. Stopped and unwired is a normal resting state. */
export function monitoringAttention(services: MonitoringService[] = [], wired: (service: MonitoringService) => boolean): MonitoringService[] {
  return services.filter(service => {
    const tone = monitoringTone(service, wired(service));
    return tone === 'lost' || tone === 'pending';
  });
}

/**
 * Short trailing note for the status-bar chip, so an amber dot next to "Connected" says why.
 * Only used while the studio connection is healthy; otherwise the connection label says enough.
 */
export function attentionNote(attention: MonitoringService[]): string | undefined {
  if (attention.length === 0) return undefined;
  if (attention.length > 1) return `${attention.length} monitors need attention`;
  const [service] = attention;
  if (service.health === 'starting') return `${service.label} starting`;
  if (service.health === 'stopping') return `${service.label} stopping`;
  return `${service.label} down`;
}

/** One-line verdict for the popover header. */
export function systemHeadline(backend: BackendStatus, attention: MonitoringService[]): string {
  if (backend.state === 'offline') return 'Studio offline';
  if (backend.state === 'sync-failed') return 'Project out of date';
  if (backend.state !== 'connected') return backendLabel(backend.state);
  return attention.length ? 'Monitoring needs attention' : 'All running';
}
