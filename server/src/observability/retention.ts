export const DEFAULT_TRACE_RETENTION_DAYS = 180;

/** Days local traces are kept (`STUDIO_TRACE_RETENTION_DAYS`, default 180). Ledgers that point at traces share it. */
export function traceRetentionDays(env: NodeJS.ProcessEnv = process.env): number {
  const days = Number(env.STUDIO_TRACE_RETENTION_DAYS || DEFAULT_TRACE_RETENTION_DAYS);
  return Number.isFinite(days) && days > 0 ? days : DEFAULT_TRACE_RETENTION_DAYS;
}
