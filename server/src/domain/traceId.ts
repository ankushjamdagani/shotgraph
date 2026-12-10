/** A W3C / OpenTelemetry trace id as the studio stores it: 32 lowercase hex characters. */
export const TRACE_ID_PATTERN = /^[0-9a-f]{32}$/;

export function isTraceId(value: unknown): value is string {
  return typeof value === 'string' && TRACE_ID_PATTERN.test(value);
}
