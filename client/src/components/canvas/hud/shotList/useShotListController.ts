import { useEffect, useMemo, useRef, useState } from 'react';
import { effectiveDirection, describeStagingDirection, filmCameraApproach } from '../../../../../../server/src/domain/direction';
import { compileScriptAction, compileScriptDialogue, type ScreenplayScene } from '../../../../../../server/src/domain/screenplay';
import { coverageStacks, inCut, isStoryboardFrameStale, type ShotPlan, type StoryboardFrameStyle } from '../../../../../../server/src/domain/storyboard';
import { computeStyleHash } from '../../../../../../server/src/domain/styleTreatment';
import { selectedPanelPrevis } from '../../../../../../server/src/domain/variantFamilies';
import type { FilmProject, NodeDirection, VersionNode } from '../../../../types';
import { apiFetch } from '../../../../services/api';
import { createPanelPrevis } from '../../../../services/createPanelPrevis';
import { previsAllPanels, resumePrevisBatch, type PrevisBatchProgress } from '../../../../services/previsAllPanels';
import { toast } from '../../../../services/toastService';
import { useSkillGeneration } from '../../../../services/useSkillGeneration';
import { resolveClientNodeAssets } from '../../../../utils/resolveClientAssets';
import { parseImageModelId, textModelEngine, useAiAction } from '../../../ai/useAiAction';
import { useShotStatuses } from './PlanChips';
import { normalizePlanPayload, useShotListDraft, type PlanGap } from './useShotListDraft';

