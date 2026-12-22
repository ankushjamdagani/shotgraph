import { isPerformer, type ShotSetChanges } from '../../../../../../server/src/domain/shotSet';
import type { PrevisObject } from '../../../../../../server/src/services/previsLayout';

export function itemReach(item: PrevisObject, changes?: ShotSetChanges) {
  return isPerformer(item) ||
    (item.id && (changes?.items?.[item.id] || changes?.added?.some((o) => o.id === item.id)))
    ? 'shot'
    : 'set';
}
