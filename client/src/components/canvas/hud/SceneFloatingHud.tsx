import { useHudDraft } from '../graph/HudDraftContext';
import { activeWorkingCutId } from '../workingCuts';
import { useEffect, useState } from 'react';
import type { FilmProject, ProductionScene, SceneShot } from '../../../types';
import { apiFetch } from '../../../services/api';
import { toast } from '../../../services/toastService';
import { LayerFields } from './LayerFields';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select';

export function SceneFloatingHud({ scene, project, onUpdateProject, onClose, pendingTake }: {
  scene: ProductionScene;
  pendingTake?: { shotId: string; takeId: string };
  project: FilmProject;
  onUpdateProject: (project: FilmProject) => void;
  onClose: () => void;
}) {
  const [cutId] = useState(() => activeWorkingCutId(project));
  const cut = project.workingCutSequence?.cuts[cutId ?? ''];
  const placement = cut?.scenes.find(item => item.sceneId === scene.id);
  const [shots, setShots] = useState<SceneShot[]>(() => placement?.shots ?? scene.shots ?? []);
  const [savedShots, setSavedShots] = useState(() => JSON.stringify(placement?.shots ?? scene.shots ?? []));
  const [confirmClose, setConfirmClose] = useState(false);
  const [saving, setSaving] = useState(false);
  const takes = Object.values(project.nodes).filter((node) => node.stage === 'footage' || node.stage === 'motion');
  useEffect(() => {
    if (!pendingTake) return;
    const key = project.nodes[pendingTake.takeId]?.type === 'take.threejs' ? 'threeDTakeId' : 'videoTakeId';
    setShots(items => items.map(item => item.shotId === pendingTake.shotId ? { ...item, [key]: pendingTake.takeId } : item));
  }, [pendingTake]);
  const shotFamily = (id: string) => {
    let node = project.nodes[id];
    const visited = new Set<string>();
    while (node?.versionOfId && !visited.has(node.id)) {
      visited.add(node.id);
      const parent = project.nodes[node.versionOfId];
      if (parent?.stage !== 'shot' || parent.sceneId !== scene.id) break;
      node = parent;
    }
    return node?.id;
  };
  const update = (index: number, changes: Partial<SceneShot>) => {
    setShots((items) => items.map((item, i) => i === index ? { ...item, ...changes } : item));
  };
  const move = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    setShots((items) => {
      if (target < 0 || target >= items.length) return items;
      const updated = [...items];
      [updated[index], updated[target]] = [updated[target], updated[index]];
      return updated;
    });
  };
  const save = async () => {
    if (cutId && JSON.stringify(placement?.shots ?? []) !== savedShots) {
      toast.error('This placement changed in another editor. Close and reopen to review it.');
      return false;
    }
    setSaving(true);
    try {
      const response = await apiFetch(`/api/projects/${project.id}/scenes/${scene.id}/shots`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shots, cutId, revision: project.revision ?? 0 }),
      });
      const result = await response.json();
      if (response.ok && result.project) {
        onUpdateProject(result.project);
        setSavedShots(JSON.stringify(shots));
        return true;
      }
    } finally {
      setSaving(false);
    }
    return false;
  };

  const guardedByCanvas = useHudDraft(JSON.stringify(shots) !== savedShots, save, { signature: JSON.stringify(shots), valid: (!cutId || Boolean(placement)) && shots.every(shot => Number.isFinite(shot.durationSec) && shot.durationSec > 0 && Number.isFinite(shot.trimStartSec) && shot.trimStartSec >= 0) });

  return <section className="space-y-4 p-4 text-text-primary">
    <header className="flex items-center justify-between gap-3">
      <div><h2 className="font-semibold">{scene.name}</h2>{cutId && <p className="text-xs text-text-muted">{project.nodes[cutId]?.title}</p>}</div>
      <Button variant="quiet" onClick={() => guardedByCanvas || JSON.stringify(shots) === savedShots ? onClose() : setConfirmClose(true)}>Close</Button>
    </header>
    {confirmClose && <div role="alert" className="space-y-2 rounded-md border border-subtle p-2">
      <p>Save placement changes before closing?</p>
      <div className="flex gap-1">
        <Button size="sm" loading={saving} onClick={() => void save().then(saved => { if (saved) onClose(); }).catch(() => {})}>Save</Button>
        <Button size="sm" variant="secondary" onClick={onClose}>Discard</Button>
        <Button size="sm" variant="quiet" onClick={() => setConfirmClose(false)}>Stay</Button>
      </div>
    </div>}
    {cutId && !placement && <p className="text-sm text-text-muted">Add this Scene to the cut from the timeline before editing its placements.</p>}
    {placement && <Select value="" onValueChange={shotId => setShots(items => [...items, {
      shotId, trimStartSec: 0, durationSec: project.nodes[shotId]?.plannedDurationSec ?? scene.targetDurationSec,
    }])}>
      <SelectTrigger aria-label="Place a shot"><SelectValue placeholder="Place a shot" /></SelectTrigger>
      <SelectContent>{Object.values(project.nodes).filter(node => node.stage === 'shot' && node.sceneId === scene.id
        && !shots.some(shot => shot.shotId === node.id)).map(node => <SelectItem key={node.id} value={node.id}>{node.title}</SelectItem>)}</SelectContent>
    </Select>}
    {pendingTake && <p role="status" className="text-xs text-text-muted">The replacement is shorter than the current placement. Adjust timing before saving.</p>}
    {!shots.length && <p className="text-sm text-text-muted">Add a shot from this scene on the canvas.</p>}
    {shots.map((shot, index) => (
      <fieldset key={shot.shotId} className="space-y-2 rounded-md border border-subtle p-3" disabled={saving}>
        <legend className="px-1 text-sm">{project.nodes[shot.shotId]?.title ?? 'Shot'}</legend>
        <Select value={shot.shotId} onValueChange={(shotId) => update(index, { shotId, ...(cutId ? { videoTakeId: undefined, threeDTakeId: undefined } : {}) })}>
          <SelectTrigger aria-label="Shot version" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            {Object.values(project.nodes).filter((item) =>
              item.stage === 'shot' && item.sceneId === scene.id && shotFamily(item.id) === shotFamily(shot.shotId)
                && !shots.some((selected, position) => position !== index && selected.shotId === item.id)
            ).map((item) => <SelectItem key={item.id} value={item.id}>{item.title}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={shot.videoTakeId ?? 'none'} onValueChange={(value) => update(index, { videoTakeId: value === 'none' ? undefined : value })}>
          <SelectTrigger aria-label="Video take" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="none">No video take</SelectItem>
            {takes.filter((take) => take.type !== 'take.threejs' && (cutId ? take.shotId === shot.shotId && take.sceneId === scene.id : take.shotId === shot.shotId || take.artifacts.mediaUrl)).map((take) => (
              <SelectItem key={take.id} value={take.id}>{take.title}{take.isStale ? ' (stale)' : ''}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={shot.threeDTakeId ?? 'none'} onValueChange={(value) => update(index, { threeDTakeId: value === 'none' ? undefined : value })}>
          <SelectTrigger aria-label="Editable 3D take" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="none">No editable 3D take</SelectItem>
            {takes.filter((take) => take.type === 'take.threejs' && (!cutId || (take.shotId === shot.shotId && take.sceneId === scene.id))).map((take) => (
              <SelectItem key={take.id} value={take.id}>{take.title}{take.isStale ? ' (stale)' : ''}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs">Trim start (s)<Input type="number" min="0" step="0.01" value={shot.trimStartSec} onChange={(event) => update(index, { trimStartSec: Number(event.target.value) })} /></label>
          <label className="text-xs">Cut duration (s)<Input type="number" min="0.01" step="0.01" value={shot.durationSec} onChange={(event) => update(index, { durationSec: Number(event.target.value) })} /></label>
        </div>
        <LayerFields project={project} layers={shot.layers ?? []} duration={shot.durationSec}
          onChange={(layers) => update(index, { layers })} />
        <div className="flex gap-2">
          {cutId && <Button variant="quiet" onClick={() => setShots(items => items.filter((_, i) => i !== index))}>Remove placement</Button>}
          <Button variant="quiet" disabled={index === 0} onClick={() => move(index, -1)}>Move earlier</Button>
          <Button variant="quiet" disabled={index === shots.length - 1} onClick={() => move(index, 1)}>Move later</Button>
        </div>
      </fieldset>
    ))}
    <p className="text-xs text-text-muted">{saving ? 'Saving…' : 'Changes save automatically'}</p>
  </section>;
}
