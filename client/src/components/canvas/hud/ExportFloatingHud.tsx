import type { FilmProject, VersionNode } from '../../../types';
import { Button } from '../../ui/button';
import { TimelineExportActions } from './TimelineExportActions';

export interface ExportFloatingHudProps {
  node: VersionNode;
  project: FilmProject;
  onUpdateProject: (project: FilmProject) => void;
  onClose: () => void;
  onOpenDaVinciExport?: () => void;
}

export function ExportFloatingHud({ node, project, onUpdateProject, onClose, onOpenDaVinciExport }: ExportFloatingHudProps) {
  const sources = [...new Set([
    ...Object.values(project.edges ?? {}).filter(edge => edge.targetNodeId === node.id).map(edge => edge.sourceNodeId),
    ...(node.parentId ? [node.parentId] : []),
  ])].filter(id => project.timelines[id]);
  return <section className="w-[440px] max-w-[calc(100vw-2rem)] space-y-4 rounded-xl border border-subtle bg-card p-4 text-text-primary">
    <header className="sticky top-0 z-20 -mx-4 -mt-4 flex items-center justify-between gap-3 rounded-t-xl border-b border-subtle bg-card/95 px-4 pt-3.5 pb-2.5 backdrop-blur-xl"><h3 className="font-semibold">{node.title}</h3><Button size="sm" variant="quiet" onClick={onClose}>Close</Button></header>
    <p className="text-sm text-text-muted">Export an H.264 MP4 at the timeline’s native dimensions and frame rate, or save its editable sources to a local folder.</p>
    {sources.length ? sources.map(id => <section key={id} className="space-y-2">
      <h4 className="text-sm font-medium">{project.nodes[id]?.title}</h4>
      <TimelineExportActions project={project} timelineId={id} onUpdateProject={onUpdateProject} />
    </section>) : <p role="status" className="text-sm text-text-muted">Connect a Video or Motion timeline to export.</p>}
    {onOpenDaVinciExport && <Button variant="secondary" onClick={onOpenDaVinciExport}>Export active Video to DaVinci Resolve</Button>}
  </section>;
}
