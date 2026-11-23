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
  return <section className="w-[440px] max-w-[calc(100vw-2rem)] space-y-3 rounded-xl border border-subtle bg-card p-3 text-text-primary">
    {isComposition ? <>
      <WorkingCutHud node={node} project={project} onUpdateProject={onUpdateProject} onClose={onClose} />
      <TimelineExportActions project={project} timelineId={node.id} onUpdateProject={onUpdateProject} />
    </> : <>
      <div className="flex justify-end"><Button variant="quiet" size="sm" onClick={onClose}>Close</Button></div>
      <h3 className="font-semibold">{node.title}</h3>
      <p className="text-sm text-text-muted">Edit this Take’s source files, duration, frame rate, and composition parameters in the Motion editor. Changes save to this Take.</p>
      <Button onClick={onOpenEditor}>Open Motion source editor</Button>
    </>}
    {onAutoAddNextStage && <Button variant="secondary" onClick={() => onAutoAddNextStage(node.id, isComposition ? 'export' : 'motion')}>
      {isComposition ? 'Add Export' : 'Compose Motion'}
    </Button>}
  </section>;
}
