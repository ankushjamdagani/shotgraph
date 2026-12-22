import { useState } from 'react';
import type { ShotPlan } from '../../../../../server/src/domain/storyboard';
import { apiJson } from '../../../services/api';
import type { FilmProject, VersionNode } from '../../../types';
import { Button } from '../../ui/button';
import { mostlyElsewhere } from '../shotRoomModel';

/** Offered once most of a scene happens at one other place: those shots are really a scene of their own. */
export function OwnSceneOffer({
  project,
  scene,
  plan,
  plans,
  flush,
  onSplit,
}: {
  project: FilmProject;
  scene: VersionNode;
  plan: ShotPlan;
  plans: ShotPlan[];
  flush: () => Promise<boolean>;
  onSplit: (project: FilmProject, sceneNodeId: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const found = mostlyElsewhere(plans);
  const name = project.assets?.[found?.locationId ?? '']?.name;
  if (!found || !name || plan.locationId !== found.locationId) return null;
  const { count, total, reorders } = found;
  if (count === total)
    return (
      <p className="text-xs text-text-secondary">
        Every shot is at {name}. Change this scene’s place in the Script instead.
      </p>
    );
  const split = async () => {
    setBusy(true);
    setError('');
    try {
      if (!(await flush())) return;
      const result = await apiJson<{ project: FilmProject; sceneNodeId: string }>(
        `/api/projects/${encodeURIComponent(project.id)}/nodes/${encodeURIComponent(scene.id)}/own-scene`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ locationId: found.locationId }),
        },
      );
      onSplit(result.project, result.sceneNodeId);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not make a new scene.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section aria-label="Own scene" className="space-y-2 rounded-md border border-subtle p-3 text-xs text-text-secondary">
      <p>
        {count} of {total} shots are at {name}. Make this its own scene?
        {reorders && ` Those shots will play together, ${reorders} the others.`}
      </p>
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      <Button size="sm" variant="secondary" disabled={busy} onClick={() => void split()}>
        {busy ? 'Making the scene…' : 'Make it a scene'}
      </Button>
    </section>
  );
}
