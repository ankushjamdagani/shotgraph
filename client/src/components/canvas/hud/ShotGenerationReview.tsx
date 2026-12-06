import { useEffect, useState } from 'react';
import type { ShotGenerationBrief } from '../../../../../server/src/services/shotGenerationBrief';
import { Button } from '../../ui/button';
import { Textarea } from '../../ui/input';
import { useHudDraft } from '../graph/HudDraftContext';
import { apiJson } from '../../../services/api';
import type { FilmProject, VersionNode } from '../../../types';

export function ShotGenerationReview({ project, node, onUpdateProject, onEditing }: {
  project: FilmProject;
  node: VersionNode;
  onUpdateProject: (project: FilmProject) => void;
  onEditing: (editing: boolean) => void;
}) {
  const [brief, setBrief] = useState<ShotGenerationBrief>();
  const [error, setError] = useState('');
  const [draft, setDraft] = useState<{ action: string; performanceBeatIds: string[] }>();
  const [saving, setSaving] = useState(false);
  const fields = draft ?? { action: brief?.action ?? '', performanceBeatIds: brief?.selectedBeatIds ?? [] };
  const valid = fields.action.trim().length > 0;
  const save = async () => {
    if (!draft || !valid) return false;
    setSaving(true);
    setError('');
    try {
      const result = await apiJson<{ project: FilmProject; brief: ShotGenerationBrief }>(
        `/api/projects/${project.id}/nodes/${node.id}/shot-brief`, {
          method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(draft),
        },
      );
      setBrief(result.brief);
      setDraft(undefined);
      onUpdateProject(result.project);
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save the Shot brief.');
      return false;
    } finally {
      setSaving(false);
    }
  };
  useHudDraft(Boolean(draft), save, { valid, reviewOnClose: true });
  useEffect(() => { onEditing(Boolean(draft) || saving); }, [draft, saving, onEditing]);
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    void apiJson<{ brief: ShotGenerationBrief }>(`/api/projects/${project.id}/nodes/${node.id}/shot-brief`, { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setBrief(result.brief); })
      .catch(() => { if (!controller.signal.aborted) setError('Could not load the saved Shot brief.'); });
    return () => controller.abort();
  }, [project.id, project.revision, node.id]);
  if (error && !brief) return <p role="alert" className="text-xs text-danger">{error}</p>;
  if (!brief) return <p role="status" className="text-xs text-text-muted">Loading saved Shot brief…</p>;
  const { performance } = brief;
  return (
    <section aria-label="Shot generation brief" className="space-y-2 rounded-lg border border-subtle p-3 text-xs">
      <h3 className="font-semibold">Saved Shot brief</h3>
      <label className="block">
        Action in this shot
        <Textarea value={fields.action} maxLength={12000} disabled={saving} onChange={event => setDraft({ ...fields, action: event.target.value })} />
      </label>
      {performance.length > 0 && <details>
        <summary>Choose scene action, dialogue, pauses and cues</summary>
        <ul className="mt-1 space-y-1">
          {performance.map(beat => <li key={beat.id}>
            <label className="flex items-start gap-2">
              <input type="checkbox" disabled={saving} checked={fields.performanceBeatIds.includes(beat.id)} onChange={event => setDraft({
                ...fields,
                performanceBeatIds: event.target.checked ? [...fields.performanceBeatIds, beat.id] : fields.performanceBeatIds.filter(id => id !== beat.id),
              })} />
              <span>{beat.kind} · {beat.text}{beat.detail ? ` · ${beat.detail}` : ''}</span>
            </label>
          </li>)}
        </ul>
      </details>}
      {fields.performanceBeatIds.some(id => !performance.some(beat => beat.id === id)) &&
        <Button size="sm" variant="secondary" onClick={() => setDraft({ ...fields, performanceBeatIds: fields.performanceBeatIds.filter(id => performance.some(beat => beat.id === id)) })}>Clear missing screenplay beats</Button>}
      {draft && <div className="flex gap-2">
        <Button size="sm" disabled={!valid} loading={saving} onClick={() => void save()}>Save brief</Button>
        <Button size="sm" variant="quiet" disabled={saving} onClick={() => { setDraft(undefined); setError(''); }}>Cancel</Button>
      </div>}
      {error && <p role="alert" className="text-danger">{error}</p>}
    </section>
  );
}
