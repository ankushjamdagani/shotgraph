import { Loader2 } from 'lucide-react';
import type { ShotPlan } from '../../../../../../server/src/domain/storyboard';
import type { ShotCamera } from '../../../../../../server/src/services/projectService';
import type { FilmProject, VersionNode } from '../../../../types';
import { useCameraStill } from '../../useDraftStills';

/** Another camera as it starts. A phone draws one 3D view at a time, so this one is only a picture. */
export function OtherStill({ project, node, scene, plan, camera }: { project: FilmProject; node: VersionNode; scene: VersionNode; plan: ShotPlan; camera: ShotCamera }) {
  const still = useCameraStill(project, scene, node, plan, camera.id);
  if (still) return <img src={still} alt={`Camera ${camera.number} as it starts`} className="absolute inset-0 size-full object-contain" />;
  return <p role="status" className="absolute inset-0 grid place-items-center px-6 text-center text-xs text-text-secondary">
    {still === null ? 'Its picture could not be drawn.' : <Loader2 aria-label="Drawing its picture" className="size-5 animate-spin motion-reduce:animate-none" />}</p>;
}
