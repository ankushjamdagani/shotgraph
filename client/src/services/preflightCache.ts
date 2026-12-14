const TTL_MS = 10 * 60_000;

interface PreflightEntry {
  expiresAt: number;
  pending?: Promise<void>;
}

const engines = new Map<string, Map<string, PreflightEntry>>();

export function invalidatePreflight(engine?: string) {
  if (engine) engines.delete(engine);
  else engines.clear();
}

export async function cachedPreflight(
  engine: string,
  model: string,
  effectiveConfig: string,
  check: () => Promise<void>,
): Promise<void> {
  const entries = engines.get(engine) ?? new Map<string, PreflightEntry>();
  engines.set(engine, entries);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(effectiveConfig));
  const key = JSON.stringify([model, Array.from(new Uint8Array(digest))]);
  const now = Date.now();
  for (const [key, entry] of entries) {
    if (!entry.pending && entry.expiresAt <= now) entries.delete(key);
  }
  const existing = entries.get(key);
  if (existing) return existing.pending;

  const entry: PreflightEntry = { expiresAt: 0 };
  entry.pending = Promise.resolve().then(check).then(() => {
    entry.expiresAt = Date.now() + TTL_MS;
    entry.pending = undefined;
  }, error => {
    if (engines.get(engine) === entries) invalidatePreflight(engine);
    throw error;
  });
  entries.set(key, entry);
  return entry.pending;
}
