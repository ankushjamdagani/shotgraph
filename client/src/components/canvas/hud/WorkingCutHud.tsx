import { useHudDraft } from '../graph/HudDraftContext';
import { updateWorkingCut, workingCutScenes } from '../workingCuts';
import { useState } from 'react';
import type { FilmProject, VersionNode } from '../../../types';
import { apiFetch } from '../../../services/api';
import { Button } from '../../ui/button';
import { LayerFields } from './LayerFields';

export function WorkingCutHud({ node, project, onUpdateProject, onClose }: {
  node: VersionNode;
  project: FilmProject;
  onUpdateProject: (project: FilmProject) => void;
  onClose: () => void;
}) {
  const sequence = project.workingCutSequence?.cuts[node.id];
  const [layers, setLayers] = useState(sequence?.layers ?? node.timelineLayers ?? []);
  const [savedLayers, setSavedLayers] = useState(() => JSON.stringify(sequence?.layers ?? node.timelineLayers ?? []));
  const [saving, setSaving] = useState(false);
  const scenes = sequence ? workingCutScenes(project, node.id) : project.scenes.filter((scene) => scene.scriptId === node.parentId);
  const duration = scenes.reduce((sum, scene) => sum + (scene.shots?.length
    ? scene.shots.reduce((total, shot) => total + shot.durationSec, 0)
    : scene.targetDurationSec), 0);

  const save = async () => {
    setSaving(true);
    try {
      if (sequence) {
        onUpdateProject(await updateWorkingCut(project, node.id, { cut: { ...sequence, layers } }));
        setSavedLayers(JSON.stringify(layers));
        return true;
      }
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ timelineLayers: layers }),
      });
      const result = await response.json();
      if (response.ok && result.project) { onUpdateProject(result.project); setSavedLayers(JSON.stringify(layers)); return true; }
      return false;
    } finally {
      setSaving(false);
    }
  };
  useHudDraft(JSON.stringify(layers) !== savedLayers, save, { signature: JSON.stringify(layers), valid: layers.every(layer => layer.offsetSec >= 0 && layer.durationSec > 0 && layer.offsetSec + layer.durationSec <= duration) });

  return <section className="space-y-4 p-4 text-text-primary">
    <header className="flex items-center justify-between">
      <h2 className="font-semibold">{node.title}</h2>
      <Button variant="quiet" onClick={onClose}>Close</Button>
    </header>
    <ol className="list-inside list-decimal text-sm text-text-muted">
      {scenes.map((scene) => <li key={scene.id}>{scene.name}</li>)}
    </ol>
    {duration > 0 && <LayerFields project={project} layers={layers} duration={duration} onChange={setLayers} />}
    <p className="text-xs text-text-muted">{saving ? 'Saving…' : 'Changes save automatically'}</p>
  </section>;
}
