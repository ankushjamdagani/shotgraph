#!/usr/bin/env tsx
/**
 * Print a generation trace or a node's lineage as readable text.
 *
 *   npm run trace -- <project id|path> <traceId>            one trace: span tree, prompts with section sources, errors
 *   npm run trace -- <project id|path> <nodeId> [panelId]   lineage: node → … → idea, with each node's last trace
 *   npm run trace -- <project id|path> --list [--errors]    recent traces
 *   add --json for machine-readable output
 */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { ProjectRegistry } from '../server/src/services/projectRegistry.js';
import { ProjectService } from '../server/src/services/projectService.js';
import { isTraceId } from '../server/src/observability/localSink.js';
import { lineage, listTraces, loadTrace, type SpanNode, type TraceSummary } from '../server/src/observability/traceStore.js';
import { ATTR } from '../server/src/observability/trace.js';

const args = process.argv.slice(2);
const json = args.includes('--json');
const positional = args.filter(arg => !arg.startsWith('--'));
const [projectArg, subject, panelId] = positional;

function usage(): never {
  console.error('Usage: npm run trace -- <project id|path> <traceId | nodeId [panelId] | --list [--errors]> [--json]');
  process.exit(2);
}

async function resolveProjectRoot(arg: string) {
  const direct = path.resolve(arg);
  if (await fs.access(path.join(direct, '.studio', 'project.json')).then(() => true, () => false)) return direct;
  const entry = await ProjectRegistry.getProjectEntry(arg);
  if (!entry) throw new Error(`Project not found: ${arg}`);
  return entry.path;
}

const clip = (text: unknown, max = 160) => {
  const value = (typeof text === 'string' ? text : JSON.stringify(text) ?? '').replace(/\s+/g, ' ');
  return value.length > max ? value.slice(0, max - 1) + '…' : value;
};

function summaryLine(summary: TraceSummary) {
  const flags = [summary.status === 'error' ? 'ERROR' : '', summary.cancelled ? 'CANCELLED' : '', summary.llmCalls ? `${summary.llmCalls} llm` : '', summary.imageCalls ? `${summary.imageCalls} image` : ''].filter(Boolean).join(', ');
  return `${summary.start}  ${summary.traceId}  ${(summary.action ?? summary.name).padEnd(48)} ${String(summary.durationMs).padStart(7)}ms  ${flags}`;
}

function printSpan(span: SpanNode, depth = 0) {
  const pad = '  '.repeat(depth);
  const a = span.attributes;
  const tags = [a[ATTR.provider], a[ATTR.model], a[ATTR.nodeId] && `node=${a[ATTR.nodeId]}`, a[ATTR.panelId] && `panel=${a[ATTR.panelId]}`].filter(Boolean).join(' ');
  console.log(`${pad}${span.status === 'error' ? '✗' : span.attributes['studio.cancelled'] === true ? '⊘' : '•'} ${span.name} [${span.kind ?? '?'}] ${span.durationMs}ms ${tags}`);
  if (span.status === 'error') {
    const detail = a[ATTR.errorDetail] as any;
    console.log(`${pad}    error: ${clip(detail?.message ?? span.statusMessage, 400)}${detail ? '' : '  (detail on a child span)'}`);
    for (let cause = detail?.cause; cause; cause = cause.cause) console.log(`${pad}    cause: ${clip(cause.message, 400)}`);
    if (detail?.stderr) console.log(`${pad}    stderr: ${clip(detail.stderr, 600)}`);
  }
  const sections = a[ATTR.promptSections] as any[] | undefined;
  if (Array.isArray(sections)) {
    console.log(`${pad}    prompt sections:`);
    for (const section of sections) {
      const source = section.source ?? {};
      const owner = [source.stage, source.nodeId, source.path, source.via && `via ${source.via}`, source.note && `(${source.note})`].filter(Boolean).join(' · ');
      console.log(`${pad}      [${section.key}]${section.truncated ? ` (${section.truncated})` : ''} ← ${owner}`);
      console.log(`${pad}         "${clip(section.text, 200)}"`);
    }
  } else if (typeof a[ATTR.prompt] === 'string') {
    console.log(`${pad}    prompt: ${clip(a[ATTR.prompt], 300)}`);
  }
  if (Array.isArray(a[ATTR.references])) console.log(`${pad}    references: ${clip(a[ATTR.references], 400)}`);
  if (a[ATTR.contextSources]) console.log(`${pad}    context sources: ${clip(a[ATTR.contextSources], 600)}`);
  for (const event of span.events) if (event.name !== 'exception') console.log(`${pad}    ↳ ${event.name} ${clip(event.attributes, 300)}`);
  for (const child of span.children) printSpan(child, depth + 1);
}

async function main() {
  if (!projectArg) usage();
  const projectRoot = await resolveProjectRoot(projectArg);

  if (args.includes('--list')) {
    const traces = await listTraces(projectRoot, { limit: 30, ...(args.includes('--errors') ? { status: 'error' as const } : {}) });
    if (json) return console.log(JSON.stringify(traces, null, 2));
    if (!traces.length) return console.log('No traces yet. Traces are written to', path.join(projectRoot, '.studio', 'runs'));
    traces.forEach(trace => console.log(summaryLine(trace)));
    return;
  }
  if (!subject) usage();

  if (isTraceId(subject)) {
    const trace = await loadTrace(projectRoot, subject);
    if (!trace) throw new Error(`Trace ${subject} not found under ${projectRoot}/.studio/runs (or ~/.studio/runs).`);
    if (json) return console.log(JSON.stringify(trace, null, 2));
    console.log(summaryLine(trace.summary));
    console.log(`file: ${trace.summary.file}\n`);
    trace.tree.forEach(root => printSpan(root));
    return;
  }

  const project = await ProjectService.loadProject(projectRoot, { trackOpened: false });
  const result = await lineage(project, subject, panelId);
  if (!result) throw new Error(`Node ${subject} not found in project.`);
  if (json) return console.log(JSON.stringify(result, null, 2));
  console.log(`Lineage of ${subject}${panelId ? ` panel ${panelId}` : ''} (target first, idea last):\n`);
  for (const step of result.steps) {
    console.log(`${step.stage.padEnd(12)} ${step.nodeId}  ${clip(step.title ?? '', 40)}`);
    console.log(`             last generated by: ${step.traceId ? `${step.traceId}${step.skillId ? ` (${step.skillId})` : ''}${step.trace ? '' : ' [trace file missing]'}` : '— (hand-edited or created before tracing)'}`);
    if (step.panel) console.log(`             panel ${step.panel.id} frame ${step.panel.frameId ?? '—'} trace: ${step.panel.frameTraceId ?? '—'}`);
  }
  console.log('\nDirection (field ← layer @ node):');
  for (const field of result.direction.fields) {
    console.log(`  ${String(field.field).padEnd(14)} ← ${field.via}${field.nodeId ? ` @ ${field.nodeId}` : ''}  "${clip(field.value, 80)}"${field.overridden.length ? `  (overrode ${field.overridden.length})` : ''}`);
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
