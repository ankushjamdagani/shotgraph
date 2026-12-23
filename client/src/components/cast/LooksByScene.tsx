import { useState } from 'react';
import type { FilmProject, ProjectAsset } from '../../types';
import { resolveAssetVariant } from '../../../../server/src/domain/assets';
import { Button, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui';
import type { PipelineFlowModel } from '../writing/pipelineFlowModel';
import { AssetFace } from './AssetFace';
import type { CastActions } from './castApi';
import { lookChanges, lookRows, type LookSpan } from './castModel';

const DEFAULT = 'default';

/** Which look someone has in each scene they are in. */
export function LooksByScene({
  project,
  flow,
  asset,
  actions,
}: {
  project: FilmProject;
  flow: PipelineFlowModel;
  asset: ProjectAsset;
  actions: CastActions & { busy: boolean };
}) {
  const [asking, setAsking] = useState<{ sceneIndex: number; variantId: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const rows = lookRows(project, flow, asset.id);
  const defaultLook = resolveAssetVariant(asset);
  if (!rows.length) return <p className="text-sm text-text-secondary">Not in a scene yet.</p>;

  const apply = async (sceneIndex: number, variantId: string | null, span: LookSpan) => {
    setAsking(null);
    setError(null);
    const changes = lookChanges(rows, asset.id, variantId, span, sceneIndex);
    if (!changes.length) return;
    const result = await actions.change(changes);
    if (!result.ok) setError(result.message);
  };

  return (
    <>
      <ul className="divide-y divide-subtle">
        {rows.map((row) => {
          const variant = asset.variants.find((entry) => entry.id === row.variantId) ?? defaultLook;
          const later = rows.some((entry) => entry.inScene && entry.sceneIndex > row.sceneIndex);
          const ask = asking?.sceneIndex === row.sceneIndex ? asking : null;
          const name = `scene ${row.sceneIndex + 1}`;
          return (
            <li key={row.sceneNodeId} className="py-2">
              <div className="flex items-center gap-2.5">
                <AssetFace project={project} asset={asset} variant={variant} className="size-9 text-xs" />
                <span className="min-w-0 flex-1 truncate text-sm" title={row.title}>
                  <span className="mr-1.5 text-text-secondary">{row.sceneIndex + 1}</span>{row.title}
                </span>
                {row.inScene ? (
                  <Select
                    value={ask ? ask.variantId ?? DEFAULT : row.fixed ? row.variantId : DEFAULT}
                    disabled={actions.busy}
                    onValueChange={(value) => {
                      const variantId = value === DEFAULT ? null : value;
                      if (later) setAsking({ sceneIndex: row.sceneIndex, variantId });
                      else void apply(row.sceneIndex, variantId, 'scene');
                    }}
                  >
                    <SelectTrigger aria-label={`Look in ${name}`} className="w-40 min-w-0 [&>span]:truncate"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={DEFAULT}>{defaultLook.label === 'Default' ? 'Default' : `Default (${defaultLook.label})`}</SelectItem>
                      {asset.variants.map((entry) => <SelectItem key={entry.id} value={entry.id}>{entry.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                ) : <span className="text-xs text-text-secondary">Follows the default look</span>}
              </div>
              {ask && (
                <div role="group" aria-label={`Where from ${name}`} className="mt-2 flex justify-end gap-2">
                  <Button variant="quiet" size="sm" onClick={() => setAsking(null)}>Cancel</Button>
                  <Button variant="secondary" size="sm" onClick={() => void apply(row.sceneIndex, ask.variantId, 'scene')}>Only {name}</Button>
                  <Button size="sm" autoFocus onClick={() => void apply(row.sceneIndex, ask.variantId, 'onward')}>Scene {row.sceneIndex + 1} and later</Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
    </>
  );
}
