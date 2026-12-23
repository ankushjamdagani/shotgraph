import { toast } from '../../../services/toastService';
import { STEP_NEEDS } from '../stepChecks';
import { useEffect, useRef, useState } from 'react';
import { AlertCircle, X } from 'lucide-react';
import { ASPECT_RATIOS } from '../../../../../server/src/domain/aspectRatio';
import type { FilmProject, VersionNode } from '../../../types';
import { AiActionButton } from '../../ai/AiActionButton';
import { useHudDraft } from '../../canvas/graph/HudDraftContext';
import { ShotListProposal } from '../../canvas/hud/BoardProposal';
import { StoryboardFieldMenu, StoryboardMenuContext } from '../../canvas/hud/StoryboardGenerationSettings';
import { useShotListController } from '../../canvas/hud/shotList/useShotListController';
import { Button } from '../../ui/button';
import { GenerationFeedback } from '../../ui/generation-feedback';
import type { SceneFlowEntry } from '../pipelineFlowModel';

const aspectOptions = ASPECT_RATIOS.map((id) => ({ id, label: id }));
const labelClass = 'block text-sm font-medium text-text-muted';
const inputClass =
  'w-full rounded-lg border border-subtle bg-card px-2.5 py-1.5 text-sm text-text-primary placeholder:text-text-muted/60 focus:border-text-primary focus:outline-none transition';

