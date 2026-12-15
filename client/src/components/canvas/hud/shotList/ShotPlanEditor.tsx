import { useMemo, useState, type ChangeEvent } from 'react';
import { Popover, Tabs } from 'radix-ui';
import {
  AlertTriangle,
  Camera,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
  UserRound,
} from 'lucide-react';
import { ASPECT_RATIOS } from '../../../../../../server/src/domain/aspectRatio';
import { dialogueFit } from '../../../../../../server/src/domain/dialogueFit';
import {
  addAngle,
  coverageStacks,
  COVERAGE_ROLES,
  inCut,
  makeDefault,
  PANEL_TRANSITIONS,
  SHOT_SIZES,
  type CoverageRole,
  type ShotPlan,
} from '../../../../../../server/src/domain/storyboard';
import type { FilmProject, VersionNode } from '../../../../types';
import { resolveClientNodeAssets } from '../../../../utils/resolveClientAssets';
import { schematicUrl } from '../../../../utils/shotBundleView';
import { resolveMediaPreviewSrc } from '../../../../utils/storyboardPreview';
import { Button } from '../../../ui/button';
import { cn } from '../../../ui/cn';
import { DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '../../../ui/dropdown-menu';
import { DebugBundleLink, GenerationFeedback, OutputRating, TraceLink } from '../../../ui/generation-feedback';
import { InlineRename } from '../../../ui/inline-rename';
import { ShotListProposal } from '../BoardProposal';
import { FrameProviderPicker } from '../FrameProviderPicker';
import { PanelTimingBadge } from '../PanelTimingBadge';
import {
  StoryboardFieldMenu,
  StoryboardMenu,
  StoryboardMenuContent,
  StoryboardTextSettings,
} from '../StoryboardGenerationSettings';
import type { StoryboardTextModel, useStoryboardFrameModels } from '../useStoryboardModels';
import type { PlanGap } from './useShotListDraft';

const menuOptions = (values: readonly string[]) => values.map((id) => ({ id, label: id }));
const inputClass =
  'w-full px-2.5 py-1.5 rounded-lg bg-canvas border border-subtle text-xs text-text-primary placeholder:text-text-muted focus:border-text-primary focus:outline-none transition';

const FRAMING_LABELS: Record<(typeof SHOT_SIZES)[number], string> = {
  EWS: 'Extreme wide shot',
  WS: 'Wide shot',
  MS: 'Medium shot',
  MCU: 'Medium close-up',
  CU: 'Close-up',
  ECU: 'Extreme close-up',
  Insert: 'Insert',
};
const LENS_OPTIONS = ['8mm fisheye', '18mm', '24mm', '35mm', '50mm', '85mm', '135mm'];
const MOVEMENT_OPTIONS = [
  'Static',
  'Push-In',
  'Pull-Out',
  'Pan',
  'Tilt',
  'Dolly',
  'Tracking',
  'Crane',
  'Handheld',
  'Orbit',
  'Dolly Zoom',
];

interface ReferenceAsset {
  id: string;
  label: string;
  url: string;
}

function ReferenceAssetPicker({
  assets,
  value,
  projectId,
  onChange,
}: {
  assets: ReferenceAsset[];
  value?: string;
  projectId: string;
  onChange: (asset?: ReferenceAsset) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const results = assets.filter(({ label }) => label.toLowerCase().includes(query.trim().toLowerCase()));
  const selected = assets.find(({ id }) => id === value);
  const choose = (asset?: ReferenceAsset) => {
    onChange(asset);
    setOpen(false);
    setQuery('');
  };

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery('');
      }}
    >
      <Popover.Trigger asChild>
        <button
          type="button"
          aria-label="Pick a reference asset"
          title={selected?.label}
          className="flex h-7 w-32 shrink-0 items-center justify-between gap-1 rounded-md border border-subtle bg-canvas px-2 text-xs focus-visible:outline focus-visible:outline-focus"
        >
          <span className="truncate">{selected?.label ?? 'Pick asset'}</span>
          <ChevronDown aria-hidden className="size-3 shrink-0" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          data-preserve-canvas-draft
          aria-label="Reference assets"
          align="start"
          sideOffset={4}
          className="z-[100] w-64 max-w-[90vw] rounded-lg border border-subtle bg-surface p-2 shadow-lg"
        >
          <input
            aria-label="Search reference assets"
            placeholder="Search assets"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className={inputClass}
          />
          <ul className="mt-1 max-h-48 overflow-y-auto">
            {results.map((asset) => {
              const src = resolveMediaPreviewSrc(projectId, asset.url);
              return (
                <li key={asset.id}>
                  <button
                    type="button"
                    aria-pressed={asset.id === value}
                    onClick={() => choose(asset)}
                    className="flex w-full items-center gap-2 rounded-md p-1.5 text-left text-xs hover:bg-canvas focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-focus"
                  >
                    <span className="relative grid size-7 shrink-0 place-items-center overflow-hidden rounded-md bg-canvas">
                      <ImageIcon aria-hidden className="size-3 text-text-muted" />
                      {src && (
                        <img
                          src={src}
                          alt=""
                          loading="lazy"
                          className="absolute inset-0 size-full object-cover"
                          onError={(event) => {
                            event.currentTarget.hidden = true;
                          }}
                        />
                      )}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{asset.label}</span>
                    {asset.id === value && <Check aria-hidden className="size-3 shrink-0" />}
                  </button>
                </li>
              );
            })}
          </ul>
          {results.length === 0 && (
            <p role="status" className="px-2 py-2 text-xs text-text-muted">
              No matching assets
            </p>
          )}
          {selected && (
            <button
              type="button"
              onClick={() => choose()}
              className="mt-1 rounded px-2 py-1 text-xs text-text-muted hover:text-text-primary"
            >
              Clear reference
            </button>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function ShotPlanEditor({
  project,
  scene,
  plans,
  selectedPlan,
  selectedIndex,
  aspectRatio,
  onAspectRatioChange,
  onSetPlans,
  onPatchPlan,
  onMovePlan,
  onDuplicatePlan,
  onRemovePlan,
  onAddPlan,
  onSelectPlan,
  onSetExpandedGroup,
  onSelectSketchTake,
  onGenerateFrame,
  onImportFrame,
  onCreatePrevis,
  onOpenOrCreateShot,
  previsFor,
  frameIsOutdated,
  frameModels,
  breakdownModel,
  refineModel,
  generation,
  plannerAction,
  onRunPlanner,
  draftPrompt,
  onDraftPromptChange,
  proposal,
  onAcceptProposal,
  onDiscardProposal,
  suggestion,
  onAcceptSuggestion,
  onDiscardSuggestion,
  panelJobs,
  failedFrameUrls,
  onFrameError,
  spawningPlanId,
  spawningShotPlanId,
  isDirty,
  isSaving,
}: {
  project: FilmProject;
  scene: VersionNode;
  plans: ShotPlan[];
  selectedPlan?: ShotPlan;
  selectedIndex: number;
  aspectRatio: string;
  onAspectRatioChange: (ratio: string) => void;
  onSetPlans: (updater: (items: ShotPlan[]) => ShotPlan[]) => void;
  onPatchPlan: (id: string, changes: Partial<ShotPlan>) => void;
  onMovePlan: (index: number, direction: -1 | 1) => void;
  onDuplicatePlan: (index: number) => void;
  onRemovePlan: (id: string) => void;
  onAddPlan: (gap: PlanGap) => void;
  onSelectPlan: (planId: string) => void;
  onSetExpandedGroup: (groupId: string | undefined) => void;
  onSelectSketchTake: (planId: string, takeId: string) => void;
  onGenerateFrame: (plan: ShotPlan) => Promise<unknown>;
  onImportFrame: (plan: ShotPlan, file: File) => Promise<void>;
  onCreatePrevis: (plan: ShotPlan) => Promise<void>;
  onOpenOrCreateShot: (plan: ShotPlan) => Promise<void>;
  previsFor: (plan: ShotPlan) => VersionNode | undefined;
  frameIsOutdated: (plan: ShotPlan) => boolean;
  frameModels: ReturnType<typeof useStoryboardFrameModels>;
  breakdownModel: StoryboardTextModel;
  refineModel: StoryboardTextModel;
  generation: {
    running: boolean;
    error: string;
    elapsedSec: number;
    timeoutMs?: number;
    diagnostics?: unknown;
    stop: () => void;
  };
  plannerAction: 'insert' | 'refine' | 'breakdown';
  onRunPlanner: (action: 'insert' | 'refine' | 'breakdown', instruction?: string, gap?: PlanGap, coveragePlanId?: string) => Promise<void>;
  draftPrompt: string;
  onDraftPromptChange: (value: string) => void;
  proposal?: { panels: ShotPlan[]; draftId?: string };
  onAcceptProposal: () => void;
  onDiscardProposal: () => void;
  suggestion?: { source: ShotPlan; angles: ShotPlan[]; draftId?: string };
  onAcceptSuggestion: () => void;
  onDiscardSuggestion: () => void;
  panelJobs: Record<string, { jobId: string; status: string; error?: string }>;
  failedFrameUrls: Set<string>;
  onFrameError: (url: string) => void;
  spawningPlanId: string | null;
  spawningShotPlanId: string | null;
  isDirty: boolean;
  isSaving: boolean;
}) {
  const [rename, setRename] = useState<{ planId: string; value: string } | null>(null);

  const stacks = useMemo(() => coverageStacks(plans), [plans]);
  const selectedStack = selectedPlan ? stacks.findIndex((stack) => stack.includes(selectedPlan)) : -1;
  const timingIssues = useMemo(() => dialogueFit(project, scene.id, plans), [project, scene.id, plans]);
  const castAssets = useMemo(() => resolveClientNodeAssets(project, scene.id).active, [project, scene.id]);
  const imageAssetVariants = useMemo(
    () =>
      Object.values(project.assets ?? {}).flatMap((asset) =>
        asset.variants
          .filter((v) => v.media?.mediaUrl && /\.(png|jpe?g|webp|gif|svg)$/i.test(v.media.mediaUrl))
          .map((v) => ({
            id: `${asset.id}:${v.id}`,
            label: `${asset.name} (${v.label})`,
            url: v.media!.mediaUrl,
          })),
      ),
    [project.assets],
  );

  const handleFrameFile = (plan: ShotPlan, event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) void onImportFrame(plan, file);
  };

  const togglePlanSubject = (plan: ShotPlan, assetId: string) => {
    const current = plan.subjectAssetIds ?? [];
    const next = current.includes(assetId) ? current.filter((id) => id !== assetId) : [...current, assetId];
    onPatchPlan(plan.id, { subjectAssetIds: next.length > 0 ? next : undefined });
  };

  return (
    <div className="space-y-4">
      {proposal && (
        <ShotListProposal
          plans={proposal.panels}
          saving={isSaving}
          onAccept={onAcceptProposal}
          onCancel={onDiscardProposal}
        />
      )}

      {suggestion && (
        <div className="space-y-2 rounded-lg border border-subtle bg-card p-3 text-xs">
          <strong>Suggested coverage · {suggestion.source.label || suggestion.source.action}</strong>
          {suggestion.angles.map((angle) => (
            <p key={angle.id}>
              {angle.coverage} · {angle.shotSize} {angle.lens} · {angle.notes}
            </p>
          ))}
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              disabled={!plans.some((plan) => plan.id === suggestion.source.id)}
              onClick={onAcceptSuggestion}
            >
              Accept coverage
            </Button>
            <Button size="sm" variant="ghost" onClick={onDiscardSuggestion}>
              Discard
            </Button>
          </div>
        </div>
      )}

      {selectedPlan ? (
        (() => {
          const plan = selectedPlan;
          const idx = selectedIndex;
          const selectedLabel = plan.label || `Plan ${idx + 1}`;
          const selectedPrevis = previsFor(plan);
          const shot = plan.linkedShotId ? project.nodes[plan.linkedShotId] : undefined;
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
                  plan.viewpoint,
                  plan.viewpointSubject,
                  plan.shotSize,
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
          const frameIsStale = frameIsOutdated(plan);
          const frameModel = frameModels(plan);

          return (
            <div className="space-y-4">
              <div className="flex min-w-0 flex-wrap items-center gap-1.5 pb-1">
                <div className="relative flex h-7 min-w-[110px] flex-1 items-center gap-1">
                  {rename?.planId === plan.id ? (
                    <div className="absolute inset-0">
                      <InlineRename
                        label={`Plan ${idx + 1} label`}
                        value={rename.value}
                        onChange={(value) => setRename({ planId: plan.id, value })}
                        onSave={() => {
                          onPatchPlan(plan.id, { label: rename.value.trim() });
                          setRename(null);
                        }}
                        onCancel={() => setRename(null)}
                      />
                    </div>
                  ) : (
                    <>
                      <span className="truncate text-xs font-semibold" title={selectedLabel}>
                        {selectedLabel}
                      </span>
                      <button
                        type="button"
                        aria-label={`Rename plan ${idx + 1}`}
                        title="Rename plan"
                        onClick={() => setRename({ planId: plan.id, value: selectedLabel })}
                        className="grid size-7 shrink-0 place-items-center rounded-md text-text-muted hover:bg-canvas hover:text-text-primary focus-visible:outline focus-visible:outline-focus"
                      >
                        <Pencil className="size-3.5" />
                      </button>
                    </>
                  )}
                </div>

                <button
                  type="button"
                  disabled={spawningPlanId === plan.id || (!selectedPrevis && isDirty)}
                  onClick={() => void onCreatePrevis(plan)}
                  className={cn(
                    'h-7 px-2.5 rounded-lg border text-xs inline-flex items-center gap-1 shrink-0 transition disabled:opacity-50',
                    selectedPrevis
                      ? 'border-subtle bg-canvas text-text-primary hover:bg-surface'
                      : 'border-subtle bg-surface text-text-primary hover:bg-canvas',
                  )}
                  title={selectedPrevis ? `Open ${selectedPrevis.title}` : 'Create Previs from this plan'}
                >
                  {spawningPlanId === plan.id ? (
                    <Loader2 className="size-3 animate-spin" />
                  ) : selectedPrevis ? (
                    <ExternalLink className="size-3" />
                  ) : (
                    <Camera className="size-3" />
                  )}
                  <span className="max-w-28 truncate">
                    {selectedPrevis ? `Open ${selectedPrevis.title}` : 'Create Previs'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={spawningShotPlanId === plan.id || (!plan.linkedShotId && isDirty)}
                  onClick={() => void onOpenOrCreateShot(plan)}
                  className={cn(
                    'h-7 px-2.5 rounded-lg border text-xs inline-flex items-center gap-1 shrink-0 transition disabled:opacity-50',
                    plan.linkedShotId
                      ? 'border-subtle bg-canvas text-text-primary hover:bg-surface'
                      : 'border-subtle bg-surface text-text-primary hover:bg-canvas',
                  )}
                  title={
                    plan.linkedShotId
                      ? 'Open Shot'
                      : "For inserts, cutaways and locked compositions. Composition will be the model's guess until a rehearsal is adopted."
                  }
                >
                  {spawningShotPlanId === plan.id ? (
                    <Loader2 className="size-3 animate-spin" />
                  ) : plan.linkedShotId ? (
                    <ExternalLink className="size-3" />
                  ) : (
                    <Camera className="size-3" />
                  )}
                  <span className="max-w-36 truncate">
                    {plan.linkedShotId ? 'Open Shot' : 'Shot without previs'}
                  </span>
                </button>

                <StoryboardMenu id="add-angle">
                  <DropdownMenuTrigger asChild>
                    <Button size="sm" variant="ghost">
                      Add angle
                    </Button>
                  </DropdownMenuTrigger>
                  <StoryboardMenuContent id="add-angle">
                    {COVERAGE_ROLES.map((role: CoverageRole) => (
                      <DropdownMenuItem
                        key={role}
                        onSelect={() => {
                          const id = crypto.randomUUID();
                          onSetPlans((items) => addAngle(items, plan, role, id));
                          onSetExpandedGroup(plan.coverageGroupId ?? plan.id);
                          onSelectPlan(id);
                        }}
                      >
                        {role.replace('_', ' ')}
                      </DropdownMenuItem>
                    ))}
                  </StoryboardMenuContent>
                </StoryboardMenu>

                <StoryboardMenu id="plan-actions">
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      data-storyboard-menu-trigger
                      aria-label={`Actions for plan ${idx + 1}`}
                      className="grid size-7 shrink-0 place-items-center rounded-md text-text-muted hover:bg-canvas hover:text-text-primary"
                    >
                      <MoreHorizontal className="size-4" />
                    </button>
                  </DropdownMenuTrigger>
                  <StoryboardMenuContent id="plan-actions">
                    {!inCut(plan) && (
                      <DropdownMenuItem onSelect={() => onSetPlans((items) => makeDefault(items, plan.id))}>
                        Make default
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem
                      disabled={generation.running || isSaving || !refineModel.available}
                      onSelect={() =>
                        void onRunPlanner(
                          'refine',
                          'Propose up to 3 alternate angles for the selected beat.',
                          undefined,
                          plan.id,
                        )
                      }
                    >
                      Suggest coverage
                    </DropdownMenuItem>
                    <DropdownMenuItem disabled={selectedStack === 0} onSelect={() => onMovePlan(idx, -1)}>
                      <ChevronLeft /> Move earlier
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={selectedStack === stacks.length - 1}
                      onSelect={() => onMovePlan(idx, 1)}
                    >
                      <ChevronRight /> Move later
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => onDuplicatePlan(idx)}>
                      <Copy /> Duplicate plan
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      destructive
                      disabled={plans.length <= 1}
                      onSelect={() => onRemovePlan(plan.id)}
                    >
                      <Trash2 /> Delete plan
                    </DropdownMenuItem>
                  </StoryboardMenuContent>
                </StoryboardMenu>
              </div>

              {/* Visual-first frame canvas + sketch controls */}
              <div className="grid grid-cols-[minmax(0,1fr)_minmax(148px,38%)] items-start gap-3">
                <div
                  className={cn(
                    'relative aspect-video overflow-hidden rounded-lg border border-subtle',
                    shownFrame ? 'bg-black' : 'bg-canvas',
                  )}
                >
                  {shownFrame ? (
                    <img
                      src={shownFrame}
                      alt={plan.label || `Plan ${idx + 1}`}
                      className="absolute inset-0 size-full object-contain"
                      onError={() => onFrameError(shownFrame)}
                    />
                  ) : (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-text-muted">
                      <ImageIcon className="size-5" />
                      <span className="text-[10px] font-mono">
                        {approvedKeyframeSrc || frameSrc || referenceSrc ? 'Image could not be loaded' : 'No sketch yet'}
                      </span>
                    </div>
                  )}

                  <div className="absolute left-1.5 top-1.5 flex items-center gap-1">
                    {shownFrame && shownFrame === approvedKeyframeSrc ? (
                      <span className="rounded bg-emerald-400 px-1.5 py-0.5 text-[9px] font-mono font-semibold text-black">
                        Keyframe
                      </span>
                    ) : shownFrame && shownFrame === frameSrc ? (
                      <span
                        className={cn(
                          'rounded px-1.5 py-0.5 text-[9px] font-mono font-semibold',
                          frameIsStale ? 'bg-amber-400 text-black' : 'bg-emerald-400 text-black',
                        )}
                      >
                        {frameIsStale ? 'Stale' : 'Sketch'}
                      </span>
                    ) : shownFrame && shownFrame === referenceSrc ? (
                      <span className="rounded bg-blue-500/90 px-1.5 py-0.5 text-[9px] font-mono font-semibold text-white">
                        REFERENCE
                      </span>
                    ) : shownFrame && shownFrame === schematicSrc ? (
                      <span className="rounded bg-zinc-600/90 px-1.5 py-0.5 text-[9px] font-mono font-semibold text-white">
                        SCHEMATIC
                      </span>
                    ) : null}
                  </div>

                  {plan.aspectRatio && (
                    <span className="absolute bottom-1.5 left-1.5 rounded bg-surface/90 px-1.5 py-0.5 text-xs tabular-nums">
                      {plan.aspectRatio}
                    </span>
                  )}

                  {shownFrame && shownFrame === frameSrc && plan.frame?.traceId && (
                    <span className="absolute bottom-1.5 right-1.5 flex items-center gap-1.5 rounded bg-surface/90 px-1.5 py-0.5">
                      <OutputRating
                        projectId={project.id}
                        output={{ kind: 'frame', id: plan.frame.id, traceId: plan.frame.traceId }}
                        compact
                      />
                      <TraceLink traceId={plan.frame.traceId} projectId={project.id} />
                      <DebugBundleLink
                        projectId={project.id}
                        output={{ kind: 'frame', id: plan.frame.id }}
                        compact
                      />
                    </span>
                  )}

                  {panelGenerating && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/60">
                      <span className="inline-flex items-center gap-1.5 rounded-md bg-surface/95 px-2 py-1 text-[10px] font-mono text-text-primary">
                        <Loader2 className="size-3 animate-spin" />
                        {panelJob?.status === 'queued' ? 'Queued…' : 'Generating…'}
                      </span>
                    </div>
                  )}
                </div>

                <div className="grid gap-2">
                  <label className="flex h-8 items-center gap-1.5 rounded-md border border-subtle bg-canvas px-2 text-xs text-text-secondary focus-within:ring-1 focus-within:ring-focus">
                    <span>Duration</span>
                    <input
                      type="number"
                      aria-label={`Plan ${idx + 1} duration`}
                      step="0.5"
                      min="0.5"
                      max="300"
                      value={plan.duration ?? 4.0}
                      onChange={(e) =>
                        onPatchPlan(plan.id, {
                          duration: Math.max(0.5, parseFloat(e.target.value) || 1.0),
                        })
                      }
                      className="w-10 bg-transparent text-right font-mono font-medium tabular-nums text-text-primary outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
                    />
                    <span>s</span>
                  </label>

                  <PanelTimingBadge
                    issue={timingIssues.find((issue) => issue.planId === plan.id)}
                    fps={project.fps}
                    onFit={(duration) => onPatchPlan(plan.id, { duration })}
                  />

                  <FrameProviderPicker
                    action="sketch generation"
                    option={frameModel.option}
                    loading={frameModel.loading}
                    options={frameModel.options}
                    onChange={frameModel.onChange}
                    style={frameModel.style}
                    onStyleChange={frameModel.onStyleChange}
                    hasComposition={false}
                    styleLabel="Sketch style"
                    actionButton={
                      <button
                        type="button"
                        onClick={() => void onGenerateFrame(plan)}
                        disabled={!frameModel.option || frameModel.option.disabled || panelGenerating}
                        className="inline-flex h-8 items-center justify-center gap-1.5 flex-1 rounded-l-md px-2 text-xs font-medium text-text-primary hover:bg-canvas disabled:opacity-40"
                      >
                        {panelGenerating ? (
                          <Loader2 className="size-3 animate-spin" />
                        ) : plan.frame ? (
                          <RefreshCw className="size-3" />
                        ) : (
                          <Sparkles className="size-3" />
                        )}
                        <span>{panelGenerating ? 'Drawing…' : plan.frame ? 'Redraw sketch' : 'Draw sketch'}</span>
                      </button>
                    }
                  />

                  {schematicSrc && !failedFrameUrls.has(schematicSrc) && (
                    <div className="flex items-center gap-2">
                      <img
                        src={schematicSrc}
                        alt={`Schematic of plan ${idx + 1} drawn from its shot spec`}
                        loading="lazy"
                        onError={() => onFrameError(schematicSrc)}
                        className="aspect-video w-16 rounded border border-subtle bg-canvas object-contain"
                      />
                    </div>
                  )}

                  <label className="inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-subtle px-2 text-xs text-text-secondary hover:bg-canvas focus-within:ring-1 focus-within:ring-focus">
                    <Upload aria-hidden="true" className="size-3" />
                    <span>Upload</span>
                    <input
                      type="file"
                      aria-label={`Upload sketch for plan ${idx + 1}`}
                      accept="image/png,image/jpeg,image/webp"
                      className="sr-only"
                      onChange={(event) => handleFrameFile(plan, event)}
                    />
                  </label>

                  {(plan.frameTakes?.length ?? 0) > 1 && (
                    <StoryboardFieldMenu
                      label="Select take"
                      options={plan.frameTakes?.map(({ id }, index) => ({ id, label: `Take ${index + 1}` })) ?? []}
                      value={plan.frame?.id ?? ''}
                      onChange={(id) => onSelectSketchTake(plan.id, id)}
                    />
                  )}
                </div>

                {(panelJob?.error || plan.frameError) && (
                  <div role="alert" className="col-span-full flex items-start gap-1 text-xs text-danger">
                    <AlertTriangle className="mt-0.5 size-3 shrink-0" />
                    <span className="min-w-0 break-words">{panelJob?.error || plan.frameError}</span>
                  </div>
                )}
              </div>

              <Tabs.Root defaultValue="shot">
                <Tabs.List aria-label="Plan details" className="flex flex-wrap gap-x-4 border-b border-subtle">
                  {[
                    ['shot', 'Shot & continuity'],
                    ['subjects', 'Subjects & reference'],
                  ].map(([value, label]) => (
                    <Tabs.Trigger
                      key={value}
                      value={value}
                      className="border-b-2 border-transparent py-1.5 text-xs font-medium text-text-muted hover:text-text-primary focus-visible:outline focus-visible:outline-focus data-[state=active]:border-text-primary data-[state=active]:text-text-primary"
                    >
                      {label}
                    </Tabs.Trigger>
                  ))}
                </Tabs.List>

                <Tabs.Content value="shot" className="space-y-4 pt-3">
                  <div className="grid grid-cols-2 items-start gap-3">
                    <label className="block min-w-0 space-y-1 text-xs text-text-muted">
                      <span>Action in frame</span>
                      <textarea
                        value={plan.action}
                        onChange={(event) => onPatchPlan(plan.id, { action: event.target.value })}
                        rows={3}
                        className={cn(inputClass, 'resize-y')}
                        placeholder="Describe the action the audience should see…"
                      />
                    </label>
                    <label className="block min-w-0 space-y-1 text-xs text-text-muted">
                      <span>Composition &amp; lighting</span>
                      <textarea
                        value={plan.notes ?? ''}
                        onChange={(event) => onPatchPlan(plan.id, { notes: event.target.value })}
                        rows={3}
                        className={cn(inputClass, 'resize-y')}
                        placeholder="Lighting, depth of field, continuity…"
                      />
                    </label>
                  </div>

                  <section className="space-y-2 border-t border-subtle pt-3">
                    <h3 className="flex items-center gap-1.5 text-xs font-semibold">
                      <Camera aria-hidden className="size-3.5" />
                      Camera direction
                    </h3>
                    <div className="grid grid-cols-[1.4fr_.85fr_1fr] gap-2">
                      <div className="min-w-0 space-y-1">
                        <p className="mb-1 text-xs text-text-muted">Framing</p>
                        <StoryboardFieldMenu
                          label="Viewpoint"
                          value={plan.viewpoint ?? 'standard'}
                          options={[
                            { id: 'standard', label: 'Standard' },
                            { id: 'pov', label: 'Point of view' },
                            { id: 'ots', label: 'Over the shoulder' },
                          ]}
                          onChange={(value) =>
                            onPatchPlan(plan.id, {
                              viewpoint: value as ShotPlan['viewpoint'],
                              viewpointSubject: value === 'standard' ? undefined : plan.viewpointSubject,
                            })
                          }
                        />
                        <StoryboardFieldMenu
                          label="Framing"
                          value={plan.shotSize ?? 'WS'}
                          options={SHOT_SIZES.map((id) => ({ id, label: FRAMING_LABELS[id] }))}
                          onChange={(shotSize) => onPatchPlan(plan.id, { shotSize })}
                        />
                      </div>

                      <div className="min-w-0">
                        <p className="mb-1 text-xs text-text-muted">Lens</p>
                        <StoryboardFieldMenu
                          label="Lens"
                          value={plan.lens || 'unspecified'}
                          options={[
                            { id: 'unspecified', label: 'Unspecified' },
                            ...menuOptions([...new Set([...LENS_OPTIONS, ...(plan.lens ? [plan.lens] : [])])]),
                          ]}
                          onChange={(lens) => onPatchPlan(plan.id, { lens: lens === 'unspecified' ? undefined : lens })}
                        />
                      </div>

                      <div className="min-w-0">
                        <p className="mb-1 text-xs text-text-muted">Movement</p>
                        <StoryboardFieldMenu
                          label="Movement"
                          value={plan.movement || 'unspecified'}
                          options={[
                            { id: 'unspecified', label: 'Unspecified' },
                            ...menuOptions([
                              ...new Set([...MOVEMENT_OPTIONS, ...(plan.movement ? [plan.movement] : [])]),
                            ]),
                          ]}
                          onChange={(movement) =>
                            onPatchPlan(plan.id, { movement: movement === 'unspecified' ? undefined : movement })
                          }
                        />
                      </div>
                    </div>
                  </section>

                  <div className="space-y-3 border-t border-subtle pt-3">
                    <p className="text-xs text-text-muted">covers: {plan.beatIds?.join(', ') || '—'}</p>
                    {(
                      [
                        ['look', 'Look', 'Looks screen-left'],
                        ['viewpointSubject', 'Viewpoint subject', 'Wearer or shoulder'],
                        ['lookTarget', 'Look target', 'The door'],
                        ['travel', 'Travel', 'Runs screen-right, or still'],
                      ] as const
                    ).map(([field, label, placeholder]) => (
                      <label key={field} className="block space-y-1 text-xs text-text-muted">
                        <span>{label}</span>
                        <input
                          value={plan[field] ?? ''}
                          maxLength={field === 'lookTarget' ? 160 : 80}
                          onChange={(event) => onPatchPlan(plan.id, { [field]: event.target.value })}
                          className={inputClass}
                          placeholder={placeholder}
                        />
                      </label>
                    ))}
                    <div className="space-y-1">
                      <p className="text-xs text-text-muted">Audio Cut</p>
                      <StoryboardFieldMenu
                        label="Audio Cut"
                        value={plan.transition || 'Cut'}
                        options={menuOptions([...new Set([...PANEL_TRANSITIONS, ...(plan.transition ? [plan.transition] : [])])])}
                        onChange={(transition) => onPatchPlan(plan.id, { transition })}
                      />
                    </div>
                  </div>
                </Tabs.Content>

                <Tabs.Content value="subjects" className="pt-3">
                  <div className="space-y-1.5">
                    <label className="text-xs text-text-muted flex items-center gap-1">
                      <ImageIcon className="size-2.5" />
                      <span>Reference Image</span>
                      <span className="text-[9px] text-text-muted opacity-70">(input)</span>
                    </label>
                    <div className="flex items-center gap-1.5">
                      {imageAssetVariants.length > 0 && (
                        <ReferenceAssetPicker
                          assets={imageAssetVariants}
                          value={imageAssetVariants.find((variant) => variant.url === plan.reference)?.id}
                          projectId={project.id}
                          onChange={(variant) => {
                            const [assetId, variantId] = variant?.id.split(':') ?? [];
                            onPatchPlan(plan.id, {
                              reference: variant?.url,
                              referenceAssetId: assetId,
                              referenceVariantId: variantId,
                            });
                          }}
                        />
                      )}
                      <input
                        type="text"
                        value={plan.reference ?? ''}
                        onChange={(event) =>
                          onPatchPlan(plan.id, {
                            reference: event.target.value,
                            referenceAssetId: undefined,
                            referenceVariantId: undefined,
                          })
                        }
                        placeholder="Sketch path or https://…"
                        className="flex-1 min-w-0 h-7 rounded-lg border border-subtle bg-canvas px-2 text-xs text-text-primary placeholder:text-text-muted focus:border-text-primary focus:outline-none truncate"
                      />
                    </div>

                    {castAssets.length > 0 && (
                      <section aria-label="Subjects in frame" className="space-y-2 pt-2">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-xs font-semibold">Subjects in frame</h3>
                          {plan.subjectAssetIds?.length ? (
                            <button
                              type="button"
                              onClick={() => onPatchPlan(plan.id, { subjectAssetIds: undefined })}
                              className="text-xs text-text-muted underline underline-offset-2 hover:text-text-primary"
                            >
                              Use all subjects
                            </button>
                          ) : (
                            <span className="text-xs text-text-muted">Using all available subjects</span>
                          )}
                        </div>
                        <p className="text-xs text-text-muted">
                          Select the subjects visible in this plan to narrow the frame references.
                        </p>
                        <ul className="grid grid-cols-2 gap-2">
                          {castAssets.map(({ asset, variant }) => {
                            const selected = plan.subjectAssetIds?.includes(asset.id) ?? false;
                            const src = resolveMediaPreviewSrc(project.id, variant?.media?.mediaUrl);
                            return (
                              <li key={asset.id} className="min-w-0">
                                <button
                                  type="button"
                                  aria-pressed={selected}
                                  onClick={() => togglePlanSubject(plan, asset.id)}
                                  className="flex w-full items-center gap-2 rounded-md border border-subtle px-2 py-1.5 text-left hover:bg-canvas focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-focus"
                                >
                                  <span className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-md border border-subtle bg-canvas text-text-muted">
                                    {src && !failedFrameUrls.has(src) ? (
                                      <img
                                        src={src}
                                        alt=""
                                        loading="lazy"
                                        className="size-full object-cover"
                                        onError={() => onFrameError(src)}
                                      />
                                    ) : (
                                      <UserRound className="size-4" />
                                    )}
                                  </span>
                                  <span className="min-w-0 flex-1 truncate text-xs font-medium">{asset.name}</span>
                                  {selected && <Check className="size-4 shrink-0" />}
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      </section>
                    )}
                  </div>
                </Tabs.Content>
              </Tabs.Root>
            </div>
          );
        })()
      ) : (
        <form
          className="space-y-4 py-1"
          onSubmit={(event) => {
            if (event.target !== event.currentTarget) return;
            event.preventDefault();
            void onRunPlanner('breakdown', draftPrompt.trim() || undefined);
          }}
        >
          <label className="block space-y-1.5 text-xs font-medium">
            <span>
              Direction <span className="font-normal text-text-muted">(optional)</span>
            </span>
            <textarea
              aria-label="Scene draft direction"
              rows={3}
              maxLength={2000}
              value={draftPrompt}
              onChange={(event) => onDraftPromptChange(event.target.value)}
              placeholder="What should the sequence emphasize?"
              className={inputClass}
            />
          </label>
          <div className="flex flex-wrap items-end gap-2">
            <div className="w-24 space-y-1 text-xs text-text-muted">
              <span>Aspect ratio</span>
              <StoryboardFieldMenu
                label="Aspect ratio"
                value={aspectRatio}
                options={menuOptions(ASPECT_RATIOS)}
                onChange={onAspectRatioChange}
              />
            </div>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="quiet"
                disabled={generation.running || isSaving}
                onClick={() => onAddPlan({ index: 0, ratio: aspectRatio })}
              >
                Add blank
              </Button>
              <StoryboardTextSettings
                action="scene breakdown"
                model={breakdownModel}
                actionButton={
                  <Button
                    type="submit"
                    size="sm"
                    variant="ghost"
                    disabled={generation.running || !breakdownModel.available || isSaving}
                  >
                    {generation.running ? <Loader2 className="animate-spin" /> : <Sparkles />}
                    {generation.running ? 'Drafting…' : 'Draft plans from scene'}
                  </Button>
                }
              />
            </div>
          </div>
          {generation.running && plannerAction === 'breakdown' && (
            <GenerationFeedback {...generation} onStop={generation.stop} />
          )}
        </form>
      )}
    </div>
  );
}
