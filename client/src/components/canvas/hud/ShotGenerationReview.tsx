import { useEffect, useState } from 'react';
import type { ShotGenerationBrief } from '../../../../../server/src/services/shotGenerationBrief';
import { Button } from '../../ui/button';
import { Textarea } from '../../ui/input';
import { useHudDraft } from '../graph/HudDraftContext';
import { apiJson } from '../../../services/api';
import type { FilmProject, VersionNode } from '../../../types';

export function ShotGenerationReview({
  project,
  node,
  onUpdateProject,
  onEditing,
  hidePlanAction,
}: {
  project: FilmProject;
  node: VersionNode;
  onUpdateProject: (project: FilmProject) => void;
  onEditing?: (editing: boolean) => void;
  hidePlanAction?: boolean;
}) {
  const [brief, setBrief] = useState<ShotGenerationBrief>();
  const [error, setError] = useState('');
  const [draft, setDraft] = useState<{ extraDirection: string; performanceBeatIds: string[] }>();
  const [saving, setSaving] = useState(false);
  const fields = draft ?? {
    extraDirection: brief?.extraDirection ?? '',
    performanceBeatIds: brief?.selectedBeatIds ?? [],
  };
  const signature = draft ? `${node.id}:${draft.extraDirection}:${draft.performanceBeatIds.join(',')}` : undefined;
  const save = async () => {
    if (!draft) return false;
    const sent = draft;
    setSaving(true);
    setError('');
    try {
      const result = await apiJson<{ project: FilmProject; brief: ShotGenerationBrief }>(
        `/api/projects/${project.id}/nodes/${node.id}/shot-brief`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(sent),
        },
      );
      setBrief(result.brief);
      // Typing continues while a save is in flight; keep anything newer than what was sent.
      setDraft((current) => (current === sent ? undefined : current));
      onUpdateProject(result.project);
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save the extra direction.');
      return false;
    } finally {
      setSaving(false);
    }
  };
  useHudDraft(Boolean(draft), save, { valid: true, signature, reviewOnClose: true });
  useEffect(() => {
    onEditing?.(Boolean(draft) || saving);
  }, [draft, saving, onEditing]);
  useEffect(() => setDraft(undefined), [node.id]);
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    void apiJson<{ brief: ShotGenerationBrief }>(`/api/projects/${project.id}/nodes/${node.id}/shot-brief`, {
      signal: controller.signal,
    })
      .then((result) => {
        if (!controller.signal.aborted) setBrief(result.brief);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('Could not load the shot brief.');
      });
    return () => controller.abort();
  }, [project.id, project.revision, node.id]);
  if (error && !brief)
    return (
      <p role="alert" className="text-xs text-danger">
        {error}
      </p>
    );
  if (!brief)
    return (
      <p role="status" className="text-xs text-text-muted">
        Loading…
      </p>
    );
  const { performance } = brief;
  return (
    <div aria-label="Shot prompt" role="group" className="space-y-2 text-xs">
      {!hidePlanAction && brief.action && (
        <p className="whitespace-pre-wrap text-text-secondary">{brief.action}</p>
      )}
      <label htmlFor={`${node.id}-extra-direction`} className="block text-[13px] font-semibold">
        Extra direction
      </label>
      <Textarea
        rows={2}
        className="min-h-16 max-h-48 resize-y text-[13px] leading-5 [field-sizing:content]"
        placeholder="Anything the plan doesn't say"
        id={`${node.id}-extra-direction`}
        value={fields.extraDirection}
        maxLength={2000}
        onChange={(event) => setDraft({ ...fields, extraDirection: event.target.value })}
      />

      {performance.length > 0 && (
        <details>
          <summary className="cursor-pointer">
            Dialogue and cues timed into this shot ({fields.performanceBeatIds.length})
          </summary>
          <ul className="mt-1 space-y-1">
            {performance.map((beat) => (
              <li key={beat.id}>
                <label className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    checked={fields.performanceBeatIds.includes(beat.id)}
                    onChange={(event) =>
                      setDraft({
                        ...fields,
                        performanceBeatIds: event.target.checked
                          ? [...fields.performanceBeatIds, beat.id]
                          : fields.performanceBeatIds.filter((id) => id !== beat.id),
                      })
                    }
                  />
                  <span>
                    {beat.kind} · {beat.text}
                    {beat.detail ? ` · ${beat.detail}` : ''}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </details>
      )}
      {fields.performanceBeatIds.some((id) => !performance.some((beat) => beat.id === id)) && (
        <Button
          size="sm"
          variant="secondary"
          onClick={() =>
            setDraft({
              ...fields,
              performanceBeatIds: fields.performanceBeatIds.filter((id) => performance.some((beat) => beat.id === id)),
            })
          }
        >
          Remove missing beats
        </Button>
      )}
      {error && (
        <p role="alert" className="text-danger">
          {error}{' '}
          <button type="button" className="underline" onClick={() => void save()}>
            Retry
          </button>
        </p>
      )}
    </div>
  );
}
