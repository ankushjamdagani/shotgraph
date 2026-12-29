import { useState } from 'react';
import { assetReferenceUses, blocksDeletion, countAssetUses, type AssetReferenceUse } from '../../../../server/src/domain/assetReferences';
import type { FilmProject, ProjectAsset } from '../../types';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
  Button,
} from '../ui';
import type { PipelineFlowModel } from '../writing/pipelineFlowModel';
import type { CastActions } from './castApi';

/** What names it, in the words of the page: a line, a scene's place or a shot. */
function describe(use: AssetReferenceUse, project: FilmProject, flow: PipelineFlowModel, name: string) {
  const plan = use.planId ? project.nodes[use.nodeId]?.shotList?.find((entry) => entry.id === use.planId) : undefined;
  const scene = flow.scenes.find((entry) => entry.sceneNode?.id === use.nodeId || entry.scriptScene.id === use.sceneId);
  const where = scene ? `Scene ${scene.index + 1}` : project.nodes[use.nodeId]?.title ?? 'A scene';
  const shot = plan ? `${where}, ${plan.label || 'a shot'}` : where;
  const text = {
    speaker: `${where}: ${name} speaks`,
    location: `${where} happens here`,
    shot: `${shot} happens here`,
    subject: `${shot} shows ${name}`,
    reference: `${shot} copies a picture of ${name}`,
    camera: `${shot} has a camera made here`,
  }[use.kind];
  return { text, sceneIndex: scene?.index, planId: use.planId };
}

export function DeleteAssetDialog({
  project,
  flow,
  asset,
  actions,
  onDeleted,
  onClose,
  onOpenShot,
}: {
  project: FilmProject;
  flow: PipelineFlowModel;
  asset: ProjectAsset;
  actions: CastActions & { busy: boolean };
  onDeleted: () => void;
  onClose: () => void;
  onOpenShot?: (sceneIndex: number, planId: string | null) => void;
}) {
  const [problem, setProblem] = useState<string | null>(null);
  // The server says so when its project uses the asset in more places than this one.
  const [found, setFound] = useState<AssetReferenceUse[] | null>(null);
  const uses = found ?? assetReferenceUses(project, asset.id);
  const blocking = uses.filter(blocksDeletion);
  const listed = blocking.length ? blocking : uses;
  const lines = [...new Map(listed.map((use) => {
    const line = describe(use, project, flow, asset.name);
    return [line.text, line] as const;
  })).values()];
  const shots = countAssetUses(uses);

  const remove = async () => {
    setProblem(null);
    const result = await actions.deleteAsset(asset.id, uses.length > 0);
    if (result.ok) return onDeleted();
    if (result.reason === 'inUse') setFound(result.block.uses);
    else setProblem(result.message);
  };

  return (
    <AlertDialog open onOpenChange={(open) => { if (!open && !actions.busy) onClose(); }}>
      <AlertDialogContent>
        <div className="p-7">
          <AlertDialogTitle>{blocking.length ? `${asset.name} is still needed` : `Delete ${asset.name}?`}</AlertDialogTitle>
          <AlertDialogDescription>
            {blocking.length
              ? 'Give these lines another speaker and these scenes and shots another place first.'
              : uses.length
                ? `These shots go on without it.${uses.some(({ kind }) => kind === 'camera') ? ' The cameras made here are deleted too.' : ''} Its looks, pictures and voice are deleted.`
                : 'Nothing uses it. Its looks, pictures and voice are deleted.'}
          </AlertDialogDescription>
          {lines.length > 0 && (
            <ul className="mt-4 max-h-56 space-y-1 overflow-y-auto text-sm">
              {lines.map(({ text, sceneIndex, planId }) => (
                <li key={text}>
                  {onOpenShot && sceneIndex !== undefined ? (
                    <button
                      type="button"
                      onClick={() => { onClose(); onOpenShot(sceneIndex, planId ?? null); }}
                      className="rounded text-left text-text-secondary underline decoration-subtle underline-offset-4 hover:text-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus"
                    >
                      {text}
                    </button>
                  ) : <span className="text-text-secondary">{text}</span>}
                </li>
              ))}
            </ul>
          )}
          {problem && <p role="alert" className="mt-4 text-sm text-danger">{problem}</p>}
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={actions.busy}>{blocking.length ? 'Close' : 'Cancel'}</AlertDialogCancel>
          {blocking.length === 0 && (
            <Button variant="destructive" loading={actions.busy} onClick={() => void remove()}>
              {uses.length ? `Remove from ${shots} shot${shots === 1 ? '' : 's'} and delete` : 'Delete'}
            </Button>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
