import type { ReactNode } from 'react';
import { diagramSrc, planDiagram } from '../../../../../../server/src/domain/planPicture';
import type { ShotPlan } from '../../../../../../server/src/domain/storyboard';
import type { FilmProject, VersionNode } from '../../../../types';

/** The picture of a plan without a sketch: drawn from what is written, as it is written. */
export function PlanDiagram({ project, scene, plan, ratio, children }: { project: FilmProject; scene: VersionNode; plan: ShotPlan; ratio?: string; children?: ReactNode }) {
  return (
    <div className="absolute inset-0 flex flex-col items-center gap-5 px-6 pb-6 pt-14">
      <span className="absolute left-3 top-3 rounded-md bg-surface px-3 py-2 text-xs font-medium text-text-primary">Diagram</span>
      <img draggable={false} alt={`Diagram of ${plan.label || 'this shot'}`} src={diagramSrc(planDiagram(project, scene.id, plan, ratio))} className="min-h-0 max-w-full flex-1 object-contain" />
      {children}
    </div>
  );
}
