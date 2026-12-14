/** Current project id from the browser URL query string, if present. */
export function currentProjectId(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  return new URLSearchParams(window.location.search).get('projectId') || undefined;
}

/** Opens the local HTML trace viewer by default. */
export function traceHref(traceId: string, projectId = currentProjectId()): string {
  return `/api/traces/${traceId}/view${projectId ? `?projectId=${encodeURIComponent(projectId)}` : ''}`;
}

/** Opens the trace in Langfuse when configured, else falls back to the local trace JSON. */
export function langfuseTraceHref(traceId: string, projectId = currentProjectId()): string {
  return `/api/traces/${traceId}/open${projectId ? `?projectId=${encodeURIComponent(projectId)}` : ''}`;
}
