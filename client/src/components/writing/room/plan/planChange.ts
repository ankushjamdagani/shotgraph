import { planChanges, type PlanFacts } from '../../../../../../server/src/domain/shotCameras';
import { SEEN_FROM_WORDS, SIZE_WORDS } from '../../../../../../server/src/domain/shotSpec';
import type { ShotPlan } from '../../../../../../server/src/domain/storyboard';
import type { ShotCamera } from '../../../../../../server/src/services/projectService';
import type { FilmProject } from '../../../../types';

const NAMES: Record<keyof PlanFacts, string> = {
  action: 'What we see', shotType: 'Shot type', seenFrom: 'Seen from', lens: 'Lens', movement: 'Camera move', look: 'Look', lookTarget: 'Look target', travel: 'Travel',
  duration: 'Seconds', notes: 'Notes', subjectAssetIds: 'In this shot', locationId: 'Where',
};

export interface PlanChange { name: string; from: string; to: string }

/** What a camera was made from, next to what the plan says now. */
export function planChangeRows(project: Pick<FilmProject, 'assets'>, camera: Pick<ShotCamera, 'madeFor'>, plan: ShotPlan): PlanChange[] {
  const name = (id: string) => project.assets?.[id]?.name ?? 'Somebody removed';
  const words = (facts: Partial<PlanFacts>, key: keyof PlanFacts): string => {
    if (key === 'subjectAssetIds') return facts.subjectAssetIds ? facts.subjectAssetIds.map(name).join(', ') || 'Nobody' : 'Everyone in the scene';
    if (key === 'locationId') return facts.locationId ? name(facts.locationId) : 'The scene’s place';
    if (key === 'shotType' && facts.shotType) return SIZE_WORDS[facts.shotType];
    if (key === 'seenFrom') return SEEN_FROM_WORDS[facts.seenFrom ?? 'straight'];
    return String(facts[key] ?? '').trim() || 'Nothing';
  };
  return planChanges(camera, plan).map((key) => ({ name: NAMES[key], from: words(camera.madeFor, key), to: words(plan, key) }));
}
