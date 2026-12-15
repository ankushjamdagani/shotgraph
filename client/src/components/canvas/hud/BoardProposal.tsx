import { useState } from 'react';
import { rehearsalCameraFrames } from '../../../../../server/src/services/rehearsalContext';
import { plannedDirections } from '../../../../../server/src/domain/previs/camera';
import { measuredDirections } from '../../../../../server/src/domain/cutContinuity';
import { isStillTravel, parseAperture, parseLensMm, parseLook, parseTravel } from '../../../../../server/src/domain/shotSpec';
import { parseRehearsalMove } from '../../../../../server/src/domain/rehearsalIntent';
import type { StoryboardPanel } from '../../../../../server/src/domain/storyboard';
import type { RehearsalSnapshot } from '../../../../../server/src/services/projectService';
import type { FilmProject, VersionNode } from '../../../types';
import { apiFetch } from '../../../services/api';
import { toast } from '../../../services/toastService';

type Field = 'duration' | 'lens' | 'movement' | 'look' | 'travel';

export function boardDifferences(panel: StoryboardPanel, plan: RehearsalSnapshot) {
  const changes: Partial<Pick<StoryboardPanel, Field>> = {};
  const { durationSec, camera } = plan;
  if (!(durationSec > 0 && durationSec <= 300)) return changes;
  if (panel.duration !== durationSec) changes.duration = durationSec;
  const lens = camera.lensFocalLength;
  if (lens && lens !== panel.lens && (!parseLensMm(lens) || parseLensMm(lens) !== parseLensMm(panel.lens))) {
    // An f-stop can be embedded in the free-text lens field. Keep the board's stop.
    const stop = parseAperture(panel.lens);
    const focal = lens.replace(/\bf\s*\/?\s*\d+(?:\.\d+)?/gi, '').trim();
    if (focal) changes.lens = stop ? `${focal} ${stop}` : focal;
  }
  if (camera.cameraMovement && (!panel.movement || parseRehearsalMove(panel.movement) !== camera.cameraMovement)) {
    changes.movement = camera.cameraMovement;
  }
  const sample = plan.blocking && plannedDirections(plan.blocking, rehearsalCameraFrames(plan));
  if (sample) {
    const { look, travel, travelState } = measuredDirections(sample);
    if (look !== 'unknown' && look !== 'away' && look !== parseLook(panel.look)) changes.look = look;
    if (travel && travel !== parseTravel(panel.travel)) changes.travel = travel;
    if (travelState === 'still' && !isStillTravel(panel.travel)) changes.travel = 'still';
  }
  return changes;
}

export function proposedPanels(panels: StoryboardPanel[], panelId: string, changes: ReturnType<typeof boardDifferences>, checked: Field[]) {
  const patch = Object.fromEntries(checked.map(key => [key, changes[key]]));
  return panels.map(item => item.id === panelId ? { ...item, ...patch } : item);
}

export function BoardProposal({ project, board, panel, plan, onUpdateProject }: {
  project: FilmProject; board: VersionNode; panel: StoryboardPanel; plan: RehearsalSnapshot;
  onUpdateProject: (project: FilmProject) => void;
}) {
  const [selected, setSelected] = useState<Field[]>([]);
  const [saving, setSaving] = useState(false);
  const changes = boardDifferences(panel, plan);
  const fields = Object.keys(changes) as Field[];
  const checked = fields.filter(key => selected.includes(key));
  if (!fields.length) return null;
  const apply = async () => {
    setSaving(true);
    try {
      if (!board.storyboardPanels?.some(item => item.id === panel.id)) throw new Error('Panel no longer exists.');
      const storyboardPanels = proposedPanels(board.storyboardPanels, panel.id, changes, checked);
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${board.id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ storyboardPanels }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not save the board.');
      setSelected([]);
      onUpdateProject(result.project);
      toast.success('Board updated. Validate and approve the rehearsal again.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save the board.');
    } finally {
      setSaving(false);
    }
  };
  return <fieldset disabled={saving} className="space-y-2 rounded-lg border border-subtle p-2 text-xs">
    <legend>Board says / Rehearsal does</legend>
    {fields.map(key => <label key={key} className="grid grid-cols-3 items-center gap-2">
      <span className="capitalize"><input type="checkbox" checked={selected.includes(key)}
        onChange={event => setSelected(event.target.checked ? [...selected, key] : selected.filter(item => item !== key))} /> {key}</span>
      <span className="text-text-secondary">{panel[key] ?? 'Not set'}</span>
      <span>{changes[key]}</span>
    </label>)}
    <button type="button" disabled={!checked.length} onClick={() => void apply()}
      className="rounded border border-subtle px-2 py-1 disabled:opacity-50">Apply to board</button>
  </fieldset>;
}
