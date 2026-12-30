import { cameraInUseOf } from '../../../../../../server/src/domain/shotCameras';
import { useMemo, useRef, useState } from 'react';
import { inheritedLayout, previsAt, shotLayout, withItemIds, withPlace } from '../../../../../../server/src/domain/shotSet';
import { sceneChangeReach } from '../../../../../../server/src/domain/shotRehearsal';
import { rebaseFraming } from '../../../../../../server/src/domain/reframe';
import { stableStringify } from '../../../../../../server/src/domain/shotBundle';
import type { ShotPlan } from '../../../../../../server/src/domain/storyboard';
import type { PrevisLayout, PrevisObject } from '../../../../../../server/src/services/previsLayout';
import { apiFetch, knownRevision, latestProject } from '../../../../services/api';
import { useAppliedDrafts } from '../../../../services/useSkillGeneration';
import type { FilmProject, VersionNode } from '../../../../types';
import { useHudDraft } from '../../graph/HudDraftContext';
import { renameSubject, updateGaze } from '../BlockingEditor';
import { itemReach } from './itemReach';

type Draft = {
  set: boolean;
  layout: PrevisLayout;
  base: PrevisLayout | null;
  revision: number;
  suggestion?: boolean;
};
export function useShotSet(
  project: FilmProject,
  node: VersionNode,
  plans: ShotPlan[],
  planId: string,
  update: (p: FilmProject) => void,
) {
  const [draft, setDraft] = useState<Draft>();
  const [local, setLocal] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const attribution = useAppliedDrafts();
  const latest = useRef(draft);
  latest.current = draft;
  const camera = cameraInUseOf(project, node, planId);
  const cameraId = camera?.id;
  // A set edit belongs to the shot's place: the scene's own, or the one chosen in Where.
  const locationId = plans.find((plan) => plan.id === planId)?.locationId;
  const saved = useMemo(() => previsAt(node, locationId).previsBlocking, [node, locationId]);
  const effective = useMemo(() => shotLayout(project, node, plans, planId, cameraId), [project, node, plans, planId, cameraId]);
  const changes = camera?.changes;
  const preview = useMemo(() => (draft?.set ? withPlace(node, locationId, { previsBlocking: draft.layout }) : node), [node, draft, locationId]);
  // Size, lens and move are saved on their own and rewrite the framing under an open draft.
  const rebased = useMemo(
    () => (draft && !draft.set && draft.base && effective ? rebaseFraming(draft.layout, draft.base, effective) : undefined),
    [draft, effective],
  );
  const layout = useMemo(
    () => (draft?.set ? shotLayout(project, preview, plans, planId, cameraId) : (rebased ?? draft?.layout ?? effective)),
    [project, preview, draft, plans, planId, cameraId, effective, rebased],
  );
  const reach = useMemo(
    () => (draft?.set ? sceneChangeReach(project, node, preview).length : 0),
    [project, node, preview, draft],
  );
  const discard = () => {
    setDraft(undefined);
    setError('');
    attribution.clear();
  };
  const start = (next: PrevisLayout, set: boolean, suggestion = false) => {
    const base = (set ? saved : effective) ?? null;
    const value = withItemIds(next, base ?? undefined);
    // While a save is on its way, going back to what was stored before it is a change of its own.
    if (!suggestion && !saving && stableStringify(value) === stableStringify(base ?? { objects: [] })) return discard();
    setError('');
    setDraft({
      ...(draft?.set === set ? draft : { base, revision: project.revision ?? 0 }),
      set,
      layout: value,
      suggestion: suggestion || draft?.suggestion,
    });
  };
  const save = async () => {
    if (!draft) return false;
    setSaving(true);
    setError('');
    try {
      const appliedDrafts = attribution.list();
      const response = await apiFetch('/api/projects/' + project.id + '/nodes/' + node.id + (draft.set ? '/previs-blocking' : `/shots/${encodeURIComponent(planId)}/cameras/${cameraId ?? 'in-use'}/blocking`), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        // The server decides by `base`, so a refusal is about this edit only and the project is not in conflict.
        rebases: true,
        // Made when its turn comes: a camera saved just before may have changed the framing. The server compares `base`.
        prepare: () => {
          const now = latestProject(project.id) as FilmProject | undefined;
          const newest = now?.nodes[node.id];
          const stored = newest ? shotLayout(now, newest, now.nodes[newest.parentId ?? '']?.shotList, planId, cameraId) : effective;
          const carried = !draft.set && draft.base && stored ? rebaseFraming(draft.layout, draft.base, stored) : undefined;
          return {
            revision: knownRevision(project.id) ?? project.revision ?? 0,
            body: JSON.stringify({
              blocking: carried ?? draft.layout,
              revision: draft.revision,
              base: carried ? stored : draft.base,
              locationId: draft.set ? locationId : undefined,
              appliedDrafts: appliedDrafts.length ? appliedDrafts : undefined,
            }),
          };
        },
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Check the names and positions.');
      update(result.project);
      const newer = latest.current;
      if (newer && newer !== draft && newer.set === draft.set) {
        // Changed again while this was on its way: what is saved now is what the rest is made from.
        const previs = result.project.nodes[node.id];
        const stored = draft.set ? previsAt(previs, locationId).previsBlocking
          : shotLayout(result.project, previs, result.project.nodes[previs.parentId ?? '']?.shotList, planId, cameraId ?? cameraInUseOf(result.project, previs, planId)?.id);
        setDraft({ ...newer, base: stored ?? null, revision: result.project.revision ?? 0 });
      } else discard();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save positions.');
      return false;
    } finally {
      setSaving(false);
    }
  };
  useHudDraft(!!draft, save, {
    // The server compares `base`, so a newer project may arrive first.
    rebases: true,
    signature: stableStringify(draft),
    valid: !reach && !draft?.suggestion,
    reviewOnClose: true,
  });
  // In a 3D set positions are the set's own, so an edit never goes back to the stage the scene shares.
  const inSet = Boolean(camera?.stagedIn);
  const only = (o: PrevisObject) => inSet || local.includes(o.id!) || itemReach(o, changes) === 'shot';
  const change = (input: PrevisLayout, forceShot = false) => {
    const before = layout ?? { objects: [] };
    const next = withItemIds(updateGaze(before, input), before);
    const replacement = (o: PrevisObject) => next.objects.find((n) => n.id === o.id);
    // A gaze adjustment is a consequence of moving its target, not an edit to the watcher.
    const authored = (o: PrevisObject) => stableStringify(o.lookAt ? { ...o, facingDeg: undefined } : o);
    const old =
      before.objects.find((o) => !replacement(o)) ??
      before.objects.find((o) => replacement(o)?.name !== o.name) ??
      before.objects.find((o) => authored(o) !== authored(replacement(o)!));
    const added = next.objects.find((o) => !before.objects.some((n) => n.id === o.id));
    const target = added ?? old;
    const axisChanged = !target && stableStringify(next.axis) !== stableStringify(before.axis);
    const set = !forceShot && !inSet && (target ? !only(target) : axisChanged);
    if (draft && draft.set !== set) {
      setError('Finish the pending edit before changing another item.');
      return;
    }
    if (!set) return start(next, false);
    // Apply just the edited piece to the static set. Never copy the other performers' resolved poses.
    const stageNow = previsAt(preview, locationId).previsBlocking;
    let stage = withItemIds(stageNow ?? { objects: [] });
    if (added) {
      // Undo also restores references that removal had to clear.
      const prior = saved;
      if (draft?.set && !saving && prior?.objects.some((o) => o.id === added.id)) return discard();
      stage.objects.push(added);
    } else if (old) {
      const i = stage.objects.findIndex((o) => o.id === old.id);
      if (i < 0) return start(next, false);
      const replacement = next.objects.find((o) => o.id === old.id);
      if (!replacement || replacement.name !== old.name) stage = renameSubject(stage, i, replacement?.name);
      if (replacement) stage.objects[i] = replacement;
    } else stage.axis = next.axis;
    start(updateGaze(stageNow, stage), true);
  };
  const reset = (o: PrevisObject) => {
    setLocal(local.filter((id) => id !== o.id));
    const inherited = inheritedLayout(project, node, plans, planId, cameraId)?.objects.find((p) => p.id === o.id);
    if (!layout || !inherited) return;
    const renamed = renameSubject(layout, layout.objects.indexOf(o), inherited.name);
    start({ ...renamed, objects: renamed.objects.map((p) => (p.id === o.id ? inherited : p)) }, false);
  };
  return {
    draft,
    saving,
    error,
    save,
    discard,
    layout,
    effective,
    reach,
    change,
    only,
    reset,
    mark: (o: PrevisObject) => setLocal([...local, o.id!]),
    toShot: () => layout && start(layout, false),
    suggest: (value: PrevisLayout, set: boolean, id: string) => {
      attribution.set(id);
      start(value, set, true);
    },
  };
}
