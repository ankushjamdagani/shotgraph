import { useState } from 'react';
import { apiJson } from '../../../services/api';
import type { FilmProject, VersionNode } from '../../../types';
import { Button } from '../../ui/button';
import { Textarea } from '../../ui/input';
import { LookThumbnail } from '../../ui/look-picker';
import { MoodThumbnail } from '../../ui/mood-visuals';
import { useHudDraft } from '../graph/HudDraftContext';

export type DirectionOption = { title: string; description: string };

export function DirectionChoiceHud({ node, project, onUpdateProject, onClose }: {
  node: VersionNode;
  project: FilmProject;
  onUpdateProject: (project: FilmProject) => void;
  onClose: () => void;
}) {
  const options = (node.artifacts.metadata?.options ?? []) as DirectionOption[];
  const [selected, setSelected] = useState<string>(node.artifacts.metadata?.selected ?? '');
  const [notes, setNotes] = useState(node.direction?.notes ?? '');
  const [busy, setBusy] = useState(false);
  const kind = node.type === 'direction.mood' ? 'Mood' : 'Visual Look';
  const scripts = Object.values(project.edges ?? {}).filter(edge => edge.sourceNodeId === node.id && edge.type?.startsWith('direction_'));
  const save = async () => {
    setBusy(true);
    try {
      const result = await apiJson<{ project: FilmProject }>(`/api/projects/${project.id}/direction/${node.id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ revision: project.revision ?? 0, selected: selected || undefined, notes }),
      });
      onUpdateProject(result.project);
      return true;
    } catch {
      return false;
    } finally {
      setBusy(false);
    }
  };
  useHudDraft(selected !== (node.artifacts.metadata?.selected ?? '') || notes !== (node.direction?.notes ?? ''), save, { signature: JSON.stringify({ selected, notes }) });
  return <section className="space-y-3 rounded-2xl bg-surface p-4 text-text-primary">
    <header className="sticky top-0 z-20 -mx-4 -mt-4 flex items-start justify-between gap-2 rounded-t-2xl border-b border-subtle bg-surface/95 px-4 pt-3.5 pb-2.5 backdrop-blur-xl"><div>
      <h2 className="font-semibold">{node.title}</h2>
      <p className="text-xs text-text-muted">{node.artifacts.metadata?.projectDefault ? 'Project default' : kind}</p>
    </div><Button size="sm" variant="quiet" onClick={onClose}>Close</Button></header>
    <div className="grid gap-1" aria-label={kind + ' options'}>
      {options.map((option, i) => <button key={option.title + i} type="button" aria-pressed={selected === option.title}
        className="flex w-full items-center gap-2 rounded-md border border-subtle p-2 text-left text-xs hover:bg-hover aria-pressed:border-focus"
        onClick={() => setSelected(option.title)}>
        {kind === 'Visual Look'
          ? <LookThumbnail value={option.title} className="h-8 w-12 shrink-0" />
          : <MoodThumbnail title={option.title} description={option.description} className="h-8 w-12 shrink-0" />}
        <span><strong className="block">{option.title}</strong><span className="text-text-muted">{option.description}</span></span>
      </button>)}
    </div>
    <label className="grid gap-1 text-xs">{kind === 'Visual Look' ? 'Palette, lighting and texture notes' : 'Mood notes'}
      <Textarea value={notes} onChange={event => setNotes(event.target.value)} />
    </label>
    {scripts.length > 0 && <p className="text-xs text-text-muted">Used by {scripts.map(edge => project.nodes[edge.targetNodeId]?.title).filter(Boolean).join(', ')}</p>}
    <p className="text-xs text-text-muted">{busy ? 'Saving…' : 'Changes save automatically'}</p>
  </section>;
}
