#!/usr/bin/env tsx
/**
 * Send traces from the local store to Langfuse (or the configured OTLP collector), for spans recorded while it
 * was down. Re-sending is safe: spans keep their ids, so Langfuse overwrites rather than duplicates them.
 *
 *   npm run trace:replay                                  last 24h, every recent project + the global store
 *   npm run trace:replay -- --since 7d                    a wider window (also: 90m, 2026-12-01, ISO time)
 *   npm run trace:replay -- --since 2026-12-08 --until 2026-12-09
 *   npm run trace:replay -- --project <id|path>           one project (repeatable); add --no-global to skip ~/.studio/runs
 *   npm run trace:replay -- --trace <traceId>             specific traces (repeatable); ignores the time window
 *   npm run trace:replay -- --dry-run                     list what would be sent
 */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { ProjectRegistry } from '../server/src/services/projectRegistry.js';
import { isTraceId, runsRoot } from '../server/src/observability/localSink.js';
import { remoteTarget } from '../server/src/observability/otel.js';
import { RemoteTraceExporter, type PayloadMode } from '../server/src/observability/remoteExporter.js';
import { parseReplayTime, replayTraces } from '../server/src/observability/traceReplay.js';

const args = process.argv.slice(2);

function usage(message?: string): never {
  if (message) console.error(message);
  console.error('Usage: npm run trace:replay -- [--since 24h] [--until <time>] [--project <id|path>]... [--no-global] [--trace <id>]... [--dry-run]');
  process.exit(2);
}

function values(flag: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === flag) {
      const value = args[i + 1];
      if (!value || value.startsWith('--')) usage(`${flag} needs a value.`);
      out.push(value);
      i += 1;
    } else if (args[i].startsWith(flag + '=')) out.push(args[i].slice(flag.length + 1));
  }
  return out;
}

const known = new Set(['--since', '--until', '--project', '--trace', '--dry-run', '--no-global', '--help']);
for (const arg of args) if (arg.startsWith('--') && !known.has(arg.split('=')[0])) usage(`Unknown option: ${arg}`);
if (args.includes('--help')) usage();

async function projectRunsRoot(arg: string) {
  const direct = path.resolve(arg);
  if (await fs.access(path.join(direct, '.studio', 'project.json')).then(() => true, () => false)) return runsRoot(direct);
  const entry = await ProjectRegistry.getProjectEntry(arg);
  if (!entry) throw new Error(`Project not found: ${arg}`);
  return runsRoot(entry.path);
}

async function main() {
  const dryRun = args.includes('--dry-run');
  const traceIds = values('--trace');
  for (const id of traceIds) if (!isTraceId(id)) usage(`Not a trace id: ${id}`);
  const since = traceIds.length ? undefined : parseReplayTime(values('--since').at(-1) ?? '24h');
  const until = values('--until').at(-1);

  const projects = values('--project');
  const roots = projects.length
    ? await Promise.all(projects.map(projectRunsRoot))
    : (await ProjectRegistry.listRecentProjects()).map(entry => runsRoot(entry.path));
  if (!args.includes('--no-global')) roots.push(runsRoot(undefined));

  const target = remoteTarget(process.env);
  if (!target && !dryRun) {
    throw new Error('No remote target. Set LANGFUSE_PUBLIC_KEY and LANGFUSE_SECRET_KEY (or OTEL_EXPORTER_OTLP_ENDPOINT) in server/.env.');
  }
  const mode: PayloadMode = process.env.STUDIO_TRACE_PAYLOADS === 'hashes' ? 'hashes' : 'full';
  const otlp = target ? new OTLPTraceExporter({ url: target.url, headers: target.headers, timeoutMillis: 30_000 }) : undefined;
  const exporter = otlp ? new RemoteTraceExporter(otlp, mode) : { export: () => undefined, shutdown: async () => undefined };

  console.log(`${dryRun ? 'Dry run: would send' : 'Sending'} traces ${traceIds.length ? traceIds.join(', ') : `since ${since!.toISOString()}${until ? ` until ${parseReplayTime(until).toISOString()}` : ''}`}`);
  console.log(`  to ${target?.label ?? '(no remote target configured)'}${mode === 'hashes' ? ' (payload hashes only)' : ''}`);
  console.log(`  from ${roots.length} store${roots.length === 1 ? '' : 's'}`);

  const result = await replayTraces({
    roots,
    since,
    until: until ? parseReplayTime(until) : undefined,
    traceIds,
    exporter,
    dryRun,
    onTrace: ({ traceId, spans, start, error }) => console.log(`${error !== undefined ? '✗' : dryRun ? '·' : '✓'} ${start}  ${traceId}  ${String(spans).padStart(4)} spans${error !== undefined ? `  ${error}` : ''}`),
  });
  await exporter.shutdown();

  console.log(`${dryRun ? 'Would send' : 'Sent'} ${result.traces} trace${result.traces === 1 ? '' : 's'} (${result.spans} spans)${result.failedTraces.length ? `; ${result.failedTraces.length} failed` : ''}.`);
  if (result.failedTraces.length) {
    console.error(`Failed traces can be re-sent once ${target?.label ?? 'the target'} is reachable: npm run trace:replay -- ${result.failedTraces.map(t => `--trace ${t.traceId}`).join(' ')}`);
    process.exit(1);
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
