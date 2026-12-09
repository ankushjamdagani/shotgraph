import { describe, expect, it } from 'vitest';
import type { MonitoringService } from './monitoringServices';
import { attentionNote, backendDetail, backendSummary, backendTone, canRetryBackend, monitoringAttention, systemHeadline, systemSignals, systemTone, type BackendState } from './systemStatus';

const backend = (state: BackendState, attempt = 0) => ({ state, attempt });
const service = (overrides: Partial<MonitoringService> = {}): MonitoringService => ({
  id: 'langfuse', label: 'Langfuse', dashboardUrl: 'http://localhost:3300', health: 'up', wired: true,
  control: { available: true }, ...overrides,
});
const tone = (state: BackendState, services: MonitoringService[] = [], wired = true) =>
  systemTone(systemSignals(backend(state), services, () => wired));

describe('system status', () => {
  it('maps the studio connection to a tone', () => {
    expect(backendTone('connected')).toBe('online');
    expect(backendTone('connecting')).toBe('pending');
    expect(backendTone('reconnecting')).toBe('pending');
    expect(backendTone('sync-failed')).toBe('pending');
    expect(backendTone('offline')).toBe('lost');
  });

  it('is green when connected and monitoring is up or simply not used', () => {
    expect(tone('connected')).toBe('online');
    expect(tone('connected', [service()])).toBe('online');
    expect(tone('connected', [service({ health: 'down' })], false)).toBe('online');
  });

  it('never goes red because of monitoring alone', () => {
    expect(tone('connected', [service({ health: 'down' })], true)).toBe('pending');
    expect(tone('connected', [service({ health: 'starting' })])).toBe('pending');
  });

  it('lets the studio connection decide red and amber', () => {
    expect(tone('offline', [service()])).toBe('lost');
    expect(tone('reconnecting', [service()])).toBe('pending');
    expect(tone('sync-failed')).toBe('pending');
    expect(tone('offline', [service({ health: 'down' })], true)).toBe('lost');
  });

  it('offers a manual retry only when the connection is not healthy or starting', () => {
    expect(canRetryBackend('connected')).toBe(false);
    expect(canRetryBackend('connecting')).toBe(false);
    expect(canRetryBackend('reconnecting')).toBe(true);
    expect(canRetryBackend('offline')).toBe(true);
    expect(canRetryBackend('sync-failed')).toBe(true);
  });

  it('shows the retry attempt once backoff has started, with when it was last connected', () => {
    const time = () => '15:30';
    expect(backendSummary(backend('reconnecting', 3))).toBe('Connection lost. Retrying…');
    expect(backendDetail(backend('reconnecting', 1), time)).toBeUndefined();
    expect(backendDetail({ state: 'reconnecting', attempt: 3, lastConnectedAt: 'x' }, time)).toBe('Attempt 3 · last connected 15:30');
    expect(backendDetail({ state: 'offline', attempt: 1, lastConnectedAt: 'x' }, time)).toBe('Last connected 15:30');
    expect(backendDetail({ state: 'connected', attempt: 0, lastConnectedAt: 'x' }, time)).toBeUndefined();
  });
});

describe('system status copy', () => {
  const wired = () => true;
  it('lists only monitors that are down while wired, or changing state', () => {
    const down = service({ health: 'down' });
    expect(monitoringAttention([service(), down], wired)).toEqual([down]);
    expect(monitoringAttention([down], () => false)).toEqual([]);
    expect(monitoringAttention([service({ health: 'stopping' })], () => false)).toHaveLength(1);
  });

  it('names the single monitor needing attention, or counts several', () => {
    expect(attentionNote([])).toBeUndefined();
    expect(attentionNote([service({ health: 'down' })])).toBe('Langfuse down');
    expect(attentionNote([service({ health: 'starting' })])).toBe('Langfuse starting');
    expect(attentionNote([service({ health: 'down' }), service({ id: 'glitchtip', label: 'GlitchTip', health: 'down' })])).toBe('2 monitors need attention');
  });

  it('leads the popover with the studio connection before monitoring', () => {
    const down = [service({ health: 'down' })];
    expect(systemHeadline(backend('connected'), [])).toBe('All running');
    expect(systemHeadline(backend('connected'), down)).toBe('Monitoring needs attention');
    expect(systemHeadline(backend('offline'), down)).toBe('Studio offline');
    expect(systemHeadline(backend('sync-failed'), [])).toBe('Project out of date');
    expect(systemHeadline(backend('reconnecting', 2), [])).toBe('Reconnecting…');
  });
});
