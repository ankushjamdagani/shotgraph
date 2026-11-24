import type { TimelineSummary } from '../../../../../server/src/domain/timelineSummary';
export function TimelineNodeSummary({ summary, delivery = false }: { summary?: TimelineSummary; delivery?: boolean }) {
  if (!summary) return <p className="p-3 text-sm text-text-muted">{delivery ? 'Connect a Video or Motion timeline to configure delivery.' : 'No timeline configured.'}</p>;
  return <section className="space-y-2 rounded-lg border border-subtle bg-card p-3 text-xs text-text-primary">
    <p>{summary.width} × {summary.height} · {summary.fps} FPS · {Number(summary.durationSec.toFixed(3))}s</p>
    <p className="text-text-muted">{summary.rows.length} placements · {summary.layerCount} layers</p>
    <ol className="max-h-40 space-y-1 overflow-y-auto">{summary.rows.map(row => <li key={row.id}>{row.title} · {Number(row.durationSec.toFixed(3))}s · {row.attached ? row.source : 'No source attached'}{row.stale ? ' · Outdated' : ''}</li>)}</ol>
    <p className="text-text-muted">{summary.missingCount} placements without source · {summary.staleCount} outdated sources</p>
    {delivery && <p>H.264 MP4 or editable source export at these timeline settings.</p>}
  </section>;
}
