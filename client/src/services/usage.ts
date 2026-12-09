/** Mirror of the server's `UsageSummary` (`server/src/observability/usageLedger.ts`); the server type is not importable here. */
export interface ProjectUsage {
  since: string | null;
  /** False when local tracing is off: nothing is being collected. */
  localTracing: boolean;
  /** Every observed call. Token totals also cover every row; `subscription` is a subset breakdown. */
  calls: number;
  inputTokens: number | null;
  inputReportedCalls: number;
  outputTokens: number | null;
  outputReportedCalls: number;
  /** Null when nothing could be priced. */
  estimateUsd: number | null;
  pricedCalls: number;
  unpriced: { noPrice: number; missingUsage: number };
  subscription: { calls: number; inputTokens: number | null; outputTokens: number | null };
  localCalls: number;
  localDurationMs: number;
}

export type UsageState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; usage: ProjectUsage };

export function formatUsd(value: number): string {
  return `$${value.toFixed(2)}`;
}

/** Compact count: 950, 1.2K, 12K, 1.2M. */
export function formatTokens(value: number): string {
  const units: Array<[number, string]> = [[1e9, 'B'], [1e6, 'M'], [1e3, 'K']];
  for (const [size, suffix] of units) {
    if (value >= size) {
      const scaled = value / size;
      return `${scaled >= 10 ? Math.round(scaled) : scaled.toFixed(1).replace(/\.0$/, '')}${suffix}`;
    }
  }
  return String(Math.round(value));
}

export function formatDuration(ms: number): string {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

export interface UsageView {
  /** False when collection is off: only `message` applies. */
  collecting: boolean;
  message?: string;
  estimate: string;
  tokens: string;
  calls: string;
  /** Present only when subscription calls exist. */
  subscription?: string;
  local?: string;
  since?: string;
}

/** Display strings for a usage summary. Unknown is spelled out and never shown as $0.00. */
export function describeUsage(usage: ProjectUsage): UsageView {
  if (!usage.localTracing) {
    return { collecting: false, message: "Usage isn't collected while local tracing is off", estimate: '', tokens: '', calls: '' };
  }
  let estimate = 'unknown';
  if (usage.estimateUsd !== null) {
    const gaps: string[] = [];
    if (usage.unpriced.noPrice > 0) gaps.push(`${plural(usage.unpriced.noPrice, 'call')} without a price`);
    if (usage.unpriced.missingUsage > 0) gaps.push(`${usage.unpriced.missingUsage} without usage`);
    estimate = gaps.length ? `${formatUsd(usage.estimateUsd)} (partial — ${gaps.join(', ')})` : formatUsd(usage.estimateUsd);
  }
  const part = (value: number | null) => value === null ? 'unknown' : formatTokens(value);
  const tokens = usage.inputTokens === null && usage.outputTokens === null
    ? 'unknown' : `${part(usage.inputTokens)} in · ${part(usage.outputTokens)} out`;
  const sub = usage.subscription;
  const subTokens = sub.inputTokens === null && sub.outputTokens === null ? null : (sub.inputTokens ?? 0) + (sub.outputTokens ?? 0);
  return {
    collecting: true,
    estimate,
    tokens,
    calls: plural(usage.calls, 'call'),
    subscription: sub.calls > 0
      ? `${plural(sub.calls, 'subscription call')} · ${subTokens === null ? 'tokens unknown' : `${formatTokens(subTokens)} tokens`} · not priced`
      : undefined,
    local: usage.localCalls > 0 ? `${plural(usage.localCalls, 'local call')} · ${formatDuration(usage.localDurationMs)}` : undefined,
    since: usage.since ? `Counted since ${new Date(usage.since).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}` : undefined,
  };
}

/**
 * Loads usage for one project at a time. A response that is no longer the latest request
 * (project changed, popover reopened or closed) is dropped.
 */
export function createUsageLoader(
  fetchUsage: (projectId: string) => Promise<ProjectUsage>,
  onState: (state: UsageState) => void,
) {
  let sequence = 0;
  return {
    load(projectId: string): void {
      const mine = ++sequence;
      onState({ status: 'loading' });
      fetchUsage(projectId).then(
        usage => { if (mine === sequence) onState({ status: 'ready', usage }); },
        () => { if (mine === sequence) onState({ status: 'error' }); },
      );
    },
    /** Drops anything in flight. */
    cancel(): void { sequence += 1; },
  };
}