interface PanelFrameJobState {
  jobId: string;
  status: 'queued' | 'running' | 'complete' | 'failed';
  error?: string;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function useShotListController({
  project,
  scene,
  parentScript,
  linkedScriptScene,
  productionSceneName,
  targetDurationSec,
  directionDraft,
  isDirectionDirty,
  focusPlanId,
  onUpdateProject,
  onFocusNode,
  onOpenShotsTab,
}: {
  project: FilmProject;
  scene: VersionNode;
  parentScript?: VersionNode;
  linkedScriptScene?: ScreenplayScene;
  productionSceneName?: string;
  targetDurationSec: number;
  directionDraft: NodeDirection;
  isDirectionDirty: boolean;
  focusPlanId?: string;
  onUpdateProject: (project: FilmProject) => void;
  onFocusNode?: (nodeId: string, tab?: string) => void;
  onOpenShotsTab: () => void;
}) {
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(
    () => focusPlanId ?? (scene.shotList ?? []).find(inCut)?.id ?? scene.shotList?.[0]?.id ?? null,
  );
  const [expandedGroup, setExpandedGroup] = useState<string | undefined>(
    () => (scene.shotList ?? []).find((p) => p.id === focusPlanId)?.coverageGroupId,
  );
  const [panelJobs, setPanelJobs] = useState<Record<string, PanelFrameJobState>>({});
  const [staleFrames, setStaleFrames] = useState<Record<string, string>>({});
  const [failedFrameUrls, setFailedFrameUrls] = useState<Set<string>>(() => new Set());
  const [spawningPlanId, setSpawningPlanId] = useState<string | null>(null);
  const [spawningShotPlanId, setSpawningShotPlanId] = useState<string | null>(null);
  const [previsBatch, setPrevisBatch] = useState<Record<string, PrevisBatchProgress> | null>(null);

  const [plannerAction, setPlannerAction] = useState<'insert' | 'refine' | 'breakdown'>('breakdown');
  const [plannerInstruction, setPlannerInstruction] = useState<string>();
  const [plannerGap, setPlannerGap] = useState<PlanGap>();
  const [coverageTarget, setCoverageTarget] = useState<string>();
  const [plannerIssueDismissed, setPlannerIssueDismissed] = useState(false);
  const [draftPrompt, setDraftPrompt] = useState('');
  const [refinePrompt, setRefinePrompt] = useState('');
  const [proposal, setProposal] = useState<{ panels: ShotPlan[]; draftId?: string }>();
  const [suggestion, setSuggestion] = useState<{ source: ShotPlan; angles: ShotPlan[]; draftId?: string }>();

  const thumbnailStripRef = useRef<HTMLDivElement>(null);
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  const revealThumbnail = (planId: string) =>
    requestAnimationFrame(() => {
      thumbnailStripRef.current
        ?.querySelector<HTMLElement>(`[data-panel-id="${CSS.escape(planId)}"]`)
        ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });

  const selectPlan = (planId: string) => {
    setSelectedPlanId(planId);
    revealThumbnail(planId);
  };

  const singleJobsRunning = Object.values(panelJobs).some(
    (job) => job.status === 'queued' || job.status === 'running',
  );

  const draft = useShotListDraft({
    project,
    scene,
    onUpdateProject,
    singleJobsRunning,
    onSelectPlan: selectPlan,
  });

  const breakdownAction = useAiAction(project, 'shotList.breakdown', onUpdateProject);
  const refineAction = useAiAction(project, 'shotList.refine', onUpdateProject);
  const sketchAction = useAiAction(project, 'sketch.generate', onUpdateProject);
  const [sketchStyles, setSketchStyles] = useState<Record<string, StoryboardFrameStyle>>({});
  const sketchStyleFor = (plan: Pick<ShotPlan, 'id' | 'frame'>): StoryboardFrameStyle =>
    sketchStyles[plan.id] ?? plan.frame?.style ?? 'storyboard_sketch';
  const setSketchStyle = (planId: string, style: StoryboardFrameStyle) =>
    setSketchStyles((previous) => ({ ...previous, [planId]: style }));
  const generation = useSkillGeneration(
    textModelEngine((plannerAction === 'refine' ? refineAction : breakdownAction).model?.id) ?? 'antigravity-cli',
    'script',
  );
  const shotStatuses = useShotStatuses(project, scene);

  const stacks = useMemo(() => coverageStacks(draft.plans), [draft.plans]);
  const cutPlans = useMemo(() => stacks.map((stack) => stack[0]), [stacks]);
  const selectedIndex = draft.plans.indexOf(
    draft.plans.find((plan) => plan.id === selectedPlanId) ?? cutPlans[0],
  );
  const selectedPlan = draft.plans[selectedIndex];

  useEffect(() => {
    if (!focusPlanId || !(scene.shotList ?? []).some((panel) => panel.id === focusPlanId)) return;
    onOpenShotsTab();
    setSelectedPlanId(focusPlanId);
    setExpandedGroup((scene.shotList ?? []).find((panel) => panel.id === focusPlanId)?.coverageGroupId);
    const frame = revealThumbnail(focusPlanId);
    return () => cancelAnimationFrame(frame);
  }, [focusPlanId, scene.id]);

  useEffect(() => {
    const controller = new AbortController();
    void apiFetch(
      `/api/projects/${encodeURIComponent(project.id)}/nodes/${encodeURIComponent(scene.id)}/plan-frame-status?${new URLSearchParams({ aspectRatio: draft.aspectRatio })}`,
      { signal: controller.signal, errorToast: false },
    )
      .then(async (response) => {
        if (!response.ok) return;
        const data = await response.json();
        if (!controller.signal.aborted) setStaleFrames(data.staleFrames ?? {});
      })
      .catch(() => {});
    return () => controller.abort();
  }, [project.id, project.revision, scene.id, draft.aspectRatio]);

  const showPanelIssue = (planId: string, error: string) =>
    setPanelJobs((previous) => ({
      ...previous,
      [planId]: { jobId: previous[planId]?.jobId ?? '', status: 'failed', error },
    }));

  useEffect(() => {
    const controller = new AbortController();
    void resumePrevisBatch(project.id, scene.id, {
      signal: controller.signal,
      onProject: onUpdateProject,
      onProgress: (progress) => {
        setPrevisBatch((previous) => ({ ...(previous ?? {}), [progress.planId]: progress }));
        if (progress.status === 'failed') showPanelIssue(progress.planId, progress.error ?? 'Could not prepare Previs.');
      },
    }).catch(() => {});
    return () => controller.abort();
  }, [project.id, scene.id]);

  const styleHash = useMemo(() => computeStyleHash(project.styleTokens), [project.styleTokens]);
  const frameIsOutdated = (plan: ShotPlan) =>
    Boolean(plan.frame && staleFrames[plan.id] === plan.frame.id) ||
    isStoryboardFrameStale(plan, { aspectRatio: plan.aspectRatio ?? draft.aspectRatio, styleHash });

  const previsFor = (plan: ShotPlan) =>
    selectedPanelPrevis(
      project.nodes,
      plan,
      project.variantChoices?.[project.activeWorkingCutId ?? project.activeScriptId ?? 'project'],
    );

  const pollPanelFrameJob = async (planId: string, jobId: string): Promise<'complete' | 'failed' | undefined> => {
    for (let attempt = 0; attempt < 240; attempt += 1) {
      await sleep(attempt === 0 ? 300 : 1200);
      if (!aliveRef.current) return;
      let data;
      try {
        const response = await apiFetch(
          `/api/projects/${encodeURIComponent(project.id)}/nodes/${encodeURIComponent(scene.id)}/plan-jobs/${encodeURIComponent(jobId)}`,
          { errorToast: false, signal: AbortSignal.timeout(15_000) },
        );
        data = await response.json();
        if (!data.job?.status) throw new Error('Could not check frame generation.');
      } catch (error) {
        if (!aliveRef.current) return;
        const message = error instanceof Error ? error.message : 'Could not check frame generation.';
        setPanelJobs((previous) => ({ ...previous, [planId]: { jobId, status: 'failed', error: message } }));
        return 'failed';
      }
      if (!aliveRef.current) return;
      const job = data.job;
      setPanelJobs((previous) => ({
        ...previous,
        [planId]: {
          jobId,
          status: job.status,
          error: job.error || (job.status === 'failed' ? 'Frame generation failed.' : undefined),
        },
      }));
      if (job.status === 'complete') {
        if (data.project) onUpdateProject(data.project);
        setPanelJobs((previous) => {
          const next = { ...previous };
          delete next[planId];
          return next;
        });
        return 'complete';
      }
      if (job.status === 'failed' || job.status === 'cancelled') {
        if (data.project) onUpdateProject(data.project);
        return 'failed';
      }
    }
    setPanelJobs((previous) => ({
      ...previous,
      [planId]: { jobId, status: 'failed', error: 'Generation timed out.' },
    }));
    return 'failed';
  };

  const handleGenerateFrame = async (plan: ShotPlan): Promise<'complete' | 'failed' | undefined> => {
    if (!sketchAction.ready) {
      toast.error(sketchAction.unavailableReason || 'Choose a model first.');
      return;
    }
    const parsed = parseImageModelId(sketchAction.model?.id);
    if (!parsed) return;
    const style = sketchStyleFor(plan);
    if (isDirectionDirty) {
      showPanelIssue(plan.id, 'Apply Direction changes before drawing a sketch.');
      return;
    }
    const existingJob = panelJobs[plan.id];
    if (existingJob && (existingJob.status === 'queued' || existingJob.status === 'running')) return;
    if (!(scene.shotList ?? []).some((saved) => saved.id === plan.id)) {
      showPanelIssue(plan.id, 'Apply this plan before drawing a sketch.');
      return;
    }
    const savedInput = normalizePlanPayload(plan);
    const planSnapshot = {
      label: savedInput.label ?? null,
      action: savedInput.action,
      viewpoint: savedInput.viewpoint ?? null,
      viewpointSubject: savedInput.viewpointSubject ?? null,
      shotSize: savedInput.shotSize ?? null,
      lens: savedInput.lens ?? null,
      movement: savedInput.movement ?? null,
      travel: savedInput.travel ?? null,
      lookTarget: savedInput.lookTarget ?? null,
      look: savedInput.look ?? null,
      notes: savedInput.notes,
      duration: savedInput.duration,
      reference: savedInput.reference ?? null,
      referenceAssetId: savedInput.referenceAssetId ?? null,
      referenceVariantId: savedInput.referenceVariantId ?? null,
      subjectAssetIds: savedInput.subjectAssetIds ?? null,
    };
    try {
      const response = await apiFetch(
        `/api/projects/${encodeURIComponent(project.id)}/nodes/${encodeURIComponent(scene.id)}/plans/${encodeURIComponent(plan.id)}/frames`,
        {
          method: 'POST',
          errorToast: false,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            providerId: parsed.providerId,
            modelId: parsed.modelId,
            workflowId: parsed.workflowId,
            requestId: crypto.randomUUID(),
            style,
            aspectRatio: plan.aspectRatio ?? draft.aspectRatio,
            planSnapshot,
          }),
        },
      );
      const data: any = await response.json().catch(() => ({}));
      if (!response.ok || !data.job) {
        showPanelIssue(plan.id, data.error || 'Could not start sketch generation.');
        return;
      }
      setPanelJobs((previous) => ({ ...previous, [plan.id]: { jobId: data.job.id, status: 'queued' } }));
      return pollPanelFrameJob(plan.id, data.job.id);
    } catch (error) {
      showPanelIssue(plan.id, error instanceof Error ? error.message : 'Could not start sketch generation.');
    }
  };

  const handleImportFrame = async (plan: ShotPlan, file: File) => {
    if (!scene.shotList?.some((saved) => saved.id === plan.id)) {
      showPanelIssue(plan.id, 'Apply this plan before importing a frame.');
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      showPanelIssue(plan.id, 'Frame image must be under 12 MB.');
      return;
    }
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ''));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      });
      const response = await apiFetch(
        `/api/projects/${encodeURIComponent(project.id)}/nodes/${encodeURIComponent(scene.id)}/plans/${encodeURIComponent(plan.id)}/import`,
        {
          method: 'POST',
          errorToast: false,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ base64 }),
        },
      );
      const data: any = await response.json().catch(() => ({}));
      if (!response.ok || !data.frame) {
        showPanelIssue(plan.id, data.error || 'Could not import frame.');
        return;
      }
      if (data.project) onUpdateProject(data.project);
      setPanelJobs((previous) => {
        const next = { ...previous };
        delete next[plan.id];
        return next;
      });
    } catch (error) {
      showPanelIssue(plan.id, error instanceof Error ? error.message : 'Could not import frame.');
    }
  };

  const handleCreatePrevis = async (plan: ShotPlan) => {
    const existing = previsFor(plan);
    if (existing) {
      onFocusNode?.(existing.id);
      return;
    }
    if (draft.isDirty || !scene.shotList?.some((saved) => saved.id === plan.id)) {
      showPanelIssue(plan.id, 'Apply shot list changes before creating Previs.');
      return;
    }
    setSpawningPlanId(plan.id);
    setPanelJobs((previous) => {
      const next = { ...previous };
      if (next[plan.id]?.status === 'failed') delete next[plan.id];
      return next;
    });
    try {
      const result = await createPanelPrevis(project, scene, plan, undefined, draft.aspectRatio);
      if (result.project) onUpdateProject(result.project);
      onFocusNode?.(result.node.id);
    } catch (err) {
      showPanelIssue(plan.id, err instanceof Error ? err.message : 'Could not create Previs for this plan.');
    } finally {
      setSpawningPlanId(null);
    }
  };

  const handleOpenOrCreateShot = async (plan: ShotPlan) => {
    if (plan.linkedShotId) {
      onFocusNode?.(plan.linkedShotId, 'frames');
      return;
    }
    if (draft.isDirty || !scene.shotList?.some((saved) => saved.id === plan.id)) {
      showPanelIssue(plan.id, 'Apply shot list changes before creating a Shot.');
      return;
    }
    setSpawningShotPlanId(plan.id);
    setPanelJobs((previous) => {
      const next = { ...previous };
      if (next[plan.id]?.status === 'failed') delete next[plan.id];
      return next;
    });
    try {
      const response = await apiFetch(`/api/projects/${encodeURIComponent(project.id)}/nodes`, {
        method: 'POST',
        errorToast: false,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stage: 'shot',
          parentId: scene.id,
          planId: plan.id,
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.node) {
        throw new Error(result.error || 'Could not create Shot for this plan.');
      }
      if (result.project) onUpdateProject(result.project);
      onFocusNode?.(result.node.id, 'frames');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not create Shot for this plan.';
      toast.error(message);
      showPanelIssue(plan.id, message);
    } finally {
      setSpawningShotPlanId(null);
    }
  };

  const handlePrevisAll = async () => {
    if (draft.isDirty) {
      if (selectedPlan) showPanelIssue(selectedPlan.id, 'Apply shot list changes before creating Previs.');
      return;
    }
    setPrevisBatch({});
    try {
      await previsAllPanels(project, scene, {
        aspectRatio: draft.aspectRatio,
        previsFor: (current, plan) =>
          selectedPanelPrevis(
            current.nodes,
            plan,
            current.variantChoices?.[current.activeWorkingCutId ?? current.activeScriptId ?? 'project'],
          ),
        onProject: onUpdateProject,
        onProgress: (progress) => {
          setPrevisBatch((previous) => ({ ...previous, [progress.planId]: progress }));
          if (progress.status === 'failed') showPanelIssue(progress.planId, progress.error ?? 'Could not prepare Previs.');
        },
      });
    } finally {
      setPrevisBatch((previous) => (previous && Object.keys(previous).length ? previous : null));
    }
  };

  const runPlanner = async (
    action: 'insert' | 'refine' | 'breakdown',
    instruction?: string,
    gap?: PlanGap,
    coveragePlanId?: string,
  ) => {
    const modelAction = action === 'refine' ? refineAction : breakdownAction;
    const engine = textModelEngine(modelAction.model?.id);
    if (!modelAction.ready || !engine) {
      toast.error(modelAction.unavailableReason || 'Choose a model first.');
      return;
    }
    if (generation.running || draft.isSaving || (action === 'breakdown' && draft.plans.length > 0)) {
      return;
    }
    setCoverageTarget(coveragePlanId);
    setPlannerAction(action);
    setPlannerInstruction(instruction);
    setPlannerGap(gap);
    setPlannerIssueDismissed(false);

    const sceneArtifacts = scene.artifacts;
    const sceneEnv = sceneArtifacts?.environment
      ? {
          locationLook: String(sceneArtifacts.environment.locationLook ?? ''),
          timeAndWeather: String(sceneArtifacts.environment.timeAndWeather ?? ''),
          lightingSetup: String(sceneArtifacts.environment.lightingSetup ?? ''),
        }
      : undefined;
    const sceneBlocking = sceneArtifacts?.blocking
      ? {
          spatialLayout: String(sceneArtifacts.blocking.spatialLayout ?? ''),
          directionNote: String(sceneArtifacts.blocking.directionNote ?? ''),
        }
      : undefined;
    const sceneContinuity = sceneArtifacts?.continuity
      ? {
          enteringState: String(sceneArtifacts.continuity.enteringState ?? ''),
          exitingState: String(sceneArtifacts.continuity.exitingState ?? ''),
        }
      : undefined;
    const cameraApproach = filmCameraApproach(project);
    const dirSummary = [
      describeStagingDirection(effectiveDirection(project, { ...scene, direction: directionDraft })),
      cameraApproach && `Film camera approach: ${cameraApproach}`,
    ]
      .filter(Boolean)
      .join(' · ')
      .slice(0, 2000);

    const boundAssetsSummary = resolveClientNodeAssets(project, scene.id).active.map(({ asset, variant }) => ({
      name: asset.name.slice(0, 120),
      category: asset.category,
      role: [asset.coreDescription, variant?.promptDelta].filter(Boolean).join(' · ').slice(0, 240),
    }));

    const outcome = await generation.run<{
      result: { panels: ShotPlan[] };
      draftId?: string;
    }>({
      projectId: project.id,
      skillId: 'shotListPlanner',
      targetNodeId: scene.id,
      autoAttach: false,
      modelEngine: engine,
      modelName: modelAction.model?.modelName,
      contextSources: {
        fps: { stage: 'project', path: 'project.fps' },
        'scene.slugline': linkedScriptScene
          ? { stage: 'script', nodeId: parentScript?.id, path: `artifacts.scenes[${linkedScriptScene.id}].slugline` }
          : { stage: 'scene', nodeId: scene.id, path: 'title' },
        'scene.objective': linkedScriptScene
          ? { stage: 'script', nodeId: parentScript?.id, path: `artifacts.scenes[${linkedScriptScene.id}].objective` }
          : { stage: 'scene', nodeId: scene.id, path: 'prompt' },
        'scene.environment': { stage: 'scene', nodeId: scene.id, path: 'artifacts.environment' },
        'scene.blocking': { stage: 'scene', nodeId: scene.id, path: 'artifacts.blocking' },
        'scene.continuity': { stage: 'scene', nodeId: scene.id, path: 'artifacts.continuity' },
        direction: { stage: 'direction', nodeId: scene.id, path: 'effectiveDirection(scene) + filmCameraApproach(idea)' },
        assets: {
          stage: 'asset',
          path: 'resolveNodeAssets(scene).active',
        },
        currentPanels: { stage: 'scene', nodeId: scene.id, path: 'shotList' },
      },
      input: {
        scene: {
          slugline: linkedScriptScene?.slugline || scene.title || productionSceneName,
          objective: (linkedScriptScene?.objective || scene.prompt || '').slice(0, 1000),
          targetDurationSec,
          ...(sceneEnv ? { environment: sceneEnv } : {}),
          ...(sceneBlocking ? { blocking: sceneBlocking } : {}),
          ...(sceneContinuity ? { continuity: sceneContinuity } : {}),
          ...(linkedScriptScene
            ? {
                elements: linkedScriptScene.elements,
                scriptDialogue: compileScriptDialogue([linkedScriptScene]).slice(0, 4000),
                scriptAction: compileScriptAction([linkedScriptScene]).slice(0, 4000),
              }
            : {}),
        },
        ...(dirSummary ? { direction: dirSummary } : {}),
        ...(boundAssetsSummary.length > 0 ? { assets: boundAssetsSummary } : {}),
        fps: project.fps,
        aspectRatio: gap?.ratio ?? draft.aspectRatio,
        ...(gap
          ? {
              insertion: {
                previous: gap.previous && normalizePlanPayload(gap.previous),
                next: gap.next && normalizePlanPayload(gap.next),
              },
            }
          : {}),
        ...(gap
          ? { targetPanels: 1 }
          : action === 'refine' && cutPlans.length <= 16
            ? { targetPanels: cutPlans.length }
            : {}),
        ...(coveragePlanId ? { coveragePlanId } : {}),
        ...(instruction ? { instruction } : {}),
        ...(action === 'refine' ? { currentPanels: draft.plans.map(normalizePlanPayload) } : {}),
      },
    });

    const nextPanels = outcome?.result.panels;
    if (coveragePlanId) {
      const source = draft.plans.find((plan) => plan.id === coveragePlanId);
      const angles = nextPanels?.filter((plan) => !draft.plans.some((item) => item.id === plan.id));
      if (source && angles?.length) setSuggestion({ source, angles, draftId: outcome?.draftId });
      return;
    }
    if (gap) {
      const drafted = nextPanels?.[0];
      if (drafted) {
        draft.drafts.add(outcome?.draftId);
        draft.insertPlan(gap, { ...normalizePlanPayload(drafted), id: crypto.randomUUID(), aspectRatio: gap.ratio });
      }
      return;
    }
    if (Array.isArray(nextPanels) && nextPanels.length > 0) {
      setProposal({ panels: nextPanels, draftId: outcome?.draftId });
      if (action === 'refine') setRefinePrompt('');
      else setDraftPrompt('');
    }
  };

  const acceptProposal = async () => {
    if (!proposal) return;
    const merged =
      plannerAction === 'refine' && draft.plans.length > 0
        ? (() => {
            const edits = new Map(proposal.panels.map((panel) => [panel.id, panel]));
            return draft.plans.map((panel) => {
              const edit = edits.get(panel.id);
              return edit ? { ...panel, ...normalizePlanPayload(edit), aspectRatio: panel.aspectRatio } : panel;
            });
          })()
        : proposal.panels.map(normalizePlanPayload);

    const ok = await draft.saveShotList({
      shotList: merged,
      appliedDrafts: proposal.draftId ? [proposal.draftId] : [],
    });
    if (ok) {
      draft.setPlans(merged);
      setProposal(undefined);
    }
  };

  const acceptSuggestion = () => {
    if (!suggestion) return;
    const group = suggestion.source.coverageGroupId ?? suggestion.source.id;
    draft.setPlans((items) =>
      items.flatMap((panel) =>
        panel.id !== suggestion.source.id
          ? [panel]
          : [
              panel.coverageGroupId ? panel : { ...panel, coverageGroupId: group, coverageDefault: true as const },
              ...suggestion.angles.map((angle) => ({
                ...angle,
                action: panel.action,
                beatIds: panel.beatIds,
                duration: panel.duration,
              })),
            ],
      ),
    );
    setExpandedGroup(group);
    draft.drafts.add(suggestion.draftId);
    setSuggestion(undefined);
  };

  return {
    draft,
    selectedPlan,
    selectedIndex,
    selectedPlanId,
    selectPlan,
    expandedGroup,
    setExpandedGroup,
    thumbnailStripRef,
    panelJobs,
    failedFrameUrls,
    onFrameError: (url: string) => setFailedFrameUrls((previous) => new Set(previous).add(url)),
    shotStatuses,
    breakdownAction,
    refineAction,
    sketchAction,
    sketchStyleFor,
    setSketchStyle,
    generation,
    plannerAction,
    plannerInstruction,
    plannerGap,
    coverageTarget,
    plannerIssueDismissed,
    setPlannerIssueDismissed,
    draftPrompt,
    setDraftPrompt,
    refinePrompt,
    setRefinePrompt,
    proposal,
    acceptProposal,
    discardProposal: () => setProposal(undefined),
    suggestion,
    acceptSuggestion,
    discardSuggestion: () => setSuggestion(undefined),
    spawningPlanId,
    spawningShotPlanId,
    previsBatch,
    previsFor,
    frameIsOutdated,
    handleGenerateFrame,
    handleImportFrame,
    handleCreatePrevis,
    handleOpenOrCreateShot,
    handlePrevisAll,
    runPlanner,
    singleJobsRunning,
  };
}
