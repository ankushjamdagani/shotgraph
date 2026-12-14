import { evaluateProjectReadiness } from '../../../../server/src/domain/readiness';
import type { FilmProject } from '../../types';

export function ReadinessReport({ project }: { project: FilmProject }) {
  const report = evaluateProjectReadiness(project as Parameters<typeof evaluateProjectReadiness>[0]);
  return (
    <div className="space-y-3 text-xs">
      <div className="flex items-center justify-between rounded border border-subtle bg-card px-3 py-2">
        <span className="font-medium text-text-primary">
          {report.readyForExport ? 'Ready for offline export' : `${report.blockerCount} export blocker(s)`}
        </span>
        <span className="font-mono text-text-muted">{project.aspectRatio} · {project.fps} fps</span>
      </div>
      <div className="max-h-60 space-y-1.5 overflow-y-auto">
        {report.items.map(item => {
          const title = project.nodes[item.nodeId ?? '']?.title?.trim()
            || project.scenes.find(scene => scene.id === item.sceneId)?.name?.trim();
          return (
            <div key={item.id} className="rounded border border-subtle bg-surface px-3 py-2">
              <div className="flex items-center justify-between gap-2 font-medium">
                <span className="text-text-primary">{item.category} · {title || item.message}</span>
                <span className={item.severity === 'blocker' ? 'text-danger' : 'text-text-muted'}>
                  {item.severity}
                </span>
              </div>
              {title && <p className="mt-0.5 text-text-muted">{item.message}</p>}
            </div>
          );
        })}
        {report.items.length === 0 && (
          <p className="text-text-muted">No missing takes, stale nodes, or timing blockers found.</p>
        )}
      </div>
      <p className="text-[11px] text-text-muted">{report.limits.scope}</p>
    </div>
  );
}
