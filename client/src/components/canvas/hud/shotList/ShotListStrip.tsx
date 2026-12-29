import { filmedPlan } from '../../../../../../server/src/domain/reframe';
import { shotCameraOf } from '../../../../../../server/src/domain/shotCameras';
import { activeShot } from '../../../../../../server/src/domain/activeChoices';
import { planCast } from '../../../../../../server/src/domain/assets';
import { Fragment, useMemo, useState, type RefObject } from 'react';
import { Popover, Tabs } from 'radix-ui';
import { AlertTriangle, Camera, Check, Copy, Image as ImageIcon, Loader2, Plus } from 'lucide-react';
import { ASPECT_RATIOS } from '../../../../../../server/src/domain/aspectRatio';
import { boardCuts } from '../../../../../../server/src/domain/cutContinuity';
import { coverageStacks, inCut, type ShotPlan } from '../../../../../../server/src/domain/storyboard';
import { rehearsalCameraFrames } from '../../../../../../server/src/services/rehearsalContext';
import type { FilmProject, VersionNode } from '../../../../types';
import { schematicUrl } from '../../../../utils/shotBundleView';
import { resolveMediaPreviewSrc } from '../../../../utils/storyboardPreview';
import { Button } from '../../../ui/button';
import { CutChip } from '../CutChip';
import type { KeyframesStatusResponse } from '../ShotFramesPanel';
import { StoryboardFieldMenu } from '../StoryboardGenerationSettings';
import { AiActionButton } from '../../../ai/AiActionButton';
import type { AiActionState } from '../../../ai/useAiAction';
import { Batches } from './Batches';
import { PlanChips } from './PlanChips';
import { planDuration } from './planStatus';
import type { PlanGap } from './useShotListDraft';

const menuOptions = (values: readonly string[]) => values.map((id) => ({ id, label: id }));
const inputClass =
  'w-full px-2.5 py-1.5 rounded-lg bg-canvas border border-subtle text-xs text-text-primary placeholder:text-text-muted focus:border-text-primary focus:outline-none transition';