function BoundSceneShotTools({
  project,
  scriptNode,
  scene,
  node,
  autoFocusDirection,
  onUpdateProject,
}: {
  project: FilmProject;
  scriptNode?: VersionNode;
  scene: SceneFlowEntry;
  node: VersionNode;
  autoFocusDirection: boolean;
  onUpdateProject: (project: FilmProject) => void;
}) {
  const [activeMenu, setActiveMenu] = useState<string | null>(null);
  const directionRef = useRef<HTMLTextAreaElement>(null);

  const shotList = useShotListController({
    project,
    scene: node,
    parentScript: scriptNode,
    linkedScriptScene: scene.scriptScene,
    targetDurationSec: node.plannedDurationSec ?? 15,
    lookShiftDraft: node.lookShift ?? {},
    isLookShiftDirty: false,
    onUpdateProject,
    onOpenShotsTab: () => {},
  });

  const plansSignature = JSON.stringify({
    plans: shotList.draft.plans,
    aspectRatio: shotList.draft.aspectRatio,
  });

  useHudDraft(shotList.draft.isDirty, () => shotList.draft.saveShotList(), {
    signature: plansSignature,
    valid: !shotList.draft.hasConflict,
  });

  useEffect(() => {
    if (autoFocusDirection && shotList.draft.plans.length === 0) {
      directionRef.current?.focus();
    }
  }, [autoFocusDirection, shotList.draft.plans.length]);

  const previsBatchValues = Object.values(shotList.previsBatch ?? {});
  const previsRunning = previsBatchValues.some(
    (entry) => entry.status === 'creating' || entry.status === 'blocking' || entry.status === 'saving',
  );
  const previsDoneCount = previsBatchValues.filter((entry) => entry.status === 'done').length;

  return (
    <StoryboardMenuContext.Provider value={{ active: activeMenu, setActive: setActiveMenu }}>
      <div className="space-y-4">
        {shotList.draft.plans.length === 0 ? (
          <form
            className="space-y-3"
            onSubmit={(event) => {
              if (event.target !== event.currentTarget) return;
              event.preventDefault();
              void shotList.runPlanner('breakdown', shotList.draftPrompt.trim() || undefined);
            }}
          >
            <label className="block space-y-1.5">
              <span className={labelClass}>
                Direction <span className="font-normal text-text-muted/80">(optional)</span>
              </span>
              <textarea
                ref={directionRef}
                aria-label="Scene draft direction"
                rows={2}
                maxLength={2000}
                value={shotList.draftPrompt}
                onChange={(event) => shotList.setDraftPrompt(event.target.value)}
                placeholder="What should the sequence emphasize?"
                className={inputClass}
              />
            </label>
            <div className="flex flex-wrap items-end gap-3">
              <div className="w-28 space-y-1">
                <span className={labelClass}>Aspect ratio</span>
                <StoryboardFieldMenu
                  label="Aspect ratio"
                  value={shotList.draft.aspectRatio}
                  options={aspectOptions}
                  onChange={shotList.draft.setAspectRatio}
                />
              </div>
              <div className="ml-auto flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="quiet"
                  disabled={shotList.generation.running || shotList.draft.isSaving}
                  onClick={() => shotList.draft.addPlan({ index: 0, ratio: shotList.draft.aspectRatio })}
                >
                  Add a blank shot
                </Button>
                <AiActionButton
                  action={shotList.breakdownAction}
                  label="Draft shots from the scene"
                  busyLabel="Drafting…"
                  busy={shotList.generation.running}
                  disabled={shotList.draft.isSaving}
                  size="sm"
                  onClick={() => void shotList.runPlanner('breakdown', shotList.draftPrompt.trim() || undefined)}
                />
              </div>
            </div>
            {shotList.generation.running && shotList.plannerAction === 'breakdown' && (
              <GenerationFeedback {...shotList.generation} onStop={shotList.generation.stop} />
            )}
          </form>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium text-text-primary">
                {shotList.draft.plans.length} {shotList.draft.plans.length === 1 ? 'shot' : 'shots'}
              </span>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={shotList.draft.isSaving || shotList.draft.isDirty || previsRunning}
                onClick={() => {
                  if (!scene.shots.some((shot) => shot.dots.previs) && !shotList.draft.plans.some((plan) => plan.action.trim())) {
                    toast.info(STEP_NEEDS.previs.todo);
                    return;
                  }
                  void shotList.handlePrevisAll();
                }}
              >
                {previsRunning
                  ? `Setting up cameras (${previsDoneCount}/${previsBatchValues.length})…`
                  : 'Set up all cameras'}
              </Button>
            </div>

            <form
              className="flex flex-wrap items-center gap-2"
              onSubmit={(event) => {
                if (event.target !== event.currentTarget) return;
                event.preventDefault();
                if (
                  !shotList.draft.isSaving &&
                  shotList.refinePrompt.trim() &&
                  !shotList.generation.running
                ) {
                  void shotList.runPlanner('refine', shotList.refinePrompt.trim());
                }
              }}
            >
              <input
                aria-label="Refine the shot list"
                value={shotList.refinePrompt}
                onChange={(event) => shotList.setRefinePrompt(event.target.value)}
                placeholder="Refine plans, framing, pacing, or cuts…"
                className={inputClass + ' min-w-0 flex-1'}
              />
              <AiActionButton
                action={shotList.refineAction}
                label="Refine the shot list"
                busyLabel="Refining…"
                busy={shotList.generation.running}
                disabled={shotList.draft.isSaving || !shotList.refinePrompt.trim()}
                size="sm"
                onClick={() => void shotList.runPlanner('refine', shotList.refinePrompt.trim())}
              />
            </form>

            {shotList.generation.running && shotList.plannerAction === 'refine' && (
              <GenerationFeedback {...shotList.generation} onStop={shotList.generation.stop} />
            )}
          </div>
        )}

        {shotList.proposal && (
          <ShotListProposal
            plans={shotList.proposal.panels}
            saving={shotList.draft.isSaving}
            onAccept={() => void shotList.acceptProposal()}
            onCancel={shotList.discardProposal}
          />
        )}

        {shotList.generation.error && !shotList.plannerIssueDismissed && (
          <div role="alert" className="flex items-center gap-2 rounded-lg border border-subtle bg-card px-3 py-2 text-sm">
            <AlertCircle aria-hidden className="size-4 shrink-0 text-danger" />
            <span>{shotList.generation.error}</span>
            <button
              type="button"
              aria-label="Dismiss error"
              onClick={() => shotList.setPlannerIssueDismissed(true)}
              className="ml-auto rounded p-1 text-text-muted hover:text-text-primary"
            >
              <X className="size-3.5" />
            </button>
          </div>
        )}

        {shotList.draft.saveIssue && (
          <div role="alert" className="flex items-center justify-between gap-3 rounded-lg border border-subtle bg-card px-3 py-2 text-sm">
            <span>{shotList.draft.saveIssue.message}</span>
            {shotList.draft.hasConflict ? (
              <span className="flex gap-2">
                <Button type="button" size="sm" variant="secondary" onClick={shotList.draft.useSavedVersion}>
                  Use the saved version
                </Button>
                <Button type="button" size="sm" variant="secondary" onClick={shotList.draft.keepMine}>
                  Keep mine
                </Button>
              </span>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={shotList.draft.isSaving}
                onClick={() => void shotList.draft.saveShotList()}
              >
                Retry
              </Button>
            )}
          </div>
        )}
      </div>
    </StoryboardMenuContext.Provider>
  );
}

export function SceneShotTools({
  project,
  scriptNode,
  scene,
  autoFocusDirection = false,
  onUpdateProject,
}: {
  project: FilmProject;
  scriptNode?: VersionNode;
  scene: SceneFlowEntry;
  autoFocusDirection?: boolean;
  onUpdateProject: (project: FilmProject) => void;
}) {
  if (!scene.sceneNode) return null;
  return (
    <BoundSceneShotTools
      key={scene.sceneNode.id}
      project={project}
      scriptNode={scriptNode}
      scene={scene}
      node={scene.sceneNode}
      autoFocusDirection={autoFocusDirection}
      onUpdateProject={onUpdateProject}
    />
  );
}
