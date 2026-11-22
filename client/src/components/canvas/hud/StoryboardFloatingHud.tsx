import { useHudDraft } from '../graph/HudDraftContext';
import { useState } from 'react';
import type { FilmProject, VersionNode } from '../../../types';
import { apiFetch } from '../../../services/api';
import { Button } from '../../ui/button';
import { Input, Textarea } from '../../ui/input';

export function StoryboardFloatingHud({ node, project, onUpdateProject, onClose }: {
  node: VersionNode;
  project: FilmProject;
  onUpdateProject: (project: FilmProject) => void;
  onClose: () => void;
}) {
  const [panels, setPanels] = useState(node.storyboardPanels ?? []);
  const [saving, setSaving] = useState(false);
  const patch = (id: string, changes: Partial<(typeof panels)[number]>) =>
    setPanels((items) => items.map((item) => item.id === id ? { ...item, ...changes } : item));
  const move = (index: number, direction: -1 | 1) => setPanels((items) => {
    const target = index + direction;
    if (target < 0 || target >= items.length) return items;
    const updated = [...items];
    [updated[index], updated[target]] = [updated[target], updated[index]];
    return updated;
  });
  const save = async () => {
    setSaving(true);
    try {
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ storyboardPanels: panels }),
      });
      const result = await response.json();
      if (response.ok && result.project) { onUpdateProject(result.project); return true; }
    } finally {
      setSaving(false);
    }
    return false;
  };
  useHudDraft(JSON.stringify(panels) !== JSON.stringify(node.storyboardPanels ?? []), save, { signature: JSON.stringify(panels) });
  return <section className="space-y-4 p-4 text-text-primary">
    <header className="flex items-center justify-between">
      <h2 className="font-semibold">{node.title}</h2>
      <Button variant="quiet" onClick={onClose}>Close</Button>
    </header>
    {panels.map((panel, index) => <fieldset key={panel.id} className="space-y-2 rounded-md border border-subtle p-3" disabled={saving}>
      <legend className="px-1 text-sm">Panel {index + 1}</legend>
      <Textarea aria-label="Visual beat" placeholder="Visual beat" value={panel.beat} onChange={(e) => patch(panel.id, { beat: e.target.value })} />
      <Textarea aria-label="Panel notes" placeholder="Notes" value={panel.notes} onChange={(e) => patch(panel.id, { notes: e.target.value })} />
      <Input aria-label="Reference image URL" placeholder="Reference image URL" value={panel.reference ?? ''} onChange={(e) => patch(panel.id, { reference: e.target.value })} />
      <div className="flex flex-wrap gap-1">
        <Button variant="quiet" disabled={index === 0} onClick={() => move(index, -1)}>Move earlier</Button>
        <Button variant="quiet" disabled={index === panels.length - 1} onClick={() => move(index, 1)}>Move later</Button>
        <Button variant="quiet" onClick={() => setPanels((items) => items.filter((item) => item.id !== panel.id))}>Remove</Button>
      </div>
    </fieldset>)}
    <div className="flex gap-2">
      <Button variant="quiet" disabled={saving} onClick={() => setPanels((items) => [...items, { id: crypto.randomUUID(), beat: '', notes: '' }])}>Add panel</Button>
      <span className="text-xs text-text-muted">{saving ? 'Saving…' : 'Changes save automatically'}</span>
    </div>
  </section>;
}
