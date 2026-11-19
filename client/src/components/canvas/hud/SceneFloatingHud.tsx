import { useState } from 'react';
import type { FilmProject, ProductionScene, SceneShot } from '../../../types';
import { apiFetch } from '../../../services/api';
import { toast } from '../../../services/toastService';
import { LayerFields } from './LayerFields';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select';

export function SceneFloatingHud({ scene, project, onUpdateProject, onClose }: {
  scene: ProductionScene;
  project: FilmProject;
  onUpdateProject: (project: FilmProject) => void;
  onClose: () => void;
}) {
  const [shots, setShots] = useState<SceneShot[]>(scene.shots ?? []);
  const [saving, setSaving] = useState(false);
  const takes = Object.values(project.nodes).filter((node) => node.stage === 'footage' || node.stage === 'motion');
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
    setSaving(true);
    try {
      const response = await apiFetch(`/api/projects/${project.id}/scenes/${scene.id}/shots`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shots, revision: project.revision ?? 0 }),
      });
      const result = await response.json();
      if (response.ok && result.project) {
        onUpdateProject(result.project);
        toast.success('Scene updated');
      }
    } finally {
      setSaving(false);
    }
  };

  return <section className="space-y-4 p-4 text-text-primary">
    <header className="flex items-center justify-between gap-3">
      <h2 className="font-semibold">{scene.name}</h2>
      <Button variant="quiet" onClick={onClose}>Close</Button>
    </header>
    {!shots.length && <p className="text-sm text-text-muted">Add a shot from this scene on the canvas.</p>}
    {shots.map((shot, index) => (
      <fieldset key={shot.shotId} className="space-y-2 rounded-md border border-subtle p-3" disabled={saving}>
        <legend className="px-1 text-sm">{project.nodes[shot.shotId]?.title ?? 'Shot'}</legend>
        <Select value={shot.shotId} onValueChange={(shotId) => update(index, { shotId })}>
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
            {takes.filter((take) => take.type !== 'take.threejs' && (take.shotId === shot.shotId || take.artifacts.mediaUrl)).map((take) => (
              <SelectItem key={take.id} value={take.id}>{take.title}{take.isStale ? ' (stale)' : ''}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={shot.threeDTakeId ?? 'none'} onValueChange={(value) => update(index, { threeDTakeId: value === 'none' ? undefined : value })}>
          <SelectTrigger aria-label="Editable 3D take" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="none">No editable 3D take</SelectItem>
            {takes.filter((take) => take.type === 'take.threejs').map((take) => (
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
          <Button variant="quiet" disabled={index === 0} onClick={() => move(index, -1)}>Move earlier</Button>
          <Button variant="quiet" disabled={index === shots.length - 1} onClick={() => move(index, 1)}>Move later</Button>
        </div>
      </fieldset>
    ))}
    <Button disabled={saving || !shots.length || shots.some((shot) => shot.durationSec <= 0 || shot.trimStartSec < 0)} onClick={() => void save().catch(() => {})}>
      {saving ? 'Saving…' : 'Save scene'}
    </Button>
  </section>;
}
