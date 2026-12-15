import { useEffect, useMemo, useRef, useState } from 'react';
import { canonicalAspectRatio } from '../../../../../../server/src/domain/aspectRatio';
import { coverageStacks, validateCoverage, type ShotPlan } from '../../../../../../server/src/domain/storyboard';
import type { FilmProject, VersionNode } from '../../../../types';
import { ApiError, apiFetch } from '../../../../services/api';
import { useAppliedDrafts } from '../../../../services/useSkillGeneration';
import { storyboardAspectRatio } from '../../../../utils/storyboardPreview';

export type PlanGap = { index: number; previous?: ShotPlan; next?: ShotPlan; ratio: string };

export function normalizePlanPayload(plan: ShotPlan): ShotPlan {
  const next: ShotPlan = {
    id: plan.id,
    action: plan.action ?? '',
    notes: plan.notes ?? '',
  };
  if (plan.coverageGroupId) next.coverageGroupId = plan.coverageGroupId;
  if (plan.coverage) next.coverage = plan.coverage;
  if (plan.coverageDefault) next.coverageDefault = true;
  if (plan.aspectRatio) next.aspectRatio = plan.aspectRatio;
  if (plan.label?.trim()) next.label = plan.label.trim();
  if (plan.viewpoint) next.viewpoint = plan.viewpoint;
  if (plan.viewpointSubject?.trim()) next.viewpointSubject = plan.viewpointSubject.trim();
  if (plan.shotSize?.trim()) next.shotSize = plan.shotSize.trim();
  if (plan.lens?.trim()) next.lens = plan.lens.trim();
  if (plan.movement?.trim()) next.movement = plan.movement.trim();
  if (plan.transition?.trim()) next.transition = plan.transition.trim();
  if (plan.endFrame) next.endFrame = plan.endFrame;
  if (plan.beatIds) next.beatIds = plan.beatIds;
  if (plan.continuityBreaks?.length) next.continuityBreaks = plan.continuityBreaks;
  if (plan.lookTarget?.trim()) next.lookTarget = plan.lookTarget.trim();
  if (plan.travel?.trim()) next.travel = plan.travel.trim();
  if (plan.look?.trim()) next.look = plan.look.trim();
  if (typeof plan.duration === 'number' && plan.duration > 0) next.duration = plan.duration;
  if (plan.reference?.trim()) next.reference = plan.reference.trim();
  if (plan.referenceAssetId?.trim()) next.referenceAssetId = plan.referenceAssetId.trim();
  if (plan.referenceVariantId?.trim()) next.referenceVariantId = plan.referenceVariantId.trim();
  if (plan.subjectAssetIds && plan.subjectAssetIds.length > 0) {
    next.subjectAssetIds = Array.from(new Set(plan.subjectAssetIds));
  }
  return next;
}

export function useShotListDraft({
  project,
  scene,
  onUpdateProject,
  singleJobsRunning,
  onSelectPlan,
}: {
  project: FilmProject;
  scene: VersionNode;
  onUpdateProject: (project: FilmProject) => void;
  singleJobsRunning: boolean;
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

  const isPlansDirty = useMemo(() => {
    const normalizedCurrent = plans.map(normalizePlanPayload);
    const normalizedSaved = (scene.shotList ?? []).map(normalizePlanPayload);
    return (
      JSON.stringify(normalizedCurrent) !== JSON.stringify(normalizedSaved) ||
      aspectRatio !== initialAspectRatio
    );
  }, [aspectRatio, initialAspectRatio, plans, scene.shotList]);

  const isDirty = isPlansDirty || Object.keys(sketchSelections).length > 0;
  const dirtyRef = useRef(isDirty);
  dirtyRef.current = isDirty;

  const savedPlansKey = useMemo(() => JSON.stringify(scene.shotList ?? []), [scene.shotList]);
  useEffect(() => {
    if (!dirtyRef.current) {
      setPlans(scene.shotList ?? []);
      return;
    }
    const savedMap = new Map(scene.shotList?.map((plan) => [plan.id, plan]));
    setPlans((items) =>
      items.map((plan) => {
        const saved = savedMap.get(plan.id);
        if (!saved) return plan;
        return {
          ...plan,
          frame: sketchSelections[plan.id] ? plan.frame : saved.frame,
          frameTakes: saved.frameTakes,
          frameError: saved.frameError,
          linkedPrevisId: saved.linkedPrevisId,
          linkedShotId: saved.linkedShotId,
        };
      }),
    );
  }, [savedPlansKey]);

  const saveShotList = async (override?: { shotList?: ShotPlan[]; appliedDrafts?: string[] }): Promise<boolean> => {
    if (singleJobsRunning) {
      setSaveIssue({ message: 'Wait for frame generation to finish, then try Apply again.' });
      return false;
    }
    setSaveIssue(undefined);
    setIsSaving(true);
    try {
      const appliedDrafts = override?.appliedDrafts ?? drafts.list();
      const nextShotList = (override?.shotList ?? plans).map(normalizePlanPayload);
      const ratioChanged = aspectRatio !== initialAspectRatio;
      const response = await apiFetch(`/api/projects/${encodeURIComponent(project.id)}/nodes/${encodeURIComponent(scene.id)}`, {
        method: 'PATCH',
        errorToast: false,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          shotList: nextShotList,
          ...(Object.keys(sketchSelections).length > 0 ? { sketchSelections } : {}),
          ...(ratioChanged
            ? {
                artifacts: {
                  ...scene.artifacts,
                  metadata: {
                    ...(scene.artifacts?.metadata || {}),
                    aspectRatio: canonicalAspectRatio(aspectRatio) ?? aspectRatio,
                  },
                },
              }
            : {}),
          ...(appliedDrafts.length ? { appliedDrafts } : {}),
        }),
      });
      const result = await response.json();
      if (!response.ok || !result.project) {
        setSaveIssue({ message: result.error || 'The service did not confirm the save.' });
        return false;
      }
      drafts.clear();
      onUpdateProject(result.project);
      setSketchSelections({});
      setJustApplied(true);
      setTimeout(() => setJustApplied(false), 2000);
      return true;
    } catch (err) {
      const conflict = err instanceof ApiError && err.status === 409;
      if (conflict) {
        try {
          const fresh = await apiFetch(`/api/projects/${encodeURIComponent(project.id)}`, { errorToast: false });
          if (fresh.ok) {
            const freshProject = await fresh.json();
            if (freshProject?.id && freshProject?.nodes) onUpdateProject(freshProject);
          }
        } catch {
          // Non-fatal: conflict banner still informs the user
        }
      }
      setSaveIssue({
        message: err instanceof Error ? err.message : 'The service did not confirm the save.',
        conflict,
      });
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  const cancelShotList = () => {
    setSaveIssue(undefined);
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
      linkedPrevisId: undefined,
      linkedShotId: undefined,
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
    const nextIdx = plans.length + 1;
    const newPlan: ShotPlan = {
      id: crypto.randomUUID(),
      aspectRatio: gap.ratio === aspectRatio ? undefined : gap.ratio,
      label: `Plan ${String(nextIdx).padStart(2, '0')}`,
      action: '',
      shotSize: 'MS',
      lens: '35mm',
      movement: 'Push-In',
      transition: 'Cut',
      look: '',
      notes: '',
      duration: 3.5,
      reference: '',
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
