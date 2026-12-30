import { useMemo, useState } from 'react';
import { approvedCamerasAt } from '../../../../server/src/domain/setCameras';
import { apiJson } from '../../services/api';
import type { FilmProject } from '../../types';
import { textModelEngine, useAiAction } from '../ai/useAiAction';
import { Button, Dialog, DialogContent, DialogDescription, DialogTitle, Input } from '../ui';

const SHOWN = 6;
/** What is typed as "a ladder, a rope" is two things. */
export const thingsIn = (text: string) => [...new Set(text.split(/[,\n]/).map((thing) => thing.trim()).filter(Boolean))];

/** Asks before things are added to a 3D set, and says which approved cameras stand in it. */
export function ExtendSetDialog({ project, placeId, locationId, needs = [], onClose, onStarted }: {
  project: FilmProject; placeId: string; locationId: string;
  /** What a shot is known to lack. */
  needs?: readonly string[];
  onClose: () => void;
  onStarted?: () => void;
}) {
  const model = useAiAction(project, 'place.plan');
  const [text, setText] = useState(needs.join(', '));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const place = project.builtPlaces?.[placeId];
  const cameras = useMemo(() => approvedCamerasAt(project, placeId).map(({ plan }) => plan.label || plan.action), [project, placeId]);
  const things = thingsIn(text);
  const detailed = place?.versions.find(({ id }) => id === place.versionId)?.kind === 'detail';

  const extend = async () => {
    const engine = textModelEngine(model.model?.id);
    if (!engine) return setProblem(model.unavailableReason || 'Choose a model for making 3D sets first.');
    setBusy(true);
    setProblem(undefined);
    try {
      await apiJson(`/api/projects/${project.id}/built-places/plan`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, errorToast: false, body: JSON.stringify({ assetIds: [locationId], placeId, needs: things, engine }),
      });
      onStarted?.();
      onClose();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'The 3D set could not be extended.');
    } finally {
      setBusy(false);
    }
  };

  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
    <DialogContent className="max-w-md">
      <form onSubmit={(event) => { event.preventDefault(); void extend(); }}>
        <DialogTitle>Extend the 3D set{place ? ` of ${place.name}` : ''}</DialogTitle>
        <DialogDescription>Only new things are added. Everything that is there stays where it is.{detailed ? ' Codex then builds the new parts in detail, with your Codex plan. This can take a while, and you can keep working.' : ''}</DialogDescription>
        <label className="mt-4 block text-sm font-medium" htmlFor="extend-set-things">What does it need?</label>
        <Input id="extend-set-things" className="mt-1.5" autoFocus maxLength={400} placeholder="A ladder, a rope" value={text} disabled={busy} onChange={(event) => setText(event.target.value)} />
        {cameras.length > 0 && <div className="mt-4 text-sm text-text-secondary">
          <p>This may affect {cameras.length} approved {cameras.length === 1 ? 'camera' : 'cameras'}: {cameras.slice(0, SHOWN).join(', ')}{cameras.length > SHOWN ? ` and ${cameras.length - SHOWN} more` : ''}.</p>
          <p className="mt-1">Afterwards you see which of them still fit.</p>
        </div>}
        {problem && <p role="alert" className="mt-3 text-xs text-danger">{problem}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="quiet" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={busy} disabled={things.length === 0 || things.length > 12 || things.some((thing) => thing.length > 80)}>Extend the set</Button>
        </div>
      </form>
    </DialogContent>
  </Dialog>;
}
