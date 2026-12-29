import { useLayoutEffect, useMemo, useState } from 'react';
import { canonicalAspectRatio } from '../../../../../../server/src/domain/aspectRatio';
import { coverageStacks, validateCoverage, type ShotPlan } from '../../../../../../server/src/domain/storyboard';
import type { FilmProject, VersionNode } from '../../../../types';
import { ApiError, apiFetch, latestProject } from '../../../../services/api';
import { CamerasStay, withCameraMoves } from '../../../../services/cameraMoves';
import { projectSaveState } from '../../../../services/projectSaveState';
import { useAppliedDrafts } from '../../../../services/useSkillGeneration';
import { storyboardAspectRatio } from '../../../../utils/storyboardPreview';
import { mergePlans, normalizePlanPayload } from './mergePlans';

export type PlanGap = { index: number; previous?: ShotPlan; next?: ShotPlan; ratio: string };

export function useShotListDraft({
  project,
  scene,
  onUpdateProject,
  onSelectPlan,
}: {
  project: FilmProject;
  scene: VersionNode;
  onUpdateProject: (project: FilmProject) => void;
  onSelectPlan?: (planId: string) => void;
}) {
  const initialPlans = useMemo(() => scene.shotList ?? [], [scene.shotList]);
  const initialAspectRatio = useMemo(
    () => storyboardAspectRatio(scene.artifacts?.metadata?.aspectRatio, project.aspectRatio),
    [scene.artifacts?.metadata?.aspectRatio, project.aspectRatio],
  );

  const [plans, setPlans] = useState<ShotPlan[]>(initialPlans);
  const [aspectRatio, setAspectRatio] = useState<string>(initialAspectRatio);
  const [sketchSelections, setSketchSelections] = useState<Record<string, string>>({});
  const [isSaving, setIsSaving] = useState(false);
  const [saveIssue, setSaveIssue] = useState<{ message: string; conflict?: boolean }>();
  const [justApplied, setJustApplied] = useState(false);
  const drafts = useAppliedDrafts();

  /** The server's plans this draft started from. Not the latest ones until they are merged in. */
  const [base, setBase] = useState<{ sceneId: string; plans: ShotPlan[]; aspectRatio: string }>(
    { sceneId: scene.id, plans: initialPlans, aspectRatio: initialAspectRatio },
  );
  /** Both sides changed the same thing: `from` is what they both started with. */
  const [conflict, setConflict] = useState<{ from: ShotPlan[] }>();

  const isPlansDirty = useMemo(
    () =>
      JSON.stringify(plans.map(normalizePlanPayload)) !== JSON.stringify(base.plans.map(normalizePlanPayload)) ||
      aspectRatio !== base.aspectRatio,
    [aspectRatio, base, plans],
  );

  const isDirty = isPlansDirty || Object.keys(sketchSelections).length > 0;

  /** A sketch picked here and not saved yet stays picked, while its plan and take exist. */
  const applySketchChoices = (next: ShotPlan[]) => {
    const kept = Object.entries(sketchSelections).filter(([planId, takeId]) =>
      next.some((plan) => plan.id === planId && plan.frameTakes?.some((take) => take.id === takeId)));
    if (kept.length !== Object.keys(sketchSelections).length) setSketchSelections(Object.fromEntries(kept));
    const choices = new Map(kept);
    setPlans(next.map((plan) => {
      const take = plan.frameTakes?.find((item) => item.id === choices.get(plan.id));
      return take ? { ...plan, frame: take } : plan;
    }));
  };

  const savedPlansKey = useMemo(() => JSON.stringify(scene.shotList ?? []), [scene.shotList]);
  // Before paint, so autosave never sees new server plans that are not in the draft yet.
  useLayoutEffect(() => {
    const saved = scene.shotList ?? [];
    if (base.sceneId !== scene.id) {
      setPlans(saved);
      setAspectRatio(initialAspectRatio);
      setSketchSelections({});
      setConflict(undefined);
      setSaveIssue(undefined);
    } else {
      if (JSON.stringify(saved) !== JSON.stringify(base.plans)) {
        const result = mergePlans(base.plans, plans, saved);
        applySketchChoices(result.plans);
        if (result.conflicts.length) {
          setConflict({ from: conflict?.from ?? base.plans });
          setSaveIssue({ message: 'These shots were also changed elsewhere.', conflict: true });
        }
      }
      if (aspectRatio === base.aspectRatio) setAspectRatio(initialAspectRatio);
    }
    setBase({ sceneId: scene.id, plans: saved, aspectRatio: initialAspectRatio });
  }, [savedPlansKey, scene.id, initialAspectRatio]);

  const keepMine = () => {
    setConflict(undefined);
    setSaveIssue(undefined);
  };

  /** Only what both sides changed goes to the saved version; other edits here stay. */
  const useSavedVersion = () => {
    if (conflict) applySketchChoices(mergePlans(conflict.from, plans, scene.shotList ?? [], 'incoming').plans);
    keepMine();
  };

  const saveShotList = async (override?: { shotList?: ShotPlan[]; appliedDrafts?: string[] }): Promise<boolean> => {
    if (conflict) return false;
    setSaveIssue(undefined);
    setIsSaving(true);
    const saveState = projectSaveState(project.id);
    const lockedBefore = saveState.getSnapshot().status === 'conflict';
    let merged = false;
    try {
      const appliedDrafts = override?.appliedDrafts ?? drafts.list();
      const nextShotList = (override?.shotList ?? plans).map(normalizePlanPayload);
      const ratioChanged = aspectRatio !== initialAspectRatio;
      const response = await withCameraMoves((moveCameras) => apiFetch(`/api/projects/${encodeURIComponent(project.id)}/nodes/${encodeURIComponent(scene.id)}`, {
        method: 'PATCH',
        errorToast: false,
        headers: { 'Content-Type': 'application/json' },
        prepare: () => {
          // A cast change saved just before this one is not in the draft yet, and must not be undone by it.
          const newest = latestProject(project.id);
          const now = newest && (newest.revision ?? 0) >= (project.revision ?? 0) ? newest : project;
          const saved = now.nodes[scene.id];
          const result = mergePlans(base.plans, nextShotList, saved?.shotList ?? base.plans);
          const artifacts = (saved ?? scene).artifacts;
          return {
            // Where both changed the same thing, the older revision makes the server refuse, and the user is asked.
            revision: (result.conflicts.length ? project : now).revision ?? 0,
            body: JSON.stringify({
              shotList: result.plans.map(normalizePlanPayload),
              ...(Object.keys(sketchSelections).length > 0 ? { sketchSelections } : {}),
              ...(ratioChanged
                ? {
                    artifacts: {
                      ...artifacts,
                      metadata: {
                        ...(artifacts?.metadata || {}),
                        aspectRatio: canonicalAspectRatio(aspectRatio) ?? aspectRatio,
                      },
                    },
                  }
                : {}),
              ...(appliedDrafts.length ? { appliedDrafts } : {}),
              ...(moveCameras ? { moveCameras } : {}),
            }),
          };
        },
      }));
      const result = await response.json();
      if (!response.ok || !result.project) {
        setSaveIssue({ message: result.error || 'The service did not confirm the save.' });
        return false;
      }
      drafts.clear();
      if (override?.shotList) setPlans(result.project.nodes[scene.id].shotList);
      // What was sent is now the common ground: edits typed meanwhile are still ours, not a conflict.
      setBase({ sceneId: scene.id, plans: nextShotList, aspectRatio });
      onUpdateProject(result.project);
      setSketchSelections(current => Object.fromEntries(
        Object.entries(current).filter(([id, take]) => sketchSelections[id] !== take),
      ));
      setJustApplied(true);
      setTimeout(() => setJustApplied(false), 2000);
      return true;
    } catch (err) {
      if (err instanceof CamerasStay) {
        // Every angle of a shot is at the same place, also one without a camera.
        const places = new Map(base.plans.map((plan) => [plan.id, plan.locationId]));
        setPlans((items) => items.map((plan) => places.has(plan.id) ? { ...plan, locationId: places.get(plan.id) } : plan));
        return false;
      }
      const outdated = err instanceof ApiError && err.status === 409;
      if (outdated) {
        try {
          const fresh = await apiFetch(`/api/projects/${encodeURIComponent(project.id)}`, { errorToast: false });
          if (fresh.ok) {
            const freshProject = await fresh.json();
            if (freshProject?.id && freshProject?.nodes) {
              // This draft merges the latest version by itself. Other open drafts cannot: then the project stays locked.
              if (!lockedBefore && saveState.getSnapshot().dirty <= 1) {
                saveState.clearFailure();
                merged = true;
              }
              onUpdateProject(freshProject);
            }
          }
        } catch {
          // Non-fatal: conflict banner still informs the user
        }
      }
      if (!merged) setSaveIssue({
        message: err instanceof Error ? err.message : 'The service did not confirm the save.',
        conflict: outdated,
      });
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  const cancelShotList = () => {
    keepMine();
    drafts.clear();
    setPlans(scene.shotList ?? []);
    setSketchSelections({});
    setAspectRatio(initialAspectRatio);
  };

  const patchPlan = (id: string, changes: Partial<ShotPlan>) => {
    setPlans((items) => items.map((item) => (item.id === id ? { ...item, ...changes } : item)));
  };

  const movePlan = (index: number, direction: -1 | 1) => {
    setPlans((items) => {
      const moved = items[index];
      const updated = coverageStacks(items);
      const from = updated.findIndex((stack) => stack.includes(moved));
      const target = from + direction;
      if (from < 0 || !updated[target]) return items;
      [updated[from], updated[target]] = [updated[target], updated[from]];
      return updated.flat();
    });
  };

  const duplicatePlan = (index: number) => {
    const source = plans[index];
    if (!source) return;
    const copy: ShotPlan = {
      ...source,
      coverageGroupId: undefined,
      coverageDefault: undefined,
      id: `pnl-${Date.now()}`,
      label: `${source.label || `Plan ${String(index + 1).padStart(2, '0')}`} (Copy)`,
      frame: undefined,
      frameTakes: undefined,
      frameError: undefined,
    };
    setPlans((items) => {
      const next = [...items];
      next.splice(index + 1, 0, copy);
      return next;
    });
    onSelectPlan?.(copy.id);
  };

  const removePlan = (id: string) => {
    if (plans.length <= 1) return;
    const index = plans.findIndex((item) => item.id === id);
    const neighbor = plans[index + 1] ?? plans[index - 1];
    if (neighbor) onSelectPlan?.(neighbor.id);
    setPlans((items) => validateCoverage(items.filter((item) => item.id !== id), items));
    setSketchSelections((previous) =>
      Object.fromEntries(Object.entries(previous).filter(([planId]) => planId !== id)),
    );
  };

  const insertPlan = (gap: PlanGap, plan: ShotPlan) => {
    setPlans((items) => {
      const next = items.findIndex(({ id }) => id === gap.next?.id);
      const previous = items.findIndex(({ id }) => id === gap.previous?.id);
      const index = next >= 0 ? next : previous >= 0 ? previous + 1 : Math.min(gap.index, items.length);
      return [...items.slice(0, index), plan, ...items.slice(index)];
    });
    onSelectPlan?.(plan.id);
  };

  const addPlan = (gap: PlanGap) => {
    // Camera lens and move belong to Previs; a new row starts with only what the shot list names.
    const newPlan: ShotPlan = {
      id: crypto.randomUUID(),
      aspectRatio: gap.ratio === aspectRatio ? undefined : gap.ratio,
      label: 'Shot',
      action: '',
      shotType: 'MS',
      notes: '',
      duration: 3.5,
    };
    insertPlan(gap, newPlan);
  };

  const selectSketchTake = (planId: string, takeId: string) => {
    const plan = plans.find((item) => item.id === planId);
    const take = plan?.frameTakes?.find((item) => item.id === takeId);
    if (!take) return;
    setSketchSelections((previous) => {
      const next = { ...previous };
      const saved = scene.shotList?.find((entry) => entry.id === planId);
      if (saved?.frame?.id === take.id) delete next[planId];
      else next[planId] = take.id;
      return next;
    });
    patchPlan(planId, { frame: take });
  };

  return {
    plans,
    setPlans,
    aspectRatio,
    setAspectRatio,
    sketchSelections,
    isDirty,
    isSaving,
    saveIssue,
    setSaveIssue,
    hasConflict: Boolean(conflict),
    useSavedVersion,
    keepMine,
    justApplied,
    drafts,
    saveShotList,
    cancelShotList,
    patchPlan,
    movePlan,
    duplicatePlan,
    removePlan,
    insertPlan,
    addPlan,
    selectSketchTake,
  };
}
