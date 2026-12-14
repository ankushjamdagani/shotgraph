import { isBlobRef } from './localSink.js';
import { ATTR } from './trace.js';
import type { SpanNode, TraceSummary } from './traceStore.js';

function escapeHtml(input: unknown): string {
  const str = String(input ?? '');
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderValue(value: unknown, traceId: string, projectQuery: string): string {
  if (isBlobRef(value)) {
    const href = `/api/traces/${encodeURIComponent(traceId)}/blobs/${encodeURIComponent(value.$blob)}${projectQuery}`;
    return `<a class="blob-link" href="${escapeHtml(href)}" target="_blank" rel="noreferrer">Blob ${escapeHtml(value.$blob.slice(0, 12))}… (${escapeHtml(value.bytes)} B)</a>`;
  }
  if (value === null || value === undefined) return `<span class="muted">${escapeHtml(String(value))}</span>`;
  if (typeof value === 'string') return `<pre class="attr-val">${escapeHtml(value)}</pre>`;
  try {
    return `<pre class="attr-val">${escapeHtml(JSON.stringify(value, null, 2))}</pre>`;
  } catch {
    return `<pre class="attr-val">${escapeHtml(String(value))}</pre>`;
  }
}

function renderSpan(span: SpanNode, traceId: string, projectQuery: string): string {
  const isError = span.status === 'error';
  const isCancelled = span.attributes['studio.cancelled'] === true;
  const statusLabel = isError ? 'error' : isCancelled ? 'cancelled' : span.status;
  const attrEntries = Object.entries(span.attributes ?? {});
  const errorDetail = span.attributes?.[ATTR.errorDetail] as { message?: string; stderr?: string; cause?: { message?: string } } | undefined;
  const errorText = errorDetail?.message ?? span.statusMessage;

  const errorBlock = isError
    ? `<div class="error-box">
        <strong>Error:</strong> ${escapeHtml(errorText || 'Span failed')}
        ${errorDetail?.cause?.message ? `<div class="error-sub"><strong>Cause:</strong> ${escapeHtml(errorDetail.cause.message)}</div>` : ''}
        ${errorDetail?.stderr ? `<pre class="error-stderr">${escapeHtml(errorDetail.stderr)}</pre>` : ''}
      </div>`
    : '';

  const attrsBlock = attrEntries.length
    ? `<details class="attrs">
        <summary>Attributes (${attrEntries.length})</summary>
        <table class="attr-table">
          <tbody>
            ${attrEntries.map(([k, v]) => `<tr><th>${escapeHtml(k)}</th><td>${renderValue(v, traceId, projectQuery)}</td></tr>`).join('')}
          </tbody>
        </table>
      </details>`
    : '';

  const eventsBlock = span.events?.length
    ? `<details class="attrs">
        <summary>Events (${span.events.length})</summary>
        <ul class="event-list">
          ${span.events.map(ev => `<li><span class="muted">${escapeHtml(ev.time)}</span> <strong>${escapeHtml(ev.name)}</strong> ${Object.keys(ev.attributes ?? {}).length ? renderValue(ev.attributes, traceId, projectQuery) : ''}</li>`).join('')}
        </ul>
      </details>`
    : '';

  const childrenBlock = span.children?.length
    ? `<div class="children">${span.children.map(child => renderSpan(child, traceId, projectQuery)).join('')}</div>`
    : '';

  return `<article class="span-card${isError ? ' span-error' : ''}" data-status="${escapeHtml(statusLabel)}">
    <header class="span-head">
      <span class="badge badge-${escapeHtml(statusLabel)}">${escapeHtml(statusLabel)}</span>
      <strong class="span-name">${escapeHtml(span.name)}</strong>
      ${span.kind ? `<span class="badge badge-kind">${escapeHtml(span.kind)}</span>` : ''}
      <span class="span-duration">${escapeHtml(span.durationMs)}ms</span>
    </header>
    ${errorBlock}
    ${attrsBlock}
    ${eventsBlock}
    ${childrenBlock}
  </article>`;
}

export function renderTraceViewerHtml(options: {
  traceId: string;
  projectId?: string;
  summary: TraceSummary;
  tree: SpanNode[];
  langfuseUrl?: string | null;
}): string {
  const { traceId, projectId, summary, tree, langfuseUrl } = options;
  const projectQuery = projectId ? `?projectId=${encodeURIComponent(projectId)}` : '';
  const title = summary.action ?? summary.name;
  const statusClass = summary.status === 'error' ? 'error' : summary.cancelled ? 'cancelled' : summary.status;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Trace ${escapeHtml(traceId)} — ${escapeHtml(title)}</title>
  <style>
    :root { color-scheme: dark; --bg: #0f1115; --surface: #171a21; --border: #2a303c; --text: #e6e9ef; --muted: #9aa4b2; --err-bg: #2a1418; --err-border: #e5484d; --err-text: #ff9494; --ok: #30a46c; --link: #70b8ff; }
    * { box-sizing: border-box; }
    body { margin: 0; padding: 24px; font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; background: var(--bg); color: var(--text); font-size: 14px; line-height: 1.5; }
    header.page-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding-bottom: 16px; border-bottom: 1px solid var(--border); margin-bottom: 20px; }
    h1 { margin: 0; font-size: 18px; font-weight: 600; }
    .meta { display: flex; flex-wrap: wrap; gap: 12px; color: var(--muted); font-size: 12px; margin-top: 6px; }
    .actions { display: flex; gap: 12px; align-items: center; }
    a { color: var(--link); text-decoration: none; }
    a:hover { text-decoration: underline; }
    .langfuse-link { padding: 6px 10px; border: 1px solid var(--border); border-radius: 6px; background: var(--surface); font-size: 12px; }
    .span-card { background: var(--surface); border: 1px solid var(--border); border-radius: 8px; padding: 10px 12px; margin-top: 10px; }
    .span-error { background: var(--err-bg); border-color: var(--err-border); }
    .span-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    .span-name { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 13px; }
    .span-duration { margin-left: auto; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; color: var(--muted); }
    .badge { font-size: 11px; padding: 1px 6px; border-radius: 4px; text-transform: uppercase; font-weight: 600; background: #232834; color: var(--muted); }
    .badge-error { background: rgba(229, 72, 77, 0.2); color: var(--err-text); }
    .badge-ok { background: rgba(48, 164, 108, 0.2); color: #7ce2b0; }
    .badge-cancelled { background: rgba(245, 166, 35, 0.2); color: #ffd180; }
    .error-box { margin-top: 8px; padding: 8px 10px; border-left: 3px solid var(--err-border); background: rgba(0, 0, 0, 0.25); font-size: 12px; color: var(--err-text); }
    .error-sub { margin-top: 4px; }
    .error-stderr { margin: 6px 0 0; max-height: 220px; overflow: auto; font-size: 11px; white-space: pre-wrap; color: var(--text); }
    details.attrs { margin-top: 8px; font-size: 12px; }
    details.attrs > summary { cursor: pointer; color: var(--muted); user-select: none; }
    .attr-table { width: 100%; border-collapse: collapse; margin-top: 6px; }
    .attr-table th, .attr-table td { text-align: left; vertical-align: top; padding: 4px 6px; border-top: 1px solid var(--border); }
    .attr-table th { width: 220px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-weight: 500; color: var(--muted); word-break: break-word; }
    .attr-val { margin: 0; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; white-space: pre-wrap; word-break: break-word; max-height: 260px; overflow: auto; }
    .children { margin-left: 16px; padding-left: 12px; border-left: 1px dashed var(--border); }
    .muted { color: var(--muted); }
    .blob-link { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
  </style>
</head>
<body>
  <header class="page-head">
    <div>
      <h1>${escapeHtml(title)} <span class="badge badge-${escapeHtml(statusClass)}">${escapeHtml(statusClass)}</span></h1>
      <div class="meta">
        <span>Trace <code>${escapeHtml(traceId)}</code></span>
        <span>Start ${escapeHtml(summary.start)}</span>
        <span>Duration ${escapeHtml(summary.durationMs)}ms</span>
        <span>Spans ${escapeHtml(summary.spanCount)}</span>
        ${summary.errors.length ? `<span class="badge badge-error">${escapeHtml(summary.errors.length)} error${summary.errors.length === 1 ? '' : 's'}</span>` : ''}
      </div>
    </div>
    <div class="actions">
      ${langfuseUrl ? `<a class="langfuse-link" href="${escapeHtml(langfuseUrl)}" target="_blank" rel="noreferrer">Open in Langfuse</a>` : ''}
    </div>
  </header>
  <main>
    ${tree.map(root => renderSpan(root, traceId, projectQuery)).join('')}
  </main>
</body>
</html>`;
}
