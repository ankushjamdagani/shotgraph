import { useHudDraft } from '../graph/HudDraftContext';
import { useState } from 'react';
import type { FilmProject, VersionNode } from '../../../types';
import { apiFetch } from '../../../services/api';
import { Input, Textarea } from '../../ui/input';

export function DirectionPanel({ node, project, onUpdateProject }: {
  node: VersionNode;
  project: FilmProject;
  onUpdateProject: (project: FilmProject) => void;
}) {
  const [direction, setDirection] = useState(node.direction ?? {});
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    try {
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ direction: Object.fromEntries(Object.entries(direction).filter(([, value]) => value?.trim())) }),
      });
      const result = await response.json();
      if (response.ok && result.project) { onUpdateProject(result.project); return true; }
      return false;
    } finally {
      setSaving(false);
    }
  };
  useHudDraft(JSON.stringify(Object.fromEntries(Object.entries(direction).filter(([, value]) => value?.trim()))) !== JSON.stringify(node.direction ?? {}), save, { signature: JSON.stringify(direction) });
  return <details className="space-y-2 border-t border-subtle p-4 text-text-primary">
    <summary className="cursor-pointer text-sm font-medium">{node.stage === 'script' ? 'Branch direction' : 'Direction overrides'}</summary>
    <label className="block text-xs">Mood<Input maxLength={500} value={direction.mood ?? ''} placeholder="Inherit mood"
      onChange={(event) => setDirection({ ...direction, mood: event.target.value })} /></label>
    <label className="block text-xs">Look<Input maxLength={500} value={direction.look ?? ''} placeholder="Inherit look"
      onChange={(event) => setDirection({ ...direction, look: event.target.value })} /></label>
    <label className="block text-xs">Notes<Textarea maxLength={2000} value={direction.notes ?? ''} placeholder="Inherit notes"
      onChange={(event) => setDirection({ ...direction, notes: event.target.value })} /></label>
    <p className="text-xs text-text-muted">{saving ? 'Saving…' : 'Changes save automatically'}</p>
  </details>;
}
