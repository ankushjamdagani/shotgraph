import { apiJson } from './api';

export type MonitoringServiceId = 'langfuse' | 'glitchtip';
export type MonitoringHealth = 'up' | 'down' | 'starting' | 'stopping';

/** Mirrors server/src/observability/monitoringServices.ts `MonitoringServiceStatus`. */
export interface MonitoringService {
  id: MonitoringServiceId;
  label: string;
  dashboardUrl: string;
  health: MonitoringHealth;
  wired?: boolean;
  control: { available: boolean; reason?: string };
  failure?: string;
}

export type MonitoringTone = 'online' | 'pending' | 'lost' | 'idle';

/** Poll slowly while steady, quickly while a start or stop is under way. */
export const MONITORING_POLL_MS = 15_000;
export const MONITORING_BUSY_POLL_MS = 2_000;

const PURPOSE: Record<MonitoringServiceId, string> = {
  langfuse: 'Server traces',
  glitchtip: 'Client errors',
};

export function monitoringPurpose(id: MonitoringServiceId): string {
  return PURPOSE[id];
}

/** Whether this app sends data to the service: Langfuse from the server's keys, GlitchTip from the client build's DSN. */
export function isWired(service: MonitoringService, glitchtipDsn = import.meta.env.VITE_GLITCHTIP_DSN): boolean {
  return service.id === 'glitchtip' ? Boolean(glitchtipDsn?.trim()) : Boolean(service.wired);
}

/**
 * Dot colour: green when up, amber while starting or stopping, red when down while the app is sending to it
 * (data is being dropped), grey when down and nothing is sent anyway.
 */
export function monitoringTone(service: MonitoringService, wired = isWired(service)): MonitoringTone {
  if (service.health === 'up') return 'online';
  if (service.health === 'starting' || service.health === 'stopping') return 'pending';
  return wired ? 'lost' : 'idle';
}

export function monitoringSummary(service: MonitoringService, wired = isWired(service)): string {
  switch (service.health) {
    case 'up': return wired ? 'Running and receiving data.' : 'Running, but this app is not sending to it.';
    case 'starting': return 'Starting… the first start can take a few minutes.';
    case 'stopping': return 'Stopping…';
    default: return wired
      ? (service.id === 'langfuse'
        ? 'Not running. New traces are kept on disk; send them later with npm run trace:replay.'
        : 'Not running. Client errors wait in this browser and are sent when it is back.')
      : 'Not running.';
  }
}

/** How to make the app send to the service, when it does not. */
export function wiringHint(service: MonitoringService, wired = isWired(service)): string | undefined {
  if (wired) return undefined;
  return service.id === 'langfuse'
    ? 'Set LANGFUSE_PUBLIC_KEY and LANGFUSE_SECRET_KEY in server/.env and restart the server.'
    : 'Set VITE_GLITCHTIP_DSN in client/.env.local and restart the client.';
}

export function isBusy(services: MonitoringService[] | undefined): boolean {
  return Boolean(services?.some(service => service.health === 'starting' || service.health === 'stopping'));
}

export async function fetchMonitoringServices(signal?: AbortSignal): Promise<MonitoringService[]> {
  return (await apiJson<{ services: MonitoringService[] }>('/api/monitoring', { signal, errorToast: false })).services;
}

export async function controlMonitoringService(id: MonitoringServiceId, action: 'start' | 'stop'): Promise<MonitoringService> {
  return (await apiJson<{ service: MonitoringService }>(`/api/monitoring/${id}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }), errorToast: false,
  })).service;
}
