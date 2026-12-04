/** Local service URLs are configured server-side. Generation never follows redirects. */
export function localRuntimeOrigin(value: string | undefined, fallback: string) {
  const url = new URL(value?.trim() || fallback);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
    !['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
    url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Use a loopback runtime URL without a path or credentials.');
  }
  return url.origin;
}

export function runtimeSignal(timeoutMs: number, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}
