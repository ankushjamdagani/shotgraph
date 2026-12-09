/** Current project id from the browser URL query string, if present. */
export function currentProjectId(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  return new URLSearchParams(window.location.search).get('projectId') || undefined;
}

/** Opens the trace in Langfuse when configured, else the local trace JSON (the open project's runs, then draft runs). */
export function traceHref(traceId: string, projectId = currentProjectId()): string {
  return `/api/traces/${traceId}/open${projectId ? `?projectId=${encodeURIComponent(projectId)}` : ''}`;
}
