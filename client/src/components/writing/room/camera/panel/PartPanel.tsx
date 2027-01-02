import type { PlacePlanObject } from '../../../../../../../server/src/domain/placePlan';
import { Button } from '../../../../ui/button';
import { partName } from '../partName';

export function PartPanel({
  part,
  onOpenSet,
}: {
  part: PlacePlanObject;
  onOpenSet: () => void;
}) {
  const [w, h, d] = part.size.map((v) => v.toFixed(2));
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-heading font-semibold text-text-primary">{partName(part.id)}</h2>
      </div>
      <div className="space-y-1 text-xs text-text-secondary">
        <p>Size: {w} × {h} × {d} m</p>
        <p>Belongs to the set. It is changed there, for every shot.</p>
      </div>
      <Button size="sm" variant="secondary" onClick={onOpenSet}>
        Open the 3D set
      </Button>
    </div>
  );
}