export function ShotListStrip({
  project,
  scene,
  plans,
  selectedPlanId,
  expandedGroup,
  onSetExpandedGroup,
  onSelectPlan,
  onPatchPlan,
  onMovePlan,
  onAddPlan,
  onDraftPlan,
  aspectRatio,
  targetDurationSec,
  isDirty,
  isSaving,
  plannerRunning,
  breakdownAction,
  panelJobs,
  failedFrameUrls,
  onFrameError,
  shotStatuses,
  onChipSpec,
  onChipPrevis,
  onChipFrames,
  onPrevisAll,
  onUpdateProject,
  thumbnailStripRef,
  previsFor,
  frameIsOutdated,
}: {
  project: FilmProject;
  scene: VersionNode;
  plans: ShotPlan[];
  selectedPlanId?: string;
  expandedGroup?: string;
  onSetExpandedGroup: (groupId: string | undefined) => void;
  onSelectPlan: (planId: string) => void;
  onPatchPlan: (id: string, changes: Partial<ShotPlan>) => void;
  onMovePlan: (index: number, direction: -1 | 1) => void;
  onAddPlan: (gap: PlanGap) => void;
  onDraftPlan: (gap: PlanGap, instruction?: string) => void;
  aspectRatio: string;
  targetDurationSec: number;
  isDirty: boolean;
  isSaving: boolean;
  plannerRunning: boolean;
  breakdownAction: AiActionState;
  panelJobs: Record<string, { jobId: string; status: string; error?: string }>;
  failedFrameUrls: Set<string>;
  onFrameError: (url: string) => void;
  shotStatuses: Record<string, KeyframesStatusResponse>;
  onChipSpec: (plan: ShotPlan) => void;
  onChipPrevis: (plan: ShotPlan) => void;
  onChipFrames: (plan: ShotPlan) => void;
  onPrevisAll: () => void;
  onUpdateProject: (project: FilmProject) => void;
  thumbnailStripRef: RefObject<HTMLDivElement | null>;
  previsFor: (plan: ShotPlan) => VersionNode | undefined;
  frameIsOutdated: (plan: ShotPlan) => boolean;
}) {
  const [openGap, setOpenGap] = useState<number>();
  const [gapRatio, setGapRatio] = useState<string>();
  const [gapPrompt, setGapPrompt] = useState('');
  const [copied, setCopied] = useState(false);

  const stacks = useMemo(() => coverageStacks(plans), [plans]);
  const cutPlans = useMemo(() => stacks.map((stack) => stack[0]), [stacks]);
  const totalDuration = useMemo(() => planDuration(plans.map((plan) => filmedPlan(project, scene.id, plan))), [plans, project, scene.id]);

  const cameraFrames = useMemo(() => {
    const cache = new WeakMap<object, ReturnType<typeof rehearsalCameraFrames>>();
    return (snapshot: Parameters<typeof rehearsalCameraFrames>[0]) => {
      if (!cache.has(snapshot)) cache.set(snapshot, rehearsalCameraFrames(snapshot));
      return cache.get(snapshot);
    };
  }, []);

  const cuts = useMemo(() => {
    const owner = { ...scene, shotList: plans };
    return boardCuts({ ...project, nodes: { ...project.nodes, [scene.id]: owner } }, owner, cameraFrames);
  }, [project, scene, plans, cameraFrames]);

  const sketchesNeedingDraw = useMemo(
    () =>
      (scene.shotList ?? [])
        .filter(inCut)
        .filter((plan) => {
          const job = panelJobs[plan.id];
          return !(job && (job.status === 'queued' || job.status === 'running')) && (!plan.frame || frameIsOutdated(plan));
        })
        .map((plan) => plan.id),
    [scene.shotList, panelJobs, frameIsOutdated],
  );

  const plansNeedingPrevis = useMemo(
    () => (scene.shotList ?? []).filter(inCut).filter((plan) => !shotCameraOf(project, previsFor(plan), plan.id)?.changes).length,
    [project, scene.shotList, previsFor],
  );

  const handleCopyShotList = async () => {
    const lines = [
      `SHOT LIST: ${(scene.title || 'SCENE').toUpperCase()}`,
      `ASPECT RATIO: ${aspectRatio} · PLAN: ${totalDuration.toFixed(1)}s / TARGET: ${targetDurationSec}s · ${cutPlans.length} SHOTS`,
      '',
      ...cutPlans.map(
        (p, i) =>
          `[${i + 1}] ${p.label || `Plan ${i + 1}`} (${(p.duration ?? 4.0).toFixed(1)}s) · ${p.shotType ?? ''}${p.transition ? ` · ${p.transition}` : ''}\nACTION: ${p.action}${p.look ? `\nLOOK: ${p.look}` : ''}${p.lookTarget ? `\nLOOK TARGET: ${p.lookTarget}` : ''}${p.travel ? `\nTRAVEL: ${p.travel}` : ''}${p.notes ? `\nNOTES: ${p.notes}` : ''}\n`,
      ),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const renderGap = (index: number) => {
    const previous = cutPlans[index - 1];
    const next = cutPlans[index];
    const label = previous && next
      ? `Insert between plans ${index} and ${index + 1}`
      : previous
        ? 'Insert after last plan'
        : next
          ? 'Insert before first plan'
          : 'Insert first plan';
    const selectedRatio = gapRatio ?? aspectRatio;
    const gap: PlanGap = { index, previous, next, ratio: selectedRatio };
    return (
      <Popover.Root
        open={openGap === index}
        onOpenChange={(open) => {
          setOpenGap((current) => (open ? index : current === index ? undefined : current));
          if (open) {
            setGapPrompt('');
            setGapRatio(undefined);
          }
        }}
      >
        <Popover.Trigger asChild>
          <Button
            variant="quiet"
            size="icon-sm"
            aria-label={label}
            title={label}
            disabled={plannerRunning || isSaving}
            className="mt-4 w-6 shrink-0 rounded-md border border-dashed border-subtle aria-expanded:border-focus"
          >
            <Plus />
          </Button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            aria-label="Insert shot plan"
            data-preserve-canvas-draft
            align="start"
            sideOffset={8}
            onInteractOutside={(event) => {
              if (event.target instanceof Element && event.target.closest('[role="menu"], [role="dialog"]')) {
                event.preventDefault();
              }
            }}
            className="z-[80] w-72 max-w-[calc(100vw-24px)] space-y-3 rounded-xl border border-subtle bg-surface p-3 text-text-primary shadow-dialog"
          >
            <div>
              <p className="text-sm font-semibold">Insert a shot plan</p>
              <p className="text-xs text-text-muted">{label}</p>
            </div>
            <label className="block space-y-1 text-xs">
              Direction <span className="text-text-muted">(optional)</span>
              <textarea
                rows={2}
                maxLength={2000}
                value={gapPrompt}
                onChange={(event) => setGapPrompt(event.target.value)}
                placeholder="Hold on her hand before the cut…"
                className={inputClass}
              />
            </label>
            <StoryboardFieldMenu
              label="Plan aspect ratio"
              value={selectedRatio}
              options={menuOptions(ASPECT_RATIOS)}
              onChange={setGapRatio}
            />
            <div className="flex items-center justify-between gap-2">
              <Button
                size="sm"
                variant="quiet"
                onClick={() => {
                  onAddPlan(gap);
                  setOpenGap(undefined);
                }}
              >
                Add blank
              </Button>
              <AiActionButton
                action={breakdownAction}
                label="Draft plan"
                size="sm"
                onClick={() => {
                  setOpenGap(undefined);
                  onDraftPlan(gap, gapPrompt.trim() || undefined);
                }}
              />
            </div>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    );
  };

  return (
    <div className="shrink-0 border-b border-subtle bg-surface px-4 py-2 space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-mono tabular-nums text-text-muted">
          <strong className="font-sans text-xs text-text-primary">{cutPlans.length} {cutPlans.length === 1 ? "shot" : "shots"}</strong> · {Number(totalDuration.toFixed(2))}s / {targetDurationSec}s
        </span>
        <div className="flex items-center gap-1">
          {plans.length > 0 && (
            <Batches
              project={project}
              scene={scene}
              selected={selectedPlanId}
              sketches={sketchesNeedingDraw}
              previs={plansNeedingPrevis}
              disabled={isDirty}
              onPrevis={onPrevisAll}
              onProject={onUpdateProject}
            />
          )}
          <button
            type="button"
            onClick={() => void handleCopyShotList()}
            disabled={!plans.length}
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-xs text-text-muted hover:bg-card hover:text-text-primary disabled:opacity-40"
            title="Copy shot list"
          >
            {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
        </div>
      </div>

      {plans.length > 0 && (
        <Tabs.Root value={selectedPlanId ?? ''} onValueChange={onSelectPlan}>
          <Tabs.List
            ref={thumbnailStripRef}
            aria-label="Shot plans"
            className="-mx-1 flex snap-x items-start gap-1 overflow-x-auto bg-surface px-1 pb-1 pt-0.5 custom-scrollbar"
          >
            {stacks.map(([lead, ...alternates], cutIndex) => {
              const expanded = expandedGroup === lead.coverageGroupId;
              return (
                <Fragment key={lead.id}>
                  {cutIndex > 0 && (
                    <CutChip
                      cut={cuts[cutIndex - 1]}
                      projectId={project.id}
                      panels={[cutPlans[cutIndex - 1], lead]}
                      shots={[
                        activeShot(project, scene.id, cutPlans[cutIndex - 1].id),
                        activeShot(project, scene.id, lead.id),
                      ]}
                      onChange={(continuityBreaks) => onPatchPlan(lead.id, { continuityBreaks })}
                    />
                  )}
                  {renderGap(cutIndex)}
                  <div
                    role="group"
                    aria-label={alternates.length ? `Coverage for ${lead.label || 'plan'}` : undefined}
                    className={`flex shrink-0 items-start gap-1 ${alternates.length ? 'rounded-md border border-dashed border-subtle pr-1' : ''}`}
                  >
                    {[lead, ...(expanded ? alternates : [])].map((plan) => {
                      const idx = plans.indexOf(plan);
                      const alternateIndex = alternates.indexOf(plan);
                      const number = `${String(cutIndex + 1).padStart(2, '0')}${alternateIndex >= 0 ? String.fromCharCode(98 + alternateIndex) : ''}`;
                      const shot = activeShot(project, scene.id, plan.id);
                      const approvedStartId = shot?.keyframes?.approval?.startFrameId;
                      const approvedTake = approvedStartId
                        ? shot?.keyframes?.takes?.find((take) => take.id === approvedStartId)
                        : undefined;
                      const approvedKeyframeSrc = resolveMediaPreviewSrc(project.id, approvedTake?.mediaUrl);
                      const frameSrc = resolveMediaPreviewSrc(project.id, plan.frame?.mediaUrl);
                      const referenceSrc = resolveMediaPreviewSrc(project.id, plan.reference);
                      const saved = (scene.shotList ?? []).some((entry) => entry.id === plan.id);
                      const schematicSrc = saved
                        ? schematicUrl(
                            project.id,
                            scene.id,
                            plan.id,
                            plan.aspectRatio ?? aspectRatio,
                            [
                              plan.shotType,
                              planCast(project, scene, plan).map(({ asset }) => asset.id).join(','),
                              plan.lens,
                              plan.movement,
                              plan.look,
                              plan.lookTarget,
                              plan.travel,
                              plan.aspectRatio,
                            ].join('|'),
                          )
                        : undefined;
                      const shownFrame = [approvedKeyframeSrc, frameSrc, referenceSrc, schematicSrc].find(
                        (src) => src && !failedFrameUrls.has(src),
                      );
                      const panelJob = panelJobs[plan.id];
                      const panelGenerating = panelJob?.status === 'queued' || panelJob?.status === 'running';
                      const frameFailed = panelJob?.status === 'failed' || Boolean(plan.frameError);
                      const frameOutdated = Boolean(plan.frame) && frameIsOutdated(plan);
                      const linkedPrevis = previsFor(plan);
                      const planLabel = plan.label || `Plan ${number}`;
                      const isKeyframe = Boolean(shownFrame && shownFrame === approvedKeyframeSrc);
                      const isSketch = Boolean(shownFrame && shownFrame === frameSrc);
                      const status = panelGenerating
                        ? 'generating frame'
                        : frameFailed
                          ? 'frame issue'
                          : frameOutdated
                            ? 'frame outdated'
                            : linkedPrevis
                              ? 'Previs linked'
                              : undefined;

                      return (
                        <div key={plan.id} className="flex w-[148px] shrink-0 snap-start flex-col gap-0.5">
                          <Tabs.Trigger
                            value={plan.id}
                            data-panel-id={plan.id}
                            aria-label={`Plan ${number}: ${planLabel}${status ? `, ${status}` : ''}`}
                            aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight"
                            title={`${planLabel} · Alt+Arrow keys reorder`}
                            onKeyDown={(event) => {
                              if (!event.altKey || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
                              event.preventDefault();
                              onMovePlan(idx, event.key === 'ArrowLeft' ? -1 : 1);
                            }}
                            className="group w-full rounded-md p-1 text-left text-text-muted hover:bg-card focus-visible:outline focus-visible:outline-focus data-[state=active]:bg-card data-[state=active]:text-text-primary"
                          >
                            <span className="relative grid h-16 w-full place-items-center overflow-hidden rounded-md border border-subtle bg-canvas text-text-muted group-data-[state=active]:border-text-primary">
                              {shownFrame ? (
                                <img
                                  src={shownFrame}
                                  alt=""
                                  loading="lazy"
                                  className="absolute inset-0 size-full object-cover"
                                  onError={() => onFrameError(shownFrame)}
                                />
                              ) : (
                                <ImageIcon aria-hidden className="size-4" />
                              )}
                              <span className="absolute left-1 top-1 rounded bg-surface/90 px-1 font-mono text-[10px] tabular-nums text-text-primary">
                                {number}
                              </span>
                              <span className="absolute bottom-1 right-1 rounded bg-surface/90 px-1 font-mono text-[10px] text-text-primary">{filmedPlan(project, scene.id, plan).duration ?? 4}s</span>
                              {(isKeyframe || isSketch) && (
                                <span className="absolute bottom-1 left-1 rounded bg-surface/90 px-1 text-[9px] font-medium text-text-primary">
                                  {isKeyframe ? 'Keyframe' : 'Sketch'}
                                </span>
                              )}
                              {status && (
                                <span aria-hidden className="absolute right-1 top-1 grid size-4 place-items-center rounded bg-surface/90">
                                  {panelGenerating ? (
                                    <Loader2 className="size-3 animate-spin" />
                                  ) : frameFailed ? (
                                    <AlertTriangle className="size-3 text-danger" />
                                  ) : frameOutdated ? (
                                    <span className="size-1.5 rounded-full bg-amber-400" />
                                  ) : (
                                    <Camera className="size-3 text-text-primary" />
                                  )}
                                </span>
                              )}
                            </span>
                            <span className="mt-1 line-clamp-2 h-8 px-0.5 text-xs font-medium leading-4 text-text-secondary group-data-[state=active]:text-text-primary">{planLabel}</span>
                          </Tabs.Trigger>
                          <PlanChips
                            project={project}
                            plan={plan}
                            previs={linkedPrevis}
                            shot={shot}
                            status={shot && shotStatuses[shot.id]}
                            onSpec={() => onChipSpec(plan)}
                            onPrevis={() => onChipPrevis(plan)}
                            onFrames={() => onChipFrames(plan)}
                          />
                        </div>
                      );
                    })}
                    {alternates.length > 0 && (
                      <button
                        type="button"
                        aria-expanded={expanded}
                        className="mt-4 shrink-0 whitespace-nowrap rounded-full bg-card px-2 py-1 text-[10px] text-text-muted hover:text-text-primary"
                        onClick={() => {
                          if (expanded && alternates.some((a) => a.id === selectedPlanId)) {
                            onSelectPlan(lead.id);
                          }
                          onSetExpandedGroup(expanded ? undefined : lead.coverageGroupId);
                        }}
                      >
                        {expanded ? '−' : '+'} {alternates.length} alternate{alternates.length === 1 ? '' : 's'}
                      </button>
                    )}
                  </div>
                </Fragment>
              );
            })}
            {renderGap(cutPlans.length)}
          </Tabs.List>
        </Tabs.Root>
      )}
    </div>
  );
}
