import type { FilmProject, VersionNode } from '../../../types';
import { PrevisFloatingHud } from '../../canvas/hud/PrevisFloatingHud';

export interface RoomPrevisProps {
  project: FilmProject;
  node: VersionNode;
  planId: string;
  onUpdateProject: (project: FilmProject) => void;
  onPlanChange: (planId: string) => void;
  initialTab?: string;
  tabRequestId?: number;
  onGoToShoot: () => void;
  onNoCamera: () => void;
}

export function RoomPrevis({ planId, ...props }: RoomPrevisProps) {
  return <PrevisFloatingHud {...props} layout="room" focusPlanId={planId} />;
}
