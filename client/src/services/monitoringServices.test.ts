import { describe, expect, it } from 'vitest';
import { isBusy, isWired, monitoringSummary, monitoringTone, wiringHint, type MonitoringService } from './monitoringServices';

const service = (overrides: Partial<MonitoringService> = {}): MonitoringService => ({
  id: 'langfuse', label: 'Langfuse', dashboardUrl: 'http://localhost:3300', health: 'down', wired: true,
  control: { available: true }, ...overrides,
});

describe('monitoring chips', () => {
  it('reads Langfuse wiring from the server and GlitchTip wiring from the DSN', () => {
    expect(isWired(service({ wired: false }))).toBe(false);
    expect(isWired(service({ id: 'glitchtip', wired: undefined }), 'http://key@localhost:3400/1')).toBe(true);
    expect(isWired(service({ id: 'glitchtip', wired: undefined }), '  ')).toBe(false);
  });

  it('is red only when down while the app is sending to it', () => {
    expect(monitoringTone(service({ health: 'up' }))).toBe('online');
    expect(monitoringTone(service({ health: 'starting' }))).toBe('pending');
    expect(monitoringTone(service({ health: 'stopping' }))).toBe('pending');
    expect(monitoringTone(service(), true)).toBe('lost');
    expect(monitoringTone(service(), false)).toBe('idle');
  });

  it('says what is lost while a wired service is down', () => {
    expect(monitoringSummary(service(), true)).toContain('npm run trace:replay');
    expect(monitoringSummary(service({ id: 'glitchtip' }), true)).toContain('wait in this browser');
    expect(monitoringSummary(service({ health: 'up' }), false)).toContain('not sending');
  });

  it('explains how to wire each service only when it is not wired', () => {
    expect(wiringHint(service(), true)).toBeUndefined();
    expect(wiringHint(service(), false)).toContain('LANGFUSE_PUBLIC_KEY');
    expect(wiringHint(service({ id: 'glitchtip' }), false)).toContain('VITE_GLITCHTIP_DSN');
  });

  it('polls fast only while something is starting or stopping', () => {
    expect(isBusy(undefined)).toBe(false);
    expect(isBusy([service({ health: 'up' }), service({ id: 'glitchtip', health: 'down' })])).toBe(false);
    expect(isBusy([service({ health: 'starting' })])).toBe(true);
  });
});
