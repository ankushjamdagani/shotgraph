import type { FilmProject, VersionNode } from '../../../types';
import { Button } from '../../ui/button';
import { WorkingCutHud } from './WorkingCutHud';
import { TimelineExportActions } from './TimelineExportActions';

export interface MotionFloatingHudProps {
  node: VersionNode;
  project: FilmProject;
  onUpdateProject: (project: FilmProject) => void;
  onAutoAddNextStage?: (nodeId: string, nextStage: string) => void;
}

/** The Motion composition timeline. Code takes open in the Motion editor from their Shot's Takes. */
export function MotionFloatingHud({ node, project, onUpdateProject, onAutoAddNextStage }: MotionFloatingHudProps) {
  return <section className="flex h-full min-h-0 w-full flex-col bg-card text-text-primary">
    <WorkingCutHud node={node} project={project} onUpdateProject={onUpdateProject} />
    <div className="space-y-3 px-4 pb-4">
      <TimelineExportActions project={project} timelineId={node.id} onUpdateProject={onUpdateProject} />
      {onAutoAddNextStage && <Button variant="secondary" onClick={() => onAutoAddNextStage(node.id, 'export')}>
        Add Export
      </Button>}
    </div>
  </section>;
}
