import type { ShotGenerationBrief } from '../../../server/src/services/shotGenerationBrief';
import type { FilmProject, VersionNode } from '../types';
import { apiJson } from './api';
import { rebasedWrite } from './rebasedWrite';

/** The words and sounds that go with every take of a shot. */
export interface BriefFields { extraDirection: string; performanceBeatIds: string[] }
/** An edit of them, and what was stored when it was started. */
export interface BriefDraft extends BriefFields { base: string }

export const storedBrief = (node: Pick<VersionNode, 'extraDirection' | 'shotPerformanceBeatIds'> | undefined) =>
  JSON.stringify([node?.extraDirection ?? '', node?.shotPerformanceBeatIds ?? []]);

/**
 * Saves the edit on the newest project, because jobs save something of their own while somebody types. It is refused
 * when the words themselves were changed somewhere else, unless `over` says to replace those.
 */
export async function saveShotBrief(project: FilmProject, node: VersionNode, draft: BriefDraft, over = false) {
  const { base, ...fields } = draft;
  const stands = (shot: VersionNode | undefined) => Boolean(shot) && (over || storedBrief(shot) === base);
  if (!stands(node)) throw new Error('These words were changed somewhere else. Retry to save yours over them.');
  return rebasedWrite(project.id, (_revision, rebases) =>
    apiJson<{ project: FilmProject; brief: ShotGenerationBrief }>(`/api/projects/${project.id}/nodes/${node.id}/shot-brief`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(fields), errorToast: false, rebases,
    }), (fresh) => stands(fresh.nodes[node.id]));
}

/** What is still to be saved once `sent` is: anything typed meanwhile, now an edit of what was just stored. */
export const afterSave = (current: BriefDraft | undefined, sent: BriefDraft, saved: VersionNode): BriefDraft | undefined =>
  current === sent || !current ? undefined : { ...current, base: storedBrief(saved) };
