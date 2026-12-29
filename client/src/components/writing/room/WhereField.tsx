import { approvedCameraOf } from '../../../../../server/src/domain/shotCameras';
import { sceneLocationId } from '../../../../../server/src/domain/assets';
import type { ShotPlan } from '../../../../../server/src/domain/storyboard';
import type { FilmProject, VersionNode } from '../../../types';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select';
import { shotAngles } from '../shotRoomModel';

const SCENE = 'scene';

/** Where a shot happens: the scene's own place, or another of the project's places. */
export function WhereField({
  project,
  scene,
  plan,
  plans,
  onPatchPlan,
}: {
  project: FilmProject;
  scene: VersionNode;
  plan: ShotPlan;
  plans: ShotPlan[];
  onPatchPlan: (planId: string, changes: Partial<ShotPlan>) => void;
}) {
  const own = sceneLocationId(project, scene);
  const ownName = project.assets?.[own ?? '']?.name;
  const others = Object.values(project.assets ?? {})
    .filter((asset) => asset.category === 'environment' && (asset.id !== own || asset.id === plan.locationId))
    .sort((a, b) => a.name.localeCompare(b.name));
  const angles = shotAngles(plans, plan.id);
  const approved = Object.values(project.nodes).some(
    (node) =>
      node.stage === 'previs' &&
      node.parentId === scene.id &&
      angles.some((angle) => approvedCameraOf(project, node, angle.id)),
  );
  return (
    <div>
      Where
      <Select
        value={plan.locationId ?? SCENE}
        onValueChange={(value) => {
          // Every angle of a shot sees the same place.
          for (const angle of angles) onPatchPlan(angle.id, { locationId: value === SCENE ? undefined : value });
        }}
      >
        <SelectTrigger aria-label="Where" className="mt-1 h-9 w-full text-sm">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={SCENE}>{ownName ? `Same as scene (${ownName})` : 'Same as scene'}</SelectItem>
          {others.map((asset) => (
            <SelectItem key={asset.id} value={asset.id}>
              {asset.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {!others.length && <p className="mt-1 text-xs text-text-muted">Add a location in Assets to use another place.</p>}
      {approved && !!others.length && (
        <p className="mt-1 text-xs text-text-muted">Changing this clears the approved camera.</p>
      )}
    </div>
  );
}
