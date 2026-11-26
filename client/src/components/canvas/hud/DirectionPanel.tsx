import { useHudDraft } from '../graph/HudDraftContext';
import { useState } from 'react';
import type { FilmProject, NodeDirection, VersionNode } from '../../../types';
import { apiFetch } from '../../../services/api';
import { Input, Textarea } from '../../ui/input';

function cleanDirection(direction: NodeDirection, guardsDraft: string): NodeDirection {
  const next: NodeDirection = {};
  const stringKeys = ['mood', 'tone', 'pacing', 'look', 'lighting', 'paletteAccent', 'notes'] as const;
  for (const key of stringKeys) {
    const val = direction[key];
    if (typeof val === 'string' && val.trim()) next[key] = val.trim();
  }
  if (typeof direction.monochrome === 'boolean') next.monochrome = direction.monochrome;
  const guards = guardsDraft.split(',').map((s) => s.trim()).filter(Boolean);
  if (guards.length > 0) next.negativeGuards = guards;
  return next;
}

export function DirectionPanel({ node, project, onUpdateProject }: {
  node: VersionNode;
  project: FilmProject;
  onUpdateProject: (project: FilmProject) => void;
}) {
  const [direction, setDirection] = useState<NodeDirection>(node.direction ?? {});
  const [guardsDraft, setGuardsDraft] = useState(() => (node.direction?.negativeGuards ?? []).join(', '));
  const [saving, setSaving] = useState(false);

  const cleaned = cleanDirection(direction, guardsDraft);
  const save = async () => {
    setSaving(true);
    try {
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ direction: cleaned }),
      });
      const result = await response.json();
      if (response.ok && result.project) {
        onUpdateProject(result.project);
        return true;
      }
      return false;
    } finally {
      setSaving(false);
    }
  };

  useHudDraft(JSON.stringify(cleaned) !== JSON.stringify(node.direction ?? {}), save, {
    signature: JSON.stringify(cleaned),
  });

  const overrideCount = Object.keys(cleaned).length;

  return (
    <details className="space-y-2 border-t border-subtle p-4 text-text-primary">
      <summary className="cursor-pointer text-sm font-medium">
        {node.stage === 'script' ? 'Branch direction' : 'Direction overrides'}
        {overrideCount > 0 ? ` (${overrideCount})` : ''}
      </summary>
      <div className="grid grid-cols-2 gap-2 pt-1">
        <label className="block text-xs">
          Mood
          <Input
            maxLength={500}
            value={direction.mood ?? ''}
            placeholder="Inherit mood"
            onChange={(e) => setDirection({ ...direction, mood: e.target.value })}
          />
        </label>
        <label className="block text-xs">
          Tone
          <Input
            maxLength={500}
            value={direction.tone ?? ''}
            placeholder="Inherit tone"
            onChange={(e) => setDirection({ ...direction, tone: e.target.value })}
          />
        </label>
        <label className="block text-xs">
          Scene Rhythm
          <Input
            maxLength={300}
            value={direction.pacing ?? ''}
            placeholder="Inherit scene rhythm"
            onChange={(e) => setDirection({ ...direction, pacing: e.target.value })}
          />
        </label>
        <label className="block text-xs">
          Visual Look
          <Input
            maxLength={500}
            value={direction.look ?? ''}
            placeholder="Inherit look"
            onChange={(e) => setDirection({ ...direction, look: e.target.value })}
          />
        </label>
        <label className="block text-xs">
          Lighting
          <Input
            maxLength={500}
            value={direction.lighting ?? ''}
            placeholder="Inherit lighting"
            onChange={(e) => setDirection({ ...direction, lighting: e.target.value })}
          />
        </label>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="block text-xs">
          Monochrome
          <select
            value={direction.monochrome === undefined ? '' : direction.monochrome ? 'yes' : 'no'}
            onChange={(e) =>
              setDirection({
                ...direction,
                monochrome: e.target.value === '' ? undefined : e.target.value === 'yes',
              })
            }
            className="mt-1 h-8 w-full rounded-md border border-subtle bg-surface px-2 text-xs text-text-primary"
          >
            <option value="">Inherit</option>
            <option value="yes">B&W</option>
            <option value="no">Color</option>
          </select>
        </label>
        <label className="block text-xs">
          Negative Guards
          <Input
            value={guardsDraft}
            placeholder="Inherit guards"
            onChange={(e) => setGuardsDraft(e.target.value)}
          />
        </label>
      </div>
      <label className="block text-xs">
        Notes
        <Textarea
          maxLength={2000}
          value={direction.notes ?? ''}
          placeholder="Inherit notes"
          onChange={(e) => setDirection({ ...direction, notes: e.target.value })}
        />
      </label>
      <p className="text-xs text-text-muted">{saving ? 'Saving…' : 'Empty fields inherit from upstream'}</p>
    </details>
  );
}
