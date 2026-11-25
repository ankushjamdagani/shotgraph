import type { FilmProject, VersionNode } from '../../../types';
import { Button } from '../../ui/button';
import { WorkingCutHud } from './WorkingCutHud';
import { TimelineExportActions } from './TimelineExportActions';

export interface MotionFloatingHudProps {
  node: VersionNode;
  project: FilmProject;
  onUpdateProject: (project: FilmProject) => void;
  onClose: () => void;
  onOpenEditor: () => void;
  onAutoAddNextStage?: (nodeId: string, nextStage: string) => void;
}

export function MotionFloatingHud({ node, project, onUpdateProject, onClose, onOpenEditor, onAutoAddNextStage }: MotionFloatingHudProps) {
  const isComposition = node.stage === 'motion' || node.type === 'editor.motion';
  return <section className="w-[440px] max-w-[calc(100vw-2rem)] rounded-xl border border-subtle bg-card text-text-primary">
    {isComposition ? <>
      <WorkingCutHud node={node} project={project} onUpdateProject={onUpdateProject} onClose={onClose} />
      <div className="space-y-3 px-4 pb-4">
        <TimelineExportActions project={project} timelineId={node.id} onUpdateProject={onUpdateProject} />
        {onAutoAddNextStage && <Button variant="secondary" onClick={() => onAutoAddNextStage(node.id, 'export')}>
          Add Export
        </Button>}
      </div>
    </> : <div className="space-y-3 p-3">
      <header className="sticky top-0 z-20 -mx-3 -mt-3 flex items-center justify-between gap-2 rounded-t-xl border-b border-subtle bg-card/95 px-3 pt-3 pb-2 backdrop-blur-xl">
        <h3 className="font-semibold">{node.title}</h3>
        <Button variant="quiet" size="sm" onClick={onClose}>Close</Button>
      </header>
      <p className="text-sm text-text-muted">Edit this Take’s source files, duration, frame rate, and composition parameters in the Motion editor. Changes save to this Take.</p>
      <div className="flex flex-wrap gap-2">
        <Button onClick={onOpenEditor}>Open Motion source editor</Button>
        {onAutoAddNextStage && <Button variant="secondary" onClick={() => onAutoAddNextStage(node.id, 'motion')}>
          Compose Motion
        </Button>}
      </div>
    </div>}
  </section>;
}
