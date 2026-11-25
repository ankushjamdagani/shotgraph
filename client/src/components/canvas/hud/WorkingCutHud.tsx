import {layerSeconds,layerFrames,timelineFrames,framesToSeconds} from '../../../../../server/src/domain/timeline';
import { useHudDraft } from '../graph/HudDraftContext';
import { updateWorkingCut, workingCutScenes } from '../workingCuts';
import { useState } from 'react';
import type { FilmProject, VersionNode } from '../../../types';
import { Button } from '../../ui/button';
import { LayerFields } from './LayerFields';

export function WorkingCutHud({ node, project, onUpdateProject, onClose }: {
  node: VersionNode;
  project: FilmProject;
  onUpdateProject: (project: FilmProject) => void;
  onClose: () => void;
}) {
  const sequence = project.timelines[node.id];
  const [layers, setLayers] = useState(sequence?sequence.layers.filter(l=>!l.attachmentId).map(l=>layerSeconds(sequence,l)):[]);
  const [savedLayers, setSavedLayers] = useState(() => JSON.stringify(sequence?sequence.layers.filter(l=>!l.attachmentId).map(l=>layerSeconds(sequence,l)):[]));
  const [saving, setSaving] = useState(false);
  const scenes = workingCutScenes(project, node.id);
  const duration=sequence?framesToSeconds(timelineFrames(sequence),sequence.fps):0;

  const save = async () => {
    setSaving(true);
    try {
      if (sequence) {
        onUpdateProject(await updateWorkingCut(project, node.id, { cut: {...sequence,layers:[...sequence.layers.filter(l=>l.attachmentId),...layers.map(l=>layerFrames(sequence,l))]} }));
        setSavedLayers(JSON.stringify(layers));
        return true;
      }
      return false;
    } finally {
      setSaving(false);
    }
  };
  useHudDraft(JSON.stringify(layers) !== savedLayers, save, { signature: JSON.stringify(layers), valid: layers.every(layer => layer.offsetSec >= 0 && layer.durationSec > 0 && layer.offsetSec + layer.durationSec <= duration) });

  return <section className="space-y-4 rounded-xl bg-card p-4 text-text-primary">
    <header className="sticky top-0 z-20 -mx-4 -mt-4 flex items-center justify-between rounded-t-xl border-b border-subtle bg-card/95 px-4 pt-3.5 pb-2.5 backdrop-blur-xl">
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
