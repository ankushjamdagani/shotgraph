import { Plus } from 'lucide-react';
import { resolveNodeAssets, toggledSubjects } from '../../../../../../server/src/domain/assets';
import type { ShotPlan } from '../../../../../../server/src/domain/storyboard';
import type { FilmProject, VersionNode } from '../../../../types';
import { FaceLink, useCastLinks } from '../../../cast/castLinks';
import { Button } from '../../../ui/button';
import { cn } from '../../../ui/cn';

/** The people and things of the scene, and which of them this shot shows. The place is chosen in Where. */
export function WhoIsIn({ project, scene, sceneIndex, plan, onChange, flush }: {
  project: FilmProject; scene: VersionNode; sceneIndex: number; plan: ShotPlan;
  onChange: (subjectAssetIds: string[] | undefined) => void; flush: () => Promise<boolean>;
}) {
  const links = useCastLinks();
  const present = resolveNodeAssets(project, scene.id).filter(({ asset }) => asset.category !== 'environment');
  const everyone = present.map(({ asset }) => asset.id);
  const toggle = (assetId: string, shown: boolean) => {
    const next = toggledSubjects(plan.subjectAssetIds, assetId, shown, everyone);
    // With everyone ticked again, the shot follows the scene as it did before.
    onChange(next?.length === everyone.length && everyone.every((id) => next.includes(id)) ? undefined : next);
  };
  return (
    <fieldset className="space-y-1">
      <legend className="mb-1 font-semibold">In this shot</legend>
      {present.map(({ asset, variant }) => {
        const checked = plan.subjectAssetIds?.includes(asset.id) ?? true;
        return (
          <div key={asset.id} className="flex items-center gap-3">
            <FaceLink asset={asset} variant={variant} sceneIndex={sceneIndex} className={cn('size-7 text-xs', !checked && 'opacity-40')} />
            <label className="flex min-h-9 min-w-0 flex-1 cursor-pointer items-center gap-2">
              <span className="min-w-0 flex-1 truncate">{asset.name}</span>
              <input type="checkbox" checked={checked} onChange={(event) => toggle(asset.id, event.target.checked)} className="size-4 accent-text-primary" />
            </label>
          </div>
        );
      })}
      {links && (
        <Button size="sm" variant="ghost" className="-ml-2" onClick={() => void flush().then((saved) => {
          if (saved) links.openList(sceneIndex, { sceneNodeId: scene.id, planId: plan.id });
        })}><Plus aria-hidden />Add a person or thing</Button>
      )}
    </fieldset>
  );
}
