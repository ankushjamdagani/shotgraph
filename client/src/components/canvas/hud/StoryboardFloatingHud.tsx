import { rehearsalCameraFrames } from '../../../../../server/src/services/rehearsalContext';
import { boardCuts } from '../../../../../server/src/domain/cutContinuity';
import { CutChip } from './CutChip';
import { computeStyleHash } from '../../../../../server/src/domain/styleTreatment';
import { selectedPanelPrevis } from '../../../../../server/src/domain/variantFamilies';
import { describeStagingDirection, effectiveDirection, filmCameraApproach } from '../../../../../server/src/domain/direction';
import { Popover, Tabs } from 'radix-ui';
import { Fragment, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  ASPECT_RATIOS,
  canonicalAspectRatio,
} from '../../../../../server/src/domain/aspectRatio';
import { resolveMediaPreviewSrc, storyboardAspectRatio } from '../../../utils/storyboardPreview';
import { findSceneScript } from './ScreenplayNavigation';
import {
  compileScriptAction,
  compileScriptDialogue,
} from '../../../../../server/src/domain/screenplay';
import {
  addAngle, coverageStacks, COVERAGE_ROLES, inCut, makeDefault, validateCoverage,
  PANEL_TRANSITIONS,
  SHOT_SIZES,
  isStoryboardFrameStale,
  type StoryboardPanel,
} from '../../../../../server/src/domain/storyboard';
import type { FilmProject, NodeDirection, VersionNode } from '../../../types';
import { ApiError, apiFetch } from '../../../services/api';
import { toast } from '../../../services/toastService';
import { createPanelPrevis } from '../../../services/createPanelPrevis';
import { previsAllPanels, resumePrevisBatch, type PrevisBatchProgress } from '../../../services/previsAllPanels';
import { useAppliedDrafts, useSkillGeneration } from '../../../services/useSkillGeneration';
import { useHudDraft } from '../graph/HudDraftContext';
import { DebugBundleLink, GenerationFeedback, OutputRating, TraceLink } from '../../ui/generation-feedback';
import { cn } from '../../ui/cn';
import { InlineRename } from '../../ui/inline-rename';
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../ui/dropdown-menu';
import { Button } from '../../ui/button';
import { FrameProviderPicker } from './FrameProviderPicker';
import { StoryboardFieldMenu, StoryboardMenu, StoryboardMenuContent, StoryboardMenuContext, StoryboardTextSettings } from './StoryboardGenerationSettings';
import { schematicUrl } from '../../../utils/shotBundleView';
import { useStoryboardFrameModels, useStoryboardTextModels } from './useStoryboardModels';
import { NodeAssetsTab } from '../../assets/NodeAssetsTab';
import { resolveClientNodeAssets } from '../../../utils/resolveClientAssets';
import { PanelTimingBadge } from './PanelTimingBadge';
import { dialogueFit } from '../../../../../server/src/domain/dialogueFit';
import {
  AlertCircle,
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
  PanelsTopLeft,
  Pencil,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
  UserRound,
  X,
} from 'lucide-react';

type PanelGap = { index: number; previous?: StoryboardPanel; next?: StoryboardPanel; ratio: string };
const menuOptions = (values: readonly string[]) => values.map((id) => ({ id, label: id }));

type StoryboardTab = 'panels' | 'assets' | 'direction';

const FRAMING_LABELS = { EWS: 'Extreme wide shot', WS: 'Wide shot', MS: 'Medium shot', MCU: 'Medium close-up', CU: 'Close-up', ECU: 'Extreme close-up', Insert: 'Insert' };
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
const PACING_SUGGESTIONS = ['Tight & urgent', 'Measured', 'Lingering & still', 'Building tension'];
const MOOD_SUGGESTIONS = ['Tense & claustrophobic', 'Warm & nostalgic', 'Cold & clinical', 'Electric dusk'];

interface PanelFrameJobState {
  jobId: string;
  status: 'queued' | 'running' | 'complete' | 'failed';
  error?: string;
}

interface ReferenceAsset {
  id: string;
  label: string;
  url: string;
}

function ReferenceAssetPicker({ assets, value, projectId, onChange }: {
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
    <Popover.Root open={open} onOpenChange={(next) => { setOpen(next); if (!next) setQuery(''); }}>
      <Popover.Trigger asChild>
        <button type="button" aria-label="Pick a reference asset" title={selected?.label}
          className="flex h-7 w-32 shrink-0 items-center justify-between gap-1 rounded-md border border-subtle bg-canvas px-2 text-xs focus-visible:outline focus-visible:outline-focus">
          <span className="truncate">{selected?.label ?? 'Pick asset'}</span>
          <ChevronDown aria-hidden className="size-3 shrink-0" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content data-preserve-canvas-draft aria-label="Reference assets" align="start" sideOffset={4}
          className="z-[100] w-64 max-w-[90vw] rounded-lg border border-subtle bg-surface p-2 shadow-lg">
          <input aria-label="Search reference assets" placeholder="Search assets" value={query}
            onChange={(event) => setQuery(event.target.value)} className={inputClass} />
          <ul className="mt-1 max-h-48 overflow-y-auto">
            {results.map((asset) => {
              const src = resolveMediaPreviewSrc(projectId, asset.url);
              return (
                <li key={asset.id}>
                  <button type="button" aria-pressed={asset.id === value} onClick={() => choose(asset)}
                    className="flex w-full items-center gap-2 rounded-md p-1.5 text-left text-xs hover:bg-canvas focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-focus">
                    <span className="relative grid size-7 shrink-0 place-items-center overflow-hidden rounded-md bg-canvas">
                      <ImageIcon aria-hidden className="size-3 text-text-muted" />
                      {src && <img src={src} alt="" loading="lazy" className="absolute inset-0 size-full object-cover"
                        onError={(event) => { event.currentTarget.hidden = true; }} />}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{asset.label}</span>
                    {asset.id === value && <Check aria-hidden className="size-3 shrink-0" />}
                  </button>
                </li>
              );
            })}
          </ul>
          {results.length === 0 && <p role="status" className="px-2 py-2 text-xs text-text-muted">No matching assets</p>}
          {selected && (
            <button type="button" onClick={() => choose()} className="mt-1 rounded px-2 py-1 text-xs text-text-muted hover:text-text-primary">
              Clear reference
            </button>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const fieldLabelClass = 'block text-[10px] font-mono uppercase tracking-wider text-text-muted';
const inputClass =
  'w-full px-2.5 py-1.5 rounded-lg bg-canvas border border-subtle text-xs text-text-primary placeholder:text-text-muted focus:border-text-primary focus:outline-none transition';

function cleanDirection(direction: NodeDirection, guardsDraft: string): NodeDirection {
  const next: NodeDirection = {};
  for (const key of ['mood', 'tone', 'pacing', 'notes'] as const) {
    const val = direction[key];
    if (typeof val === 'string' && val.trim()) next[key] = val.trim();
  }
  if (typeof direction.monochrome === 'boolean') next.monochrome = direction.monochrome;
  const guards = guardsDraft
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (guards.length > 0) next.negativeGuards = guards;
  return next;
}

function normalizePanelPayload(panel: StoryboardPanel): StoryboardPanel {
  const next: StoryboardPanel = {
    id: panel.id,
    beat: panel.beat ?? '',
    notes: panel.notes ?? '',
  };
  if (panel.coverageGroupId) next.coverageGroupId = panel.coverageGroupId;
  if (panel.coverage) next.coverage = panel.coverage;
  if (panel.coverageDefault) next.coverageDefault = true;
  if (panel.aspectRatio) next.aspectRatio = panel.aspectRatio;
  if (panel.label?.trim()) next.label = panel.label.trim();
  if (panel.viewpoint) next.viewpoint = panel.viewpoint;
  if (panel.viewpointSubject?.trim()) next.viewpointSubject = panel.viewpointSubject.trim();
  if (panel.shotSize?.trim()) next.shotSize = panel.shotSize.trim();
  if (panel.lens?.trim()) next.lens = panel.lens.trim();
  if (panel.movement?.trim()) next.movement = panel.movement.trim();
  if (panel.dialogueCue?.trim()) next.dialogueCue = panel.dialogueCue.trim();
  if (panel.transition?.trim()) next.transition = panel.transition.trim();
  if (panel.beatIds) next.beatIds = panel.beatIds;
  if (panel.continuityBreaks?.length) next.continuityBreaks = panel.continuityBreaks;
  if (panel.lookTarget?.trim()) next.lookTarget = panel.lookTarget.trim();
  if (panel.travel?.trim()) next.travel = panel.travel.trim();
  if (panel.look?.trim()) next.look = panel.look.trim();
  if (typeof panel.duration === 'number' && panel.duration > 0) next.duration = panel.duration;
  if (panel.reference?.trim()) next.reference = panel.reference.trim();
  if (panel.referenceAssetId?.trim()) next.referenceAssetId = panel.referenceAssetId.trim();
  if (panel.referenceVariantId?.trim()) next.referenceVariantId = panel.referenceVariantId.trim();
  if (panel.subjectAssetIds && panel.subjectAssetIds.length > 0) {
    next.subjectAssetIds = Array.from(new Set(panel.subjectAssetIds));
  }
  return next;
}

interface StoryboardFloatingHudProps {
  node: VersionNode;
  project: FilmProject;
  onUpdateProject: (project: FilmProject) => void;
  onClose: () => void;
  onOpenAsset?: (assetId: string) => void;
  onFocusNode?: (nodeId: string, tab?: string) => void;
  focusPanelId?: string;
}

export function StoryboardFloatingHud({
  node,
  project,
  onUpdateProject,
  onClose,
  onOpenAsset,
  onFocusNode,
  focusPanelId,
}: StoryboardFloatingHudProps) {
  const [activeTab, setActiveTab] = useState<StoryboardTab>('panels');

  const initialPanels = useMemo(() => node.storyboardPanels ?? [], [node.storyboardPanels]);
  const initialAspectRatio = useMemo(
    () =>
      storyboardAspectRatio(node.artifacts.metadata?.aspectRatio, project.aspectRatio),
    [node.artifacts?.metadata?.aspectRatio, project.aspectRatio],
  );
  const savedDirection = useMemo<NodeDirection>(() => node.direction ?? {}, [node.direction]);
  const savedGuardsText = useMemo(
    () => (node.direction?.negativeGuards ?? []).join(', '),
    [node.direction],
  );

  const [failedFrameUrls, setFailedFrameUrls] = useState<Set<string>>(() => new Set());
  const [panels, setPanels] = useState<StoryboardPanel[]>(initialPanels);
  const [aspectRatio, setAspectRatio] = useState<string>(initialAspectRatio);
  const [directionDraft, setDirectionDraft] = useState<NodeDirection>(savedDirection);
  const [guardsDraft, setGuardsDraft] = useState(savedGuardsText);

  const [refinePrompt, setRefinePrompt] = useState('');
  const [copied, setCopied] = useState(false);
  const [copyIssue, setCopyIssue] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveIssue, setSaveIssue] = useState<{ message: string; conflict?: boolean }>();
  const [plannerInstruction, setPlannerInstruction] = useState<string>();
  const [plannerIssueDismissed, setPlannerIssueDismissed] = useState(false);
  const [plannerGap, setPlannerGap] = useState<PanelGap>();
  const [openGap, setOpenGap] = useState<number>();
  const [gapRatio, setGapRatio] = useState<string>();
  const [gapPrompt, setGapPrompt] = useState('');
  const [activeMenu, setActiveMenu] = useState<string | null>(null);
  const [plannerAction, setPlannerAction] = useState<'insert' | 'refine' | 'breakdown'>('breakdown');
  const [draftPrompt, setDraftPrompt] = useState('');
  const [justApplied, setJustApplied] = useState(false);
  const [spawningPanelId, setSpawningPanelId] = useState<string | null>(null);
  const [spawningShotPanelId, setSpawningShotPanelId] = useState<string | null>(null);
  const [previsBatch, setPrevisBatch] = useState<Record<string, PrevisBatchProgress> | null>(null);
  const [startingFrames, setStartingFrames] = useState(false);
  const [keyframeBatchPreview, setKeyframeBatchPreview] = useState<Array<{
    panelId: string;
    shotId?: string;
    willCreateShot: boolean;
    ends: ('start' | 'end')[];
  }>>([]);
  const [keyframeBatchJob, setKeyframeBatchJob] = useState<{
    jobId: string;
    status: 'queued' | 'running' | 'complete' | 'failed';
    completed?: number;
    total?: number;
    error?: string;
  } | null>(null);
  const [staleFrames, setStaleFrames] = useState<Record<string, string>>({});
  const [frameSelections, setFrameSelections] = useState<Record<string, string>>({});
  const [panelJobs, setPanelJobs] = useState<Record<string, PanelFrameJobState>>({});
  const frameModels = useStoryboardFrameModels(project.id);
  const textModels = useStoryboardTextModels(node.modelEngine, node.modelName);
  const breakdownModel = textModels('breakdown');
  const refineModel = textModels('refine');
  const generation = useSkillGeneration(
    (plannerAction === 'refine' ? refineModel.engine : breakdownModel.engine) ?? 'antigravity-cli', 'script',
  );
  const drafts = useAppliedDrafts();

  const sceneParent = project.nodes[node.parentId ?? ''];
  const parentSceneNode = sceneParent?.stage === 'scene' ? sceneParent : undefined;
  const productionScene = project.scenes.find((scene) => scene.id === parentSceneNode?.sceneId);
  const linkedScriptScene = findSceneScript(project, parentSceneNode)?.artifacts.scenes?.find(
    (scene) => scene.id === parentSceneNode?.artifacts.scriptSceneId,
  );

  const inheritedDirection = useMemo(
    () => effectiveDirection(project, { ...node, direction: undefined }),
    [node, project],
  );

  const imageAssetVariants = useMemo(
    () =>
      Object.values(project.assets ?? {}).flatMap((asset) =>
        asset.variants
          .filter(
            (v) => v.media?.mediaUrl && /\.(png|jpe?g|webp|gif|svg)$/i.test(v.media.mediaUrl),
          )
          .map((v) => ({
            id: `${asset.id}:${v.id}`,
            label: `${asset.name} (${v.label})`,
            url: v.media!.mediaUrl,
          })),
      ),
    [project.assets],
  );

  const [expandedGroup, setExpandedGroup] = useState(initialPanels.find(panel => panel.id === focusPanelId)?.coverageGroupId);
  const [coverageTarget, setCoverageTarget] = useState<string>();
  const [suggestion, setSuggestion] = useState<{ source: StoryboardPanel; angles: StoryboardPanel[]; draftId?: string }>();
  const stacks = coverageStacks(panels);
  const cutPanels = stacks.map(stack => stack[0]);
  const totalDuration = cutPanels.reduce((seconds, panel) => seconds + (panel.duration ?? 4), 0);

  const [rename, setRename] = useState<{ panelId: string; value: string } | null>(null);
  const [selectedPanelId, setSelectedPanelId] = useState<string | null>(
    () => focusPanelId ?? initialPanels.find(inCut)?.id ?? null,
  );
  // Selection falls back to the first panel when the selected one is removed or replaced.
  const selectedIndex = panels.indexOf(panels.find(panel => panel.id === selectedPanelId) ?? cutPanels[0]);
  const selectedPanel = panels[selectedIndex];
  const selectedStack = stacks.findIndex(stack => stack.includes(selectedPanel));
  const thumbnailStripRef = useRef<HTMLDivElement>(null);
  const revealThumbnail = (panelId: string) => requestAnimationFrame(() => {
    thumbnailStripRef.current
      ?.querySelector<HTMLElement>(`[data-panel-id="${CSS.escape(panelId)}"]`)
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });
  const selectPanel = (panelId: string) => {
    setRename(null);
    setSelectedPanelId(panelId);
    revealThumbnail(panelId);
  };

  useEffect(() => {
    if (!focusPanelId || !initialPanels.some((panel) => panel.id === focusPanelId)) return;
    setActiveTab('panels');
    setSelectedPanelId(focusPanelId);
    setExpandedGroup(initialPanels.find(panel => panel.id === focusPanelId)?.coverageGroupId);
    const frame = revealThumbnail(focusPanelId);
    return () => cancelAnimationFrame(frame);
  }, [focusPanelId, node.id]);

  const sceneBudgetSec =
    parentSceneNode?.plannedDurationSec ?? productionScene?.targetDurationSec ?? undefined;

  // The approved snapshots are immutable. Reuse their plans while typing and reordering draft panels.
  const cameraFrames = useMemo(() => {
    const cache = new WeakMap<object, ReturnType<typeof rehearsalCameraFrames>>();
    return (snapshot: Parameters<typeof rehearsalCameraFrames>[0]) => {
      if (!cache.has(snapshot)) cache.set(snapshot, rehearsalCameraFrames(snapshot));
      return cache.get(snapshot);
    };
  }, []);
  const cuts = useMemo(() => {
    const board = { ...node, storyboardPanels: panels };
    return boardCuts({ ...project, nodes: { ...project.nodes, [node.id]: board } }, board, cameraFrames);
  }, [project, node, panels, cameraFrames]);
  const timingIssues = useMemo(() => dialogueFit(project, node.id, panels), [project, node.id, panels]);

  const isPanelsDirty = useMemo(() => {
    const normalizedCurrent = panels.map(normalizePanelPayload);
    const normalizedSaved = (node.storyboardPanels ?? []).map(normalizePanelPayload);
    return (
      JSON.stringify(normalizedCurrent) !== JSON.stringify(normalizedSaved) ||
      aspectRatio !== initialAspectRatio
    );
  }, [aspectRatio, initialAspectRatio, node.storyboardPanels, panels]);

  const isDirectionDirty = useMemo(
    () =>
      JSON.stringify(cleanDirection(directionDraft, guardsDraft)) !==
      JSON.stringify(cleanDirection(savedDirection, savedGuardsText)),
    [directionDraft, guardsDraft, savedDirection, savedGuardsText],
  );

  const isDirty = isPanelsDirty || isDirectionDirty || Object.keys(frameSelections).length > 0;
  const dirtyRef = useRef(isDirty);
  dirtyRef.current = isDirty;
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  const savedPanelsKey = useMemo(
    () => JSON.stringify(node.storyboardPanels ?? []),
    [node.storyboardPanels],
  );

  useEffect(() => {
    if (!dirtyRef.current) {
      setPanels(node.storyboardPanels ?? []);
      return;
    }
    const savedPanels = new Map(node.storyboardPanels?.map((panel) => [panel.id, panel]));
    setPanels((items) => items.map((panel) => {
      const saved = savedPanels.get(panel.id);
      if (!saved) return panel;
      return {
        ...panel,
        frame: frameSelections[panel.id] ? panel.frame : saved.frame,
        frameTakes: saved.frameTakes,
        frameError: saved.frameError,
        linkedPrevisId: saved.linkedPrevisId,
        linkedShotId: saved.linkedShotId,
      };
    }));
  }, [savedPanelsKey]);

  const castAssets = useMemo(
    () => resolveClientNodeAssets(project, node.id).active,
    [node.id, project],
  );

  useEffect(() => {
    const controller = new AbortController();
    void apiFetch(`/api/projects/${project.id}/nodes/${node.id}/storyboard-frame-status?${new URLSearchParams({ aspectRatio })}`, {
      signal: controller.signal, errorToast: false,
    }).then(async (response) => {
      if (!response.ok) return;
      const data = await response.json();
      if (!controller.signal.aborted) setStaleFrames(data.staleFrames ?? {});
    }).catch(() => {});
    return () => controller.abort();
  }, [project.id, project.revision, node.id, aspectRatio]);

  useEffect(() => {
    if (!panels.length) {
      setKeyframeBatchPreview([]);
      return;
    }
    const controller = new AbortController();
    void apiFetch(`/api/projects/${project.id}/nodes/${node.id}/keyframes/batch-preview?scope=default`, {
      signal: controller.signal, errorToast: false,
    }).then(async (response) => {
      if (!response.ok) return;
      const data = await response.json();
      if (!controller.signal.aborted) {
        setKeyframeBatchPreview(Array.isArray(data.panels) ? data.panels : []);
      }
    }).catch(() => {});
    return () => controller.abort();
  }, [project.id, project.revision, node.id, panels.length]);

  useEffect(() => {
    const controller = new AbortController();
    void resumePrevisBatch(project.id, node.id, {
      signal: controller.signal,
      onProject: onUpdateProject,
      onProgress: (progress) => {
        setPrevisBatch((previous) => ({ ...(previous ?? {}), [progress.panelId]: progress }));
        if (progress.status === 'failed') showPanelIssue(progress.panelId, progress.error ?? 'Could not prepare Previs.');
      },
    }).catch(() => {});
    return () => controller.abort();
  }, [project.id, node.id]);

  const styleHash = useMemo(() => computeStyleHash(project.styleTokens), [project.styleTokens]);
  const frameIsOutdated = (panel: StoryboardPanel) =>
    Boolean(panel.frame && staleFrames[panel.id] === panel.frame.id) ||
    isStoryboardFrameStale(panel, { aspectRatio: panel.aspectRatio ?? aspectRatio, styleHash });

  const singleJobsRunning = Object.values(panelJobs).some(
    (job) => job.status === 'queued' || job.status === 'running',
  );

  const persistStoryboard = async (): Promise<boolean> => {
    if (singleJobsRunning) {
      setSaveIssue({ message: 'Wait for frame generation to finish, then try Apply again.' });
      return false;
    }
    setSaveIssue(undefined);
    setIsSaving(true);
    try {
      const cleanedDir = cleanDirection(directionDraft, guardsDraft);
      const appliedDrafts = drafts.list();
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}`, {
        method: 'PATCH',
        errorToast: false,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          storyboardPanels: panels.map(normalizePanelPayload),
          storyboardFrameSelections: frameSelections,
          direction: cleanedDir,
          artifacts: {
            ...node.artifacts,
            metadata: {
              ...(node.artifacts?.metadata || {}),
              aspectRatio: canonicalAspectRatio(aspectRatio) ?? aspectRatio,
            },
          },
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
      setFrameSelections({});
      setJustApplied(true);
      setTimeout(() => setJustApplied(false), 2000);
      return true;
    } catch (err) {
      console.error('Failed to save storyboard HUD:', err);
      setSaveIssue({
        message: err instanceof Error ? err.message : 'The service did not confirm the save.',
        conflict: err instanceof ApiError && err.status === 409,
      });
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  useHudDraft(isDirty, persistStoryboard, { reviewOnClose: true });

  const handleCancel = () => {
    setSaveIssue(undefined);
    drafts.clear();
    setPanels(node.storyboardPanels ?? []);
    setFrameSelections({});
    setAspectRatio(initialAspectRatio);
    setDirectionDraft(savedDirection);
    setGuardsDraft(savedGuardsText);
    generation.stop();
  };

  const patchPanel = (id: string, changes: Partial<StoryboardPanel>) => {
    setPanels((items) =>
      items.map((item) => (item.id === id ? { ...item, ...changes } : item)),
    );
  };

  const showPanelIssue = (panelId: string, error: string) => setPanelJobs((previous) => ({
    ...previous,
    [panelId]: { jobId: previous[panelId]?.jobId ?? '', status: 'failed', error },
  }));

  const pollPanelFrameJob = async (panelId: string, jobId: string): Promise<'complete' | 'failed' | undefined> => {
    for (let attempt = 0; attempt < 240; attempt += 1) {
      await sleep(attempt === 0 ? 300 : 1200);
      if (!aliveRef.current) return;
      let data;
      try {
        const response = await apiFetch(
          `/api/projects/${project.id}/nodes/${node.id}/storyboard-jobs/${jobId}`,
          { errorToast: false, signal: AbortSignal.timeout(15_000) },
        );
        data = await response.json();
        if (!data.job?.status) throw new Error('Could not check frame generation.');
      } catch (error) {
        if (!aliveRef.current) return;
        const message = error instanceof Error ? error.message : 'Could not check frame generation.';
        setPanelJobs((previous) => ({
          ...previous,
          [panelId]: { jobId, status: 'failed', error: message },
        }));
        return 'failed';
      }
      if (!aliveRef.current) return;
      const job = data.job;
      setPanelJobs((previous) => ({
        ...previous,
        [panelId]: { jobId, status: job.status, error: job.error || (job.status === 'failed' ? 'Frame generation failed.' : undefined) },
      }));
      if (job.status === 'complete') {
        if (data.project) onUpdateProject(data.project);
        setPanelJobs((previous) => {
          const next = { ...previous };
          delete next[panelId];
          return next;
        });
        return 'complete';
      }
      if (job.status === 'failed') {
        if (data.project) onUpdateProject(data.project);
        return 'failed';
      }
    }
    setPanelJobs((previous) => ({
      ...previous,
      [panelId]: { jobId, status: 'failed', error: 'Generation timed out.' },
    }));
    return 'failed';
  };

  const handleGenerateFrame = async (panel: StoryboardPanel): Promise<'complete' | 'failed' | undefined> => {
    const { option, style } = frameModels(panel);
    if (!option || option.disabled) return;
    if (isDirectionDirty) {
      showPanelIssue(panel.id, 'Apply Direction changes before drawing a sketch.');
      return;
    }
    const existingJob = panelJobs[panel.id];
    if (
      (existingJob && (existingJob.status === 'queued' || existingJob.status === 'running'))
    ) {
      return;
    }
    if (!(node.storyboardPanels ?? []).some((saved) => saved.id === panel.id)) {
      showPanelIssue(panel.id, 'Apply this panel before drawing a sketch.');
      return;
    }
    const savedInput = normalizePanelPayload(panel);
    const panelSnapshot = {
      label: savedInput.label ?? null,
      beat: savedInput.beat,
      viewpoint: savedInput.viewpoint ?? null,
      viewpointSubject: savedInput.viewpointSubject ?? null,
      shotSize: savedInput.shotSize ?? null,
      lens: savedInput.lens ?? null,
      movement: savedInput.movement ?? null,
      dialogueCue: savedInput.dialogueCue ?? null,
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
        `/api/projects/${project.id}/nodes/${node.id}/storyboard-panels/${panel.id}/frames`,
        {
          method: 'POST',
          errorToast: false,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            providerId: option.providerId,
            modelId: option.modelId,
            workflowId: option.workflowId,
            requestId: crypto.randomUUID(),
            style,
            aspectRatio: panel.aspectRatio ?? aspectRatio,
            panelSnapshot,
          }),
        },
      );
      const data: any = await response.json().catch(() => ({}));
      if (!response.ok || !data.job) {
        showPanelIssue(panel.id, data.error || 'Could not start sketch generation.');
        return;
      }
      setPanelJobs((previous) => ({
        ...previous,
        [panel.id]: { jobId: data.job.id, status: 'queued' },
      }));
      return pollPanelFrameJob(panel.id, data.job.id);
    } catch (error) {
      console.error('Failed to start sketch generation:', error);
      showPanelIssue(panel.id, error instanceof Error ? error.message : 'Could not start sketch generation.');
    }
  };

  const handleImportFrame = async (panel: StoryboardPanel, file: File) => {
    if (!node.storyboardPanels?.some((saved) => saved.id === panel.id)) {
      showPanelIssue(panel.id, 'Apply this panel before importing a frame.');
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      showPanelIssue(panel.id, 'Frame image must be under 12 MB.');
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
        `/api/projects/${project.id}/nodes/${node.id}/storyboard-panels/${panel.id}/import`,
        {
          method: 'POST',
          errorToast: false,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ base64 }),
        },
      );
      const data: any = await response.json().catch(() => ({}));
      if (!response.ok || !data.frame) {
        showPanelIssue(panel.id, data.error || 'Could not import frame.');
        return;
      }
      if (data.project) onUpdateProject(data.project);
      setPanelJobs((previous) => {
        const next = { ...previous };
        delete next[panel.id];
        return next;
      });
    } catch (error) {
      console.error('Failed to import storyboard frame:', error);
      showPanelIssue(panel.id, error instanceof Error ? error.message : 'Could not import frame.');
    }
  };

  const handleFrameFile = (panel: StoryboardPanel, event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) void handleImportFrame(panel, file);
  };

  const togglePanelSubject = (panel: StoryboardPanel, assetId: string) => {
    const current = panel.subjectAssetIds ?? [];
    const next = current.includes(assetId)
      ? current.filter((id) => id !== assetId)
      : [...current, assetId];
    patchPanel(panel.id, { subjectAssetIds: next.length > 0 ? next : undefined });
  };

  const movePanel = (index: number, direction: -1 | 1) => {
    const moved = panels[index];
    if (moved) revealThumbnail(moved.id);
    setPanels((items) => {
      const updated = coverageStacks(items);
      const from = updated.findIndex(stack => stack.includes(moved));
      const target = from + direction;
      if (from < 0 || !updated[target]) return items;
      [updated[from], updated[target]] = [updated[target], updated[from]];
      return updated.flat();
    });
  };

  const duplicatePanel = (index: number) => {
    const source = panels[index];
    if (!source) return;
    const copy: StoryboardPanel = {
      ...source,
      coverageGroupId: undefined, coverageDefault: undefined,
      id: `pnl-${Date.now()}`,
      label: `${source.label || `Panel ${String(index + 1).padStart(2, '0')}`} (Copy)`,
      linkedPrevisId: undefined,
      linkedShotId: undefined,
      frame: undefined,
      frameTakes: undefined,
      frameError: undefined,
    };
    setPanels((items) => {
      const next = [...items];
      next.splice(index + 1, 0, copy);
      return next;
    });
    selectPanel(copy.id);
  };

  const removePanel = (id: string) => {
    if (panels.length <= 1) return;
    const index = panels.findIndex((item) => item.id === id);
    const neighbor = panels[index + 1] ?? panels[index - 1];
    if (id === selectedPanel?.id && neighbor) selectPanel(neighbor.id);
    setPanels((items) => validateCoverage(items.filter((item) => item.id !== id), items));
    setFrameSelections((previous) => Object.fromEntries(
      Object.entries(previous).filter(([panelId]) => panelId !== id),
    ));
  };

  const insertPanel = (gap: PanelGap, panel: StoryboardPanel) => {
    setPanels((items) => {
      const next = items.findIndex(({ id }) => id === gap.next?.id);
      const previous = items.findIndex(({ id }) => id === gap.previous?.id);
      const index = next >= 0 ? next : previous >= 0 ? previous + 1 : Math.min(gap.index, items.length);
      return [...items.slice(0, index), panel, ...items.slice(index)];
    });
    setOpenGap(undefined);
    selectPanel(panel.id);
  };

  const addPanel = (gap: PanelGap) => {
    const nextIdx = panels.length + 1;
    const newPanel: StoryboardPanel = {
      id: crypto.randomUUID(),
      aspectRatio: gap.ratio === aspectRatio ? undefined : gap.ratio,
      label: `Panel ${String(nextIdx).padStart(2, '0')}`,
      beat: '',
      shotSize: 'MS',
      lens: '35mm',
      movement: 'Push-In',
      dialogueCue: '',
      transition: 'Cut',
      look: '',
      notes: '',
      duration: 3.5,
      reference: '',
    };
    insertPanel(gap, newPanel);
  };

  const handleCopyStoryboard = async () => {
    setCopyIssue(false);
    const lines = [
      `STORYBOARD: ${node.title.toUpperCase()}`,
      `ASPECT RATIO: ${aspectRatio} · RUNTIME: ${totalDuration.toFixed(1)}s · ${cutPanels.length} PANELS`,
      '',
      ...cutPanels.map(
        (p, i) =>
          `[${i + 1}] ${p.label || `Panel ${i + 1}`} (${(p.duration ?? 4.0).toFixed(1)}s) · ${[p.viewpoint, p.viewpointSubject, p.shotSize, p.lens, p.movement].filter(Boolean).join(' · ')}${p.transition ? ` · ${p.transition}` : ''}\nBEAT: ${p.beat}${p.dialogueCue ? `\nAUDIO/CUE: ${p.dialogueCue}` : ''}${p.look ? `\nLOOK: ${p.look}` : ''}${p.lookTarget ? `\nLOOK TARGET: ${p.lookTarget}` : ''}${p.travel ? `\nTRAVEL: ${p.travel}` : ''}${p.notes ? `\nNOTES: ${p.notes}` : ''}\n`,
      ),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopyIssue(true);
    }
  };

  const runPlanner = async (action: typeof plannerAction, instruction?: string, gap?: PanelGap, coveragePanelId?: string) => {
    const model = action === 'refine' ? refineModel : breakdownModel;
    if (!model.available || generation.running || isSaving || (action === 'breakdown' && panels.length > 0)) return;
    setCoverageTarget(coveragePanelId);
    setPlannerAction(action);
    setPlannerInstruction(instruction);
    setPlannerGap(gap);
    if (gap) setOpenGap(undefined);
    setPlannerIssueDismissed(false);
    // An unstaged scene gives the planner no spatial layout or screen direction. Stage it first and save the result
    // on the Scene, so every later storyboard and previs pass reuses it.
    let sceneArtifacts = parentSceneNode?.artifacts;
    if (action === 'breakdown' && parentSceneNode && linkedScriptScene && !sceneArtifacts?.environment && !sceneArtifacts?.blocking) {
      const staged = await generation.run<{ result: { environment?: unknown; blocking?: unknown; continuity?: unknown; suggestedAssets?: unknown[] }; draftId?: string }>({
        skillId: 'skill-scene-staging',
        projectId: project.id,
        targetNodeId: parentSceneNode.id,
        autoAttach: false,
        modelEngine: model.engine,
        modelName: model.model,
        input: {
          scriptScene: {
            id: linkedScriptScene.id,
            slugline: linkedScriptScene.slugline,
            objective: linkedScriptScene.objective,
            elements: linkedScriptScene.elements,
          },
          plannedDurationSec: sceneBudgetSec,
          targetField: 'all',
        },
      });
      if (staged?.result && (staged.result.environment || staged.result.blocking || staged.result.suggestedAssets)) {
        sceneArtifacts = {
          ...parentSceneNode.artifacts,
          ...(staged.result.environment ? { environment: staged.result.environment } : {}),
          ...(staged.result.blocking ? { blocking: staged.result.blocking } : {}),
          ...(staged.result.continuity ? { continuity: staged.result.continuity } : {}),
          ...(Array.isArray(staged.result.suggestedAssets) ? { suggestedAssets: staged.result.suggestedAssets } : {}),
        } as typeof sceneArtifacts;
        try {
          const response = await apiFetch(`/api/projects/${project.id}/nodes/${parentSceneNode.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            errorToast: false,
            body: JSON.stringify({
              artifacts: sceneArtifacts,
              ...(staged.draftId ? { appliedDrafts: [staged.draftId] } : {}),
            }),
          });
          const data = await response.json();
          if (data.project) onUpdateProject(data.project);
        } catch (error) {
          // Drafting can still use the staging even when saving it to the Scene failed.
          console.warn('Could not save automatic scene staging:', error);
        }
      }
    }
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
          cameraAxisNote: String(sceneArtifacts.blocking.cameraAxisNote ?? ''),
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
      describeStagingDirection(effectiveDirection(project, { ...node, direction: directionDraft })),
      cameraApproach && `Film camera approach: ${cameraApproach}`,
    ].filter(Boolean).join(' · ').slice(0, 2000);

    const boundAssetsSummary = resolveClientNodeAssets(project, node.id).active.map(({ asset, variant }) => ({
      name: asset.name.slice(0, 120), category: asset.category, role: [asset.coreDescription, variant?.promptDelta].filter(Boolean).join(' · ').slice(0, 240),
    }));
    const outcome = await generation.run<{
      result: { panels: StoryboardPanel[] };
      draftId?: string;
    }>({
      projectId: project.id,
      skillId: 'skill-storyboard-planner',
      targetNodeId: node.id,
      autoAttach: false,
      modelEngine: model.engine,
      modelName: model.model,
      // Trace-only: where each input came from, so a bad panel plan can be followed back to the field that fed it.
      contextSources: storyboardPlannerContextSources({
        storyboardId: node.id,
        sceneNodeId: parentSceneNode?.id,
        scriptNodeId: findSceneScript(project, parentSceneNode)?.id,
        scriptSceneId: linkedScriptScene?.id,
        productionSceneId: productionScene?.id,
        assetIds: resolveClientNodeAssets(project, node.id).active.map(({ asset }) => asset.id),
      }),
      input: {
        scene: {
          slugline:
            linkedScriptScene?.slugline ||
            parentSceneNode?.title ||
            productionScene?.name ||
            node.title,
          objective: (linkedScriptScene?.objective || parentSceneNode?.prompt || node.prompt || '').slice(0, 1000),
          targetDurationSec: sceneBudgetSec,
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
        aspectRatio: gap?.ratio ?? aspectRatio,
        ...(gap ? { insertion: {
          previous: gap.previous && normalizePanelPayload(gap.previous),
          next: gap.next && normalizePanelPayload(gap.next),
        } } : {}),
        ...(gap ? { targetPanels: 1 } : action === 'refine' && cutPanels.length <= 16 ? { targetPanels: cutPanels.length } : {}),
        ...(coveragePanelId ? { coveragePanelId } : {}),
        ...(instruction ? { instruction } : {}),
        ...(action === 'refine' ? { currentPanels: panels.map(normalizePanelPayload) } : {}),
      },
    });

    const nextPanels = outcome?.result.panels;
    if (coveragePanelId) {
      const source = panels.find(panel => panel.id === coveragePanelId);
      const angles = nextPanels?.filter(panel => !panels.some(item => item.id === panel.id));
      if (source && angles?.length) setSuggestion({ source, angles, draftId: outcome?.draftId });
      return;
    }
    if (gap) {
      const drafted = nextPanels?.[0];
      if (drafted) {
        drafts.add(outcome?.draftId);
        insertPanel(gap, { ...normalizePanelPayload(drafted), id: crypto.randomUUID(), aspectRatio: gap.ratio });
      }
      return;
    }
    if (Array.isArray(nextPanels) && nextPanels.length > 0) {
      if (action !== 'breakdown' || panels.length === 0) drafts.set(outcome?.draftId);
      setPanels((currentPanels) => {
        if (action === 'breakdown') return currentPanels.length ? currentPanels : nextPanels;
        const edits = new Map(nextPanels.map((panel) => [panel.id, panel]));
        return currentPanels.map((panel) => {
          const edit = edits.get(panel.id);
          return edit ? { ...panel, ...normalizePanelPayload(edit), aspectRatio: panel.aspectRatio } : panel;
        });
      });
      if (action === 'refine') setRefinePrompt('');
      else setDraftPrompt('');
    }
  };

  const panelPrevis = (panel: StoryboardPanel) => selectedPanelPrevis(
    project.nodes, panel, project.variantChoices?.[project.activeWorkingCutId ?? project.activeScriptId ?? 'project'],
  );
  const handleCreatePrevisFromPanel = async (panel: StoryboardPanel) => {
    const existing = panelPrevis(panel);
    if (existing) {
      onFocusNode?.(existing.id);
      return;
    }
    if (isDirty || !node.storyboardPanels?.some((saved) => saved.id === panel.id)) {
      showPanelIssue(panel.id, 'Apply storyboard changes before creating Previs.');
      return;
    }
    setSpawningPanelId(panel.id);
    setPanelJobs((previous) => {
      const next = { ...previous };
      if (next[panel.id]?.status === 'failed') delete next[panel.id];
      return next;
    });
    try {
      const result = await createPanelPrevis(project, node, panel, undefined, aspectRatio);
      if (result.project) onUpdateProject(result.project);
      onFocusNode?.(result.node.id, 'frames');
    } catch (err) {
      console.error('Failed to spawn shot from panel:', err);
      showPanelIssue(panel.id, err instanceof Error ? err.message : 'Could not create Previs for this panel.');
    } finally {
      setSpawningPanelId(null);
    }
  };

  const handleOpenOrCreateShotFromPanel = async (panel: StoryboardPanel) => {
    if (panel.linkedShotId) {
      onFocusNode?.(panel.linkedShotId, 'frames');
      return;
    }
    if (isDirty || !node.storyboardPanels?.some((saved) => saved.id === panel.id)) {
      showPanelIssue(panel.id, 'Apply storyboard changes before creating a Shot.');
      return;
    }
    setSpawningShotPanelId(panel.id);
    setPanelJobs((previous) => {
      const next = { ...previous };
      if (next[panel.id]?.status === 'failed') delete next[panel.id];
      return next;
    });
    try {
      const response = await apiFetch(`/api/projects/${project.id}/nodes`, {
        method: 'POST',
        errorToast: false,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stage: 'shot',
          parentId: node.id,
          sceneId: node.sceneId ?? parentSceneNode?.sceneId,
          storyboardPanelId: panel.id,
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.node) {
        throw new Error(result.error || 'Could not create Shot for this panel.');
      }
      if (result.project) onUpdateProject(result.project);
      onFocusNode?.(result.node.id, 'frames');
    } catch (err) {
      console.error('Failed to create Shot from panel:', err);
      const message = err instanceof Error ? err.message : 'Could not create Shot for this panel.';
      toast.error(message);
      showPanelIssue(panel.id, message);
    } finally {
      setSpawningShotPanelId(null);
    }
  };

  const previsBatchRunning = Boolean(previsBatch && Object.values(previsBatch).some(item => !['done', 'failed'].includes(item.status)));
  const panelsNeedingPrevis = (node.storyboardPanels ?? []).filter(inCut).filter((panel) => !panelPrevis(panel)?.previsBlocking).length;
  const previsBatchDone = previsBatch ? Object.values(previsBatch).filter(item => item.status === 'done').length : 0;
  const handlePrevisAllPanels = async () => {
    if (isDirty) {
      if (selectedPanel) showPanelIssue(selectedPanel.id, 'Apply storyboard changes before creating Previs.');
      return;
    }
    setPrevisBatch({});
    try {
      await previsAllPanels(project, node, {
        aspectRatio,
        previsFor: (current, panel) => selectedPanelPrevis(
          current.nodes, panel, current.variantChoices?.[current.activeWorkingCutId ?? current.activeScriptId ?? 'project'],
        ),
        onProject: onUpdateProject,
        onProgress: (progress) => {
          setPrevisBatch(previous => ({ ...previous, [progress.panelId]: progress }));
          if (progress.status === 'failed') showPanelIssue(progress.panelId, progress.error ?? 'Could not prepare Previs.');
        },
      });
    } finally {
      setPrevisBatch(previous => previous && Object.keys(previous).length ? previous : null);
    }
  };

  const panelsNeedingFrames = (node.storyboardPanels ?? []).filter(inCut).filter((panel) => {
    const job = panelJobs[panel.id];
    return !(job && (job.status === 'queued' || job.status === 'running')) && (!panel.frame || frameIsOutdated(panel));
  });
  const framesRunning = Object.values(panelJobs).filter((job) => job.status === 'queued' || job.status === 'running').length;
  const handleGenerateAllFrames = async () => {
    setStartingFrames(true);
    try {
      // One at a time in panel order: each frame is drawn with the previous one as a continuity reference, so it
      // has to exist first. Retry a failed panel once.
      const queue = [...panelsNeedingFrames];
      const worker = async () => {
        for (let saved = queue.shift(); saved; saved = queue.shift()) {
          const panel = panels.find((item) => item.id === saved!.id) ?? saved;
          if (await handleGenerateFrame(panel) === 'failed' && aliveRef.current) await handleGenerateFrame(panel);
        }
      };
      await worker();
    } finally {
      setStartingFrames(false);
    }
  };

  const keyframeBatchRunning = Boolean(
    keyframeBatchJob && (keyframeBatchJob.status === 'queued' || keyframeBatchJob.status === 'running'),
  );

  const handleBatchKeyframes = async () => {
    if (isDirty || keyframeBatchRunning) return;
    setKeyframeBatchJob({ jobId: '', status: 'queued', total: keyframeBatchPreview.length, completed: 0 });
    try {
      const response = await apiFetch(
        `/api/projects/${project.id}/nodes/${node.id}/keyframes/batch`,
        {
          method: 'POST',
          errorToast: false,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ scope: 'default', onlyMissing: true, which: 'both' }),
        },
      );
      const data: any = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || 'Could not start keyframe batch.');
      }
      if (data.project) onUpdateProject(data.project);
      const jobId: string | undefined = data.job?.id ?? data.jobId;
      if (!jobId) {
        setKeyframeBatchJob(null);
        return;
      }
      setKeyframeBatchJob({
        jobId,
        status: 'running',
        total: data.job?.total ?? keyframeBatchPreview.length,
        completed: data.job?.completed ?? 0,
      });
      for (let attempt = 0; attempt < 300; attempt += 1) {
        await sleep(attempt === 0 ? 500 : 1500);
        if (!aliveRef.current) return;
        const jobsRes = await apiFetch(`/api/projects/${project.id}/jobs`, {
          errorToast: false,
          signal: AbortSignal.timeout(15_000),
        });
        if (!jobsRes.ok) continue;
        const jobsData = await jobsRes.json().catch(() => ({ jobs: [] }));
        const job = (jobsData.jobs as any[] | undefined)?.find((entry) => entry.id === jobId);
        if (!job) break;
        if (job.status === 'complete' || job.status === 'failed' || job.status === 'cancelled') {
          const freshRes = await apiFetch(`/api/projects/${project.id}`, { errorToast: false });
          if (freshRes.ok) {
            const freshProject = await freshRes.json();
            if (aliveRef.current) onUpdateProject(freshProject);
          }
          if (job.status === 'failed') {
            toast.error(job.error || 'Keyframe batch failed.');
          }
          setKeyframeBatchJob(null);
          return;
        }
        setKeyframeBatchJob((prev) => prev ? {
          ...prev,
          status: 'running',
          completed: typeof job.completed === 'number' ? job.completed : prev.completed,
          total: typeof job.total === 'number' ? job.total : prev.total,
        } : null);
      }
      setKeyframeBatchJob(null);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not start keyframe batch.';
      toast.error(message);
      setKeyframeBatchJob(null);
    }
  };

  const panelView = (panel: StoryboardPanel) => {
    const shot = panel.linkedShotId ? project.nodes[panel.linkedShotId] : undefined;
    const approvedStartId = shot?.keyframes?.approval?.startFrameId;
    const approvedTake = approvedStartId
      ? shot?.keyframes?.takes?.find((take) => take.id === approvedStartId)
      : undefined;
    const approvedKeyframeSrc = resolveMediaPreviewSrc(project.id, approvedTake?.mediaUrl);
    const frameSrc = resolveMediaPreviewSrc(project.id, panel.frame?.mediaUrl);
    const referenceSrc = resolveMediaPreviewSrc(project.id, panel.reference);
    const panelJob = panelJobs[panel.id];
    const saved = (node.storyboardPanels ?? []).some((entry) => entry.id === panel.id);
    const schematicSrc = saved
      ? schematicUrl(project.id, node.id, panel.id, panel.aspectRatio ?? aspectRatio,
        [panel.viewpoint, panel.viewpointSubject, panel.shotSize, panel.lens, panel.movement, panel.look, panel.lookTarget, panel.travel, panel.aspectRatio].join('|'))
      : undefined;
    return {
      linkedPrevis: panelPrevis(panel),
      approvedKeyframeSrc,
      frameSrc,
      referenceSrc,
      schematicSrc,
      shownFrame: [approvedKeyframeSrc, frameSrc, referenceSrc, schematicSrc].find((src) => src && !failedFrameUrls.has(src)),
      panelJob,
      panelGenerating: panelJob?.status === 'queued' || panelJob?.status === 'running',
      frameIsStale: frameIsOutdated(panel),
    };
  };

  const renderGap = (index: number) => {
    const previous = cutPanels[index - 1];
    const next = cutPanels[index];
    const label = previous && next ? `Insert between panels ${index} and ${index + 1}`
      : previous ? 'Insert after last panel' : next ? 'Insert before first panel' : 'Insert first panel';
    const selectedRatio = gapRatio ?? aspectRatio;
    const gap = { index, previous, next, ratio: selectedRatio };
    return <Popover.Root open={openGap === index} onOpenChange={(open) => {
      setOpenGap((current) => open ? index : current === index ? undefined : current);
      if (open) { setActiveMenu(null); setGapPrompt(''); setGapRatio(undefined); }
    }}>
      <Popover.Trigger asChild>
        <Button variant="quiet" size="icon-sm" aria-label={label} title={label} disabled={generation.running || isSaving}
          className="mt-4 w-6 shrink-0 rounded-md border border-dashed border-subtle aria-expanded:border-focus"><Plus /></Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content aria-label="Insert storyboard panel" data-preserve-canvas-draft align="start" sideOffset={8}
          onInteractOutside={(event) => {
            if (event.target instanceof Element && event.target.closest('[role="menu"], [role="dialog"]')) event.preventDefault();
          }}
          className="z-[80] w-72 max-w-[calc(100vw-24px)] space-y-3 rounded-xl border border-subtle bg-surface p-3 text-text-primary shadow-dialog">
          <div>
            <p className="text-sm font-semibold">Insert a panel</p>
            <p className="text-xs text-text-muted">{label}</p>
          </div>
          <label className="block space-y-1 text-xs">Direction <span className="text-text-muted">(optional)</span>
            <textarea rows={2} maxLength={2000} value={gapPrompt} onChange={(event) => setGapPrompt(event.target.value)}
              placeholder="Hold on her hand before the cut…" className={inputClass} />
          </label>
          <StoryboardFieldMenu label="Panel aspect ratio" value={selectedRatio} options={menuOptions(ASPECT_RATIOS)} onChange={setGapRatio} />
          <div className="flex items-center justify-between gap-2">
            <Button size="sm" variant="quiet" onClick={() => addPanel(gap)}>Add blank</Button>
            <StoryboardTextSettings action="panel draft" model={breakdownModel} actionButton={
              <Button size="sm" variant="ghost" disabled={!breakdownModel.available} onClick={() => void runPlanner('insert', gapPrompt.trim() || undefined, gap)}>
                <Sparkles />Draft panel
              </Button>
            } />
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>;
  };

  const selectedPrevis = selectedPanel && panelPrevis(selectedPanel);

  const renderPanelEditorBody = (panel: StoryboardPanel, idx: number) => {
    const { approvedKeyframeSrc, frameSrc, referenceSrc, schematicSrc, shownFrame, panelJob, panelGenerating, frameIsStale } = panelView(panel);
    const frameModel = frameModels(panel);
    return (
      <>
        {/* Visual-first frame canvas (output), separate from the reference input */}
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(148px,38%)] items-start gap-3">
          <div className={cn("relative aspect-video overflow-hidden rounded-lg border border-subtle", shownFrame ? "bg-black" : "bg-canvas")}>
            {shownFrame ? (
              <img
                src={shownFrame}
                alt={panel.label || `Panel ${idx + 1}`}
                className="absolute inset-0 size-full object-contain"
                onError={() => setFailedFrameUrls((previous) => new Set(previous).add(shownFrame))}
              />
            ) : (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-text-muted">
                <ImageIcon className="size-5" />
                <span className="text-[10px] font-mono">{approvedKeyframeSrc || frameSrc || referenceSrc ? 'Image could not be loaded' : 'No sketch yet'}</span>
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
                    frameIsStale
                      ? 'bg-amber-400 text-black'
                      : 'bg-emerald-400 text-black',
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

            {panel.aspectRatio && (
              <span className="absolute bottom-1.5 left-1.5 rounded bg-surface/90 px-1.5 py-0.5 text-xs tabular-nums">{panel.aspectRatio}</span>
            )}

            {shownFrame && shownFrame === frameSrc && panel.frame?.traceId && (
              <span className="absolute bottom-1.5 right-1.5 flex items-center gap-1.5 rounded bg-surface/90 px-1.5 py-0.5">
                <OutputRating
                  projectId={project.id}
                  output={{ kind: 'frame', id: panel.frame.id, traceId: panel.frame.traceId }}
                  compact
                />
                <TraceLink traceId={panel.frame.traceId} projectId={project.id} />
                <DebugBundleLink
                  projectId={project.id}
                  output={{ kind: 'frame', id: panel.frame.id }}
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
                aria-label={`Panel ${idx + 1} duration`}
                step="0.5"
                min="0.5"
                max="300"
                value={panel.duration ?? 4.0}
                onChange={(e) =>
                  patchPanel(panel.id, {
                    duration: Math.max(0.5, parseFloat(e.target.value) || 1.0),
                  })
                }
                className="w-10 bg-transparent text-right font-mono font-medium tabular-nums text-text-primary outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
              />
              <span>s</span>
            </label>
            <PanelTimingBadge
              issue={timingIssues.find(issue => issue.panelId === panel.id)}
              fps={project.fps}
              onFit={duration => patchPanel(panel.id, { duration })}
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
                  onClick={() => void handleGenerateFrame(panel)}
                  disabled={!frameModel.option || frameModel.option.disabled || panelGenerating}
                  className="inline-flex h-8 items-center justify-center gap-1.5 flex-1 rounded-l-md px-2 text-xs font-medium text-text-primary hover:bg-canvas disabled:opacity-40"
                >
                  {panelGenerating ? (
                    <Loader2 className="size-3 animate-spin" />
                  ) : panel.frame ? (
                    <RefreshCw className="size-3" />
                  ) : (
                    <Sparkles className="size-3" />
                  )}
                  <span>
                    {panelGenerating
                      ? 'Drawing…'
                      : panel.frame
                        ? 'Redraw sketch'
                        : 'Draw sketch'}
                  </span>
                </button>
              }
            />

            {schematicSrc && !failedFrameUrls.has(schematicSrc) && (
              <div className="flex items-center gap-2">
                <img src={schematicSrc} alt={`Schematic of panel ${idx + 1} drawn from its shot spec`} loading="lazy"
                  onError={() => setFailedFrameUrls((previous) => new Set(previous).add(schematicSrc))}
                  className="aspect-video w-16 rounded border border-subtle bg-canvas object-contain" />
              </div>
            )}
            <label className="inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-subtle px-2 text-xs text-text-secondary hover:bg-canvas focus-within:ring-1 focus-within:ring-focus">
              <Upload aria-hidden="true" className="size-3" />
              <span>Upload</span>
              <input
                type="file"
                aria-label={`Upload sketch for panel ${idx + 1}`}
                accept="image/png,image/jpeg,image/webp"
                className="sr-only"
                onChange={(event) => handleFrameFile(panel, event)}
              />
            </label>



            {(panel.frameTakes?.length ?? 0) > 1 && (
              <StoryboardFieldMenu label="Select take"
                options={panel.frameTakes?.map(({ id }, index) => ({ id, label: `Take ${index + 1}` })) ?? []}
                value={panel.frame?.id ?? ''}
                onChange={(id) => {
                  const take = panel.frameTakes?.find(
                    (item) => item.id === id,
                  );
                  if (take) {
                    setFrameSelections((previous) => {
                      const next = { ...previous };
                      const saved = node.storyboardPanels?.find((entry) => entry.id === panel.id);
                      if (saved?.frame?.id === take.id) delete next[panel.id];
                      else next[panel.id] = take.id;
                      return next;
                    });
                    patchPanel(panel.id, { frame: take });
                  }
                }} />
            )}
          </div>

          {(panelJob?.error || panel.frameError) && (
            <div role="alert" className="col-span-full flex items-start gap-1 text-xs text-danger">
              <AlertTriangle className="mt-0.5 size-3 shrink-0" />
              <span className="min-w-0 break-words">
                {panelJob?.error || panel.frameError}
              </span>
            </div>
          )}
        </div>

        <Tabs.Root defaultValue="shot">
          <Tabs.List aria-label="Panel details" className="flex flex-wrap gap-x-4 border-b border-subtle">
            {[
              ['shot', 'Shot & continuity'],
              ['subjects', 'Subjects & reference'],
            ].map(([value, label]) => (
              <Tabs.Trigger key={value} value={value}
                className="border-b-2 border-transparent py-1.5 text-xs font-medium text-text-muted hover:text-text-primary focus-visible:outline focus-visible:outline-focus data-[state=active]:border-text-primary data-[state=active]:text-text-primary">
                {label}
              </Tabs.Trigger>
            ))}
          </Tabs.List>
          <Tabs.Content value="shot" className="space-y-4 pt-3">
            <div className="grid grid-cols-2 items-start gap-3">
              <label className="block min-w-0 space-y-1 text-xs text-text-muted">
                <span>Action in frame</span>
                <textarea value={panel.beat} onChange={(event) => patchPanel(panel.id, { beat: event.target.value })}
                  rows={3} className={cn(inputClass, 'resize-y')} placeholder="Describe the action the audience should see…" />
              </label>
              <label className="block min-w-0 space-y-1 text-xs text-text-muted">
                <span>Composition &amp; lighting</span>
                <textarea value={panel.notes ?? ''} onChange={(event) => patchPanel(panel.id, { notes: event.target.value })}
                  rows={3} className={cn(inputClass, 'resize-y')} placeholder="Lighting, depth of field, continuity…" />
              </label>
            </div>

            <section className="space-y-2 border-t border-subtle pt-3">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold"><Camera aria-hidden className="size-3.5" />Camera direction</h3>
              <div className="grid grid-cols-[1.4fr_.85fr_1fr] gap-2">
                <div className="min-w-0">
                  <p className="mb-1 text-xs text-text-muted">
                    Framing
                  </p>
                  <StoryboardFieldMenu label="Viewpoint" value={panel.viewpoint ?? 'standard'}
                    options={[{ id: 'standard', label: 'Standard' }, { id: 'pov', label: 'Point of view' }, { id: 'ots', label: 'Over the shoulder' }]}
                    onChange={value => patchPanel(panel.id, { viewpoint: value as StoryboardPanel['viewpoint'], viewpointSubject: value === 'standard' ? undefined : panel.viewpointSubject })} />
                  <StoryboardFieldMenu label="Framing" value={panel.shotSize ?? 'WS'}
                    options={SHOT_SIZES.map((id) => ({ id, label: FRAMING_LABELS[id] }))}
                    onChange={(shotSize) => patchPanel(panel.id, { shotSize })} />
                </div>

                <div className="min-w-0">
                  <p className="mb-1 text-xs text-text-muted">
                    Lens
                  </p>
                  <StoryboardFieldMenu label="Lens" value={panel.lens || 'unspecified'}
                    options={[{ id: 'unspecified', label: 'Unspecified' }, ...menuOptions([...new Set([...LENS_OPTIONS, ...(panel.lens ? [panel.lens] : [])])])]}
                    onChange={(lens) => patchPanel(panel.id, { lens: lens === 'unspecified' ? undefined : lens })} />
                </div>

                <div className="min-w-0">
                  <p className="mb-1 text-xs text-text-muted">
                    Movement
                  </p>
                  <StoryboardFieldMenu label="Movement" value={panel.movement || 'unspecified'}
                    options={[{ id: 'unspecified', label: 'Unspecified' }, ...menuOptions([...new Set([...MOVEMENT_OPTIONS, ...(panel.movement ? [panel.movement] : [])])])]}
                    onChange={(movement) => patchPanel(panel.id, { movement: movement === 'unspecified' ? undefined : movement })} />
                </div>
              </div>
            </section>

            <div className="space-y-3 border-t border-subtle pt-3">
              <p className="text-xs text-text-muted">covers: {panel.beatIds?.join(', ') || '—'}</p>
              {([
                ['look', 'Look', 'Looks screen-left'],
                ['viewpointSubject', 'Viewpoint subject', 'Wearer or shoulder'],
                ['lookTarget', 'Look target', 'The door'],
                ['travel', 'Travel', 'Runs screen-right, or still'],
              ] as const).map(([field, label, placeholder]) => (
                <label key={field} className="block space-y-1 text-xs text-text-muted">
                  <span>{label}</span>
                  <input value={panel[field] ?? ''} maxLength={field === 'lookTarget' ? 160 : 80}
                    onChange={event => patchPanel(panel.id, { [field]: event.target.value })}
                    className={inputClass} placeholder={placeholder} />
                </label>
              ))}
              <div className="grid grid-cols-[1.45fr_1fr] gap-2">
                <label className="block min-w-0 space-y-1 text-xs text-text-muted">
                  <span>Dialogue / Audio Cue</span>
                  <input value={panel.dialogueCue ?? ''} onChange={(event) => patchPanel(panel.id, { dialogueCue: event.target.value })}
                    className={inputClass} placeholder="Spoken line or sound cue…" />
                </label>
                <div className="min-w-0 space-y-1">
                  <p className="text-xs text-text-muted">Audio Cut</p>
                <StoryboardFieldMenu label="Audio Cut" value={panel.transition || 'Cut'}
                  options={menuOptions([...new Set([...PANEL_TRANSITIONS, ...(panel.transition ? [panel.transition] : [])])])}
                  onChange={(transition) => patchPanel(panel.id, { transition })} />
                </div>
              </div>
            </div>
          </Tabs.Content>
          <Tabs.Content value="subjects" className="pt-3">
            {/* Reference image = conditioning input, never the generated output */}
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
                    value={imageAssetVariants.find((variant) => variant.url === panel.reference)?.id}
                    projectId={project.id}
                    onChange={(variant) => {
                      const [assetId, variantId] = variant?.id.split(':') ?? [];
                      patchPanel(panel.id, {
                        reference: variant?.url,
                        referenceAssetId: assetId,
                        referenceVariantId: variantId,
                      });
                    }}
                  />
                )}
                <input
                  type="text"
                  value={panel.reference ?? ''}
                  onChange={(event) =>
                    patchPanel(panel.id, {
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
                    {panel.subjectAssetIds?.length ? (
                      <button
                        type="button"
                        onClick={() => patchPanel(panel.id, { subjectAssetIds: undefined })}
                        className="text-xs text-text-muted underline underline-offset-2 hover:text-text-primary"
                      >
                        Use all subjects
                      </button>
                    ) : <span className="text-xs text-text-muted">Using all available subjects</span>}
                  </div>
                  <p className="text-xs text-text-muted">Select the subjects visible in this panel to narrow the frame references.</p>
                  <ul className="grid grid-cols-2 gap-2">
                    {castAssets.map(({ asset, variant }) => {
                      const selected = panel.subjectAssetIds?.includes(asset.id) ?? false;
                      const src = resolveMediaPreviewSrc(project.id, variant?.media?.mediaUrl);
                      return (
                        <li key={asset.id} className="min-w-0">
                          <button
                            type="button"
                            aria-pressed={selected}
                            onClick={() => togglePanelSubject(panel, asset.id)}
                            className="flex w-full items-center gap-2 rounded-md border border-subtle px-2 py-1.5 text-left hover:bg-canvas focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-focus"
                          >
                            <span className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-md border border-subtle bg-canvas text-text-muted">
                              {src && !failedFrameUrls.has(src) ? (
                                <img src={src} alt="" loading="lazy" className="size-full object-cover"
                                  onError={() => setFailedFrameUrls((previous) => new Set(previous).add(src))} />
                              ) : <UserRound className="size-4" />}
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
      </>
    );
  };

  const selectedLabel = selectedPanel ? selectedPanel.label || `Panel ${selectedIndex + 1}` : '';

  return (
    <StoryboardMenuContext.Provider value={{ active: activeMenu, setActive: setActiveMenu }}>
    <div className="w-[460px] max-w-full flex-initial min-h-0 max-h-[82vh] flex flex-col overflow-hidden rounded-2xl bg-surface border border-subtle shadow-2xl text-text-primary select-none z-30 animate-in fade-in zoom-in-95 duration-150">
      {/* Sticky Header & Tabs */}
      <div className="shrink-0 bg-surface border-b border-subtle">
        <div className="flex items-center justify-between px-4 pt-3.5 pb-2.5 border-b border-subtle">
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex size-6 shrink-0 items-center justify-center rounded-md bg-card border border-subtle text-text-primary">
              <PanelsTopLeft className="size-3.5" />
            </div>
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-xs font-semibold text-text-primary truncate">Storyboard</span>
              <span className="text-[10px] font-mono text-text-muted">
                {node.variantLabel || 'v1.0'}
              </span>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyStoryboard()}
                  disabled={!panels.length}
                  className=" inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs text-text-muted hover:bg-card hover:text-text-primary disabled:opacity-40"
                  title="Copy Shotlist"
                >
                  {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
                  <span>{copied ? 'Copied' : 'Copy shot list'}</span>
                </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-md text-text-muted hover:text-text-primary hover:bg-card transition"
            title="Close"
          >
            <X className="w-3.5 h-3.5" />
          </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1 px-4 py-1.5">
          {(
            [
              ['panels', 'Panels'],
              ['assets', 'Assets'],
              ['direction', 'Direction'],
            ] as const
          ).map(([tabId, label]) => (
            <button
              key={tabId}
              type="button"
              onClick={() => setActiveTab(tabId)}
              className={cn(
                'px-2.5 py-1 rounded-md text-[11px] font-mono transition',
                activeTab === tabId
                  ? 'bg-card text-text-primary border border-subtle font-medium'
                  : 'text-text-muted hover:text-text-primary',
              )}
            >
              {label}
            </button>
          ))}
          {activeTab === 'panels' && panels.length > 0 && (
            <button
              type="button"
              disabled={startingFrames || isDirty || panelsNeedingFrames.length === 0}
              onClick={() => void handleGenerateAllFrames()}
              title="Draw a sketch for every panel that has none or an outdated one"
              className="ml-auto inline-flex h-7 items-center gap-1 rounded-lg border border-subtle bg-surface px-2.5 text-xs text-text-primary transition hover:bg-canvas disabled:opacity-50"
            >
              {startingFrames || framesRunning ? <Loader2 className="size-3 animate-spin" /> : <ImageIcon className="size-3" />}
              <span role="status">
                {framesRunning ? `Sketches ${framesRunning} rendering…` : panelsNeedingFrames.length ? `Sketches for ${panelsNeedingFrames.length}` : 'Sketches ready'}
              </span>
            </button>
          )}
          {activeTab === 'panels' && panels.length > 0 && (
            <button
              type="button"
              disabled={keyframeBatchRunning || isDirty || keyframeBatchPreview.length === 0}
              onClick={() => void handleBatchKeyframes()}
              title="Generate missing keyframes for default panels"
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-subtle bg-surface px-2.5 text-xs text-text-primary transition hover:bg-canvas disabled:opacity-50"
            >
              {keyframeBatchRunning ? <Loader2 className="size-3 animate-spin" /> : <Sparkles className="size-3" />}
              <span role="status">
                {keyframeBatchRunning
                  ? `Keyframes ${keyframeBatchJob?.completed ?? 0}/${keyframeBatchJob?.total ?? keyframeBatchPreview.length}…`
                  : keyframeBatchPreview.length
                    ? `Keyframes for ${keyframeBatchPreview.length}`
                    : 'Keyframes ready'}
              </span>
            </button>
          )}
          {activeTab === 'panels' && panels.length > 0 && (
            <button
              type="button"
              disabled={previsBatchRunning || isDirty || panelsNeedingPrevis === 0}
              onClick={() => void handlePrevisAllPanels()}
              title="Create a Previs for every panel and suggest its 3D blocking"
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-subtle bg-surface px-2.5 text-xs text-text-primary transition hover:bg-canvas disabled:opacity-50"
            >
              {previsBatchRunning ? <Loader2 className="size-3 animate-spin" /> : <Camera className="size-3" />}
              <span role="status">
                {previsBatchRunning
                  ? `Previs ${previsBatchDone}/${Object.keys(previsBatch ?? {}).length}…`
                  : previsBatch && Object.keys(previsBatch).length
                    ? `Previs ready ${previsBatchDone}/${Object.keys(previsBatch).length}`
                    : panelsNeedingPrevis ? `Previs for ${panelsNeedingPrevis}` : 'Previs ready'}
              </span>
            </button>
          )}
        </div>
      </div>

      {copyIssue && <p role="alert" className="px-4 py-2 text-xs text-danger">Could not copy the shot list. Check clipboard access and try again.</p>}

      {suggestion && <div className="border-b border-subtle px-4 py-2 text-xs">
        <strong>Suggested coverage · {suggestion.source.label || suggestion.source.beat}</strong>
        {suggestion.angles.map(angle => <p key={angle.id}>{angle.coverage} · {angle.shotSize} {angle.lens} · {angle.notes}</p>)}
        <Button size="sm" disabled={!panels.some(panel => panel.id === suggestion.source.id)}
          onClick={() => {
            const group = suggestion.source.coverageGroupId ?? suggestion.source.id;
            setPanels(items => items.flatMap(panel => panel.id !== suggestion.source.id ? [panel] : [
              panel.coverageGroupId ? panel : { ...panel, coverageGroupId: group, coverageDefault: true as const },
              ...suggestion.angles.map(angle => ({ ...angle, beat: panel.beat, beatIds: panel.beatIds, duration: panel.duration })),
            ]));
            setExpandedGroup(group);
            drafts.add(suggestion.draftId);
            setSuggestion(undefined);
          }}>Accept coverage</Button>
        <Button size="sm" variant="ghost" onClick={() => setSuggestion(undefined)}>Discard</Button>
      </div>}
      <Tabs.Root value={selectedPanel?.id ?? ''} onValueChange={selectPanel} className="flex min-h-0 flex-1 flex-col">
        {activeTab === 'panels' && panels.length > 0 && (
          <div className="shrink-0 border-b border-subtle bg-surface px-4 pt-2">
                <Tabs.List
                  ref={thumbnailStripRef}
                  aria-label="Storyboard panels"
                  className="-mx-1 flex max-h-[35vh] snap-x gap-1 overflow-auto bg-surface px-1 pb-2 pt-1 custom-scrollbar"
                >
                  {stacks.map(([lead, ...alternates], cutIndex) => {
                    const expanded = expandedGroup === lead.coverageGroupId;
                    return <Fragment key={lead.id}>
                      {cutIndex > 0 && <CutChip cut={cuts[cutIndex - 1]} projectId={project.id} panels={[cutPanels[cutIndex - 1], lead]}
                        shots={[project.nodes[cutPanels[cutIndex - 1].linkedShotId ?? ''], project.nodes[lead.linkedShotId ?? '']]}
                        onChange={continuityBreaks => patchPanel(lead.id, { continuityBreaks })} />}
                      {renderGap(cutIndex)}
                      {/* One row: alternates open beside their default so the strip never grows taller than one panel. */}
                      <div role="group" aria-label={alternates.length ? `Coverage for ${lead.label || 'panel'}` : undefined}
                        className={`flex shrink-0 items-center gap-1 ${alternates.length ? 'rounded-md border border-dashed border-subtle pr-1' : ''}`}>
                      {[lead, ...(expanded ? alternates : [])].map(panel => {
                        const idx = panels.indexOf(panel);
                        // Number by cut position; alternates take a letter after their default.
                        const alternateIndex = alternates.indexOf(panel);
                        const number = `${String(cutIndex + 1).padStart(2, '0')}${alternateIndex >= 0 ? String.fromCharCode(98 + alternateIndex) : ''}`;
                        const { approvedKeyframeSrc, frameSrc, shownFrame, panelJob, panelGenerating, frameIsStale, linkedPrevis } = panelView(panel);
                        const panelLabel = panel.label || `Panel ${number}`;
                        const isKeyframe = Boolean(shownFrame && shownFrame === approvedKeyframeSrc);
                        const isSketch = Boolean(shownFrame && shownFrame === frameSrc);
                        const frameFailed = panelJob?.status === 'failed' || Boolean(panel.frameError);
                        const frameOutdated = Boolean(panel.frame) && frameIsStale;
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
                          <Fragment key={panel.id}>
                          <Tabs.Trigger
                            value={panel.id}
                            data-panel-id={panel.id}
                            aria-label={`Panel ${number}: ${panelLabel}${status ? `, ${status}` : ''}`}
                            aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight"
                            title={`${panelLabel} · Alt+Arrow keys reorder`}
                            onKeyDown={(event) => {
                              // Radix roving focus ignores modified arrows, so Alt+Arrow is free for reordering.
                              if (!event.altKey || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
                              event.preventDefault();
                              movePanel(idx, event.key === 'ArrowLeft' ? -1 : 1);
                            }}
                            className="group w-[86px] shrink-0 snap-start rounded-md p-1 text-left text-text-muted hover:bg-card focus-visible:outline focus-visible:outline-focus data-[state=active]:bg-card data-[state=active]:text-text-primary"
                          >
                            <span className="relative grid aspect-video w-full place-items-center overflow-hidden rounded-md border border-subtle bg-canvas text-text-muted group-data-[state=active]:border-text-primary">
                              {shownFrame ? (
                                <img src={shownFrame} alt="" loading="lazy" className="size-full object-cover"
                                  onError={() => setFailedFrameUrls((previous) => new Set(previous).add(shownFrame))} />
                              ) : <ImageIcon aria-hidden className="size-4" />}
                              <span className="absolute left-1 top-1 rounded bg-surface/90 px-1 font-mono text-[10px] tabular-nums text-text-primary">
                                {number}
                              </span>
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
                            <span className="mt-1 block truncate px-0.5 text-xs font-medium">{panelLabel}</span>
                            <span className="block px-0.5 font-mono text-[10px] tabular-nums text-text-muted">
                              {(panel.duration ?? 4).toFixed(1)}s
                            </span>
                          </Tabs.Trigger>
                          {panel === lead && alternates.length > 0 && <button type="button" aria-expanded={expanded}
                            className="shrink-0 whitespace-nowrap rounded-full bg-card px-2 py-1 text-[10px] text-text-muted hover:text-text-primary"
                            onClick={() => {
                              if (expanded && alternates.includes(selectedPanel)) selectPanel(lead.id);
                              setExpandedGroup(expanded ? undefined : lead.coverageGroupId);
                            }}>{expanded ? '−' : '+'} {alternates.length} alternate{alternates.length === 1 ? '' : 's'}</button>}
                          </Fragment>
                        );
                      })}
                      </div>
                    </Fragment>;
                  })}
                  {renderGap(cutPanels.length)}
                </Tabs.List>
          </div>
        )}

        <div inert={isSaving} className="min-h-0 min-w-0 flex-1 overflow-y-auto px-4 py-3 custom-scrollbar">
        {activeTab === 'panels' && (selectedPanel ? (

                <Tabs.Content
                  value={selectedPanel.id}
                  className="focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus"
                >
                  <div className="flex min-w-0 items-center gap-2 pb-3">
                    <div className="relative flex h-7 min-w-0 flex-1 items-center gap-1">
                      {rename?.panelId === selectedPanel.id ? (
                        <div className="absolute inset-0">
                          <InlineRename
                            label={`Panel ${selectedIndex + 1} label`}
                            value={rename.value}
                            onChange={(value) => setRename({ panelId: selectedPanel.id, value })}
                            onSave={() => {
                              patchPanel(selectedPanel.id, { label: rename.value.trim() });
                              setRename(null);
                            }}
                            onCancel={() => setRename(null)}
                          />
                        </div>
                      ) : (
                        <>
                          <span className="truncate text-xs font-semibold" title={selectedLabel}>{selectedLabel}</span>
                          <button
                            type="button"
                            aria-label={`Rename panel ${selectedIndex + 1}`}
                            title="Rename panel"
                            onClick={() => setRename({ panelId: selectedPanel.id, value: selectedLabel })}
                            className="grid size-7 shrink-0 place-items-center rounded-md text-text-muted hover:bg-canvas hover:text-text-primary focus-visible:outline focus-visible:outline-focus"
                          >
                            <Pencil className="size-3.5" />
                          </button>
                        </>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={spawningPanelId === selectedPanel.id || (!selectedPrevis && isDirty)}
                      onClick={() => void handleCreatePrevisFromPanel(selectedPanel)}
                      className={cn(
                        'h-7 px-2.5 rounded-lg border text-xs inline-flex items-center gap-1 shrink-0 transition disabled:opacity-50',
                        selectedPrevis
                          ? 'border-subtle bg-canvas text-text-primary hover:bg-surface'
                          : 'border-subtle bg-surface text-text-primary hover:bg-canvas',
                      )}
                      title={selectedPrevis ? `Open ${selectedPrevis.title}` : 'Create Previs from this panel'}
                    >
                      {spawningPanelId === selectedPanel.id ? (
                        <Loader2 className="size-3 animate-spin" />
                      ) : selectedPrevis ? (
                        <ExternalLink className="size-3" />
                      ) : (
                        <Camera className="size-3" />
                      )}
                      <span className="max-w-36 truncate">
                        {selectedPrevis ? `Open ${selectedPrevis.title}` : 'Create Previs'}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={spawningShotPanelId === selectedPanel.id || (!selectedPanel.linkedShotId && isDirty)}
                      onClick={() => void handleOpenOrCreateShotFromPanel(selectedPanel)}
                      className={cn(
                        'h-7 px-2.5 rounded-lg border text-xs inline-flex items-center gap-1 shrink-0 transition disabled:opacity-50',
                        selectedPanel.linkedShotId
                          ? 'border-subtle bg-canvas text-text-primary hover:bg-surface'
                          : 'border-subtle bg-surface text-text-primary hover:bg-canvas',
                      )}
                      title={
                        selectedPanel.linkedShotId
                          ? 'Open Shot'
                          : "For inserts, cutaways and locked compositions. Composition will be the model's guess until a rehearsal is adopted."
                      }
                    >
                      {spawningShotPanelId === selectedPanel.id ? (
                        <Loader2 className="size-3 animate-spin" />
                      ) : selectedPanel.linkedShotId ? (
                        <ExternalLink className="size-3" />
                      ) : (
                        <Camera className="size-3" />
                      )}
                      <span className="max-w-36 truncate">
                        {selectedPanel.linkedShotId ? 'Open Shot' : 'Shot without previs'}
                      </span>
                    </button>
                    <StoryboardMenu id="add-angle">
                      <DropdownMenuTrigger asChild><Button size="sm" variant="ghost">Add angle</Button></DropdownMenuTrigger>
                      <StoryboardMenuContent id="add-angle">
                        {COVERAGE_ROLES.map(role => <DropdownMenuItem key={role} onSelect={() => {
                          const id = crypto.randomUUID();
                          setPanels(items => addAngle(items, selectedPanel, role, id));
                          setExpandedGroup(selectedPanel.coverageGroupId ?? selectedPanel.id);
                          selectPanel(id);
                        }}>{role.replace('_', ' ')}</DropdownMenuItem>)}
                      </StoryboardMenuContent>
                    </StoryboardMenu>
                    <StoryboardMenu id="panel-actions">
                      <DropdownMenuTrigger asChild>
                        <button type="button" data-storyboard-menu-trigger aria-label={`Actions for panel ${selectedIndex + 1}`}
                          className="grid size-7 shrink-0 place-items-center rounded-md text-text-muted hover:bg-canvas hover:text-text-primary">
                          <MoreHorizontal className="size-4" />
                        </button>
                      </DropdownMenuTrigger>
                      <StoryboardMenuContent id="panel-actions">
                        {!inCut(selectedPanel) && <DropdownMenuItem onSelect={() => {
                          setPanels(items => makeDefault(items, selectedPanel.id));
                        }}>Make default</DropdownMenuItem>}
                        <DropdownMenuItem disabled={generation.running || isSaving || !refineModel.available}
                          onSelect={() => void runPlanner('refine', 'Propose up to 3 alternate angles for the selected beat.', undefined, selectedPanel.id)}>
                          Suggest coverage
                        </DropdownMenuItem>
                        <DropdownMenuItem disabled={selectedStack === 0} onSelect={() => movePanel(selectedIndex, -1)}>
                          <ChevronLeft /> Move earlier
                        </DropdownMenuItem>
                        <DropdownMenuItem disabled={selectedStack === stacks.length - 1} onSelect={() => movePanel(selectedIndex, 1)}>
                          <ChevronRight /> Move later
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => duplicatePanel(selectedIndex)}>
                          <Copy /> Duplicate panel
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem destructive disabled={panels.length <= 1} onSelect={() => removePanel(selectedPanel.id)}>
                          <Trash2 /> Delete panel
                        </DropdownMenuItem>
                      </StoryboardMenuContent>
                    </StoryboardMenu>
                  </div>
                  <div className="space-y-4">
                    {renderPanelEditorBody(selectedPanel, selectedIndex)}
                  </div>
                </Tabs.Content>
            ) : (
              <form className="space-y-4 py-1" onSubmit={(event) => {
                if (event.target !== event.currentTarget) return;
                event.preventDefault();
                void runPlanner('breakdown', draftPrompt.trim() || undefined);
              }}>
                <label className="block space-y-1.5 text-xs font-medium">
                  <span>Direction <span className="font-normal text-text-muted">(optional)</span></span>
                  <textarea aria-label="Scene draft direction" rows={3} maxLength={2000} value={draftPrompt}
                    onChange={(event) => setDraftPrompt(event.target.value)} placeholder="What should the sequence emphasize?"
                    className={inputClass} />
                </label>
                <div className="flex flex-wrap items-end gap-2">
                  <div className="w-24 space-y-1 text-xs text-text-muted">
                    <span>Aspect ratio</span>
                    <StoryboardFieldMenu label="Aspect ratio" value={aspectRatio} options={menuOptions(ASPECT_RATIOS)} onChange={setAspectRatio} />
                  </div>
                  <div className="ml-auto flex flex-wrap items-center gap-2">
                    <Button size="sm" variant="quiet" disabled={generation.running || isSaving}
                      onClick={() => addPanel({ index: 0, ratio: aspectRatio })}>Add blank</Button>
                    <StoryboardTextSettings action="scene breakdown" model={breakdownModel} actionButton={
                      <Button type="submit" size="sm" variant="ghost" disabled={generation.running || !breakdownModel.available || isSaving}>
                        {generation.running ? <Loader2 className="animate-spin" /> : <Sparkles />}
                        {generation.running ? 'Drafting…' : 'Draft panels from scene'}
                      </Button>
                    } />
                  </div>
                </div>
                {generation.running && plannerAction === 'breakdown' && <GenerationFeedback {...generation} onStop={generation.stop} />}
              </form>
            ))}

        {activeTab === 'assets' && (
          <NodeAssetsTab
            node={node}
            project={project}
            onUpdateProject={onUpdateProject}
            onOpenAsset={onOpenAsset}
          />
        )}

        {activeTab === 'direction' && (
          <div className="space-y-3">
            {Object.keys(inheritedDirection).length > 0 && (
              <div className="rounded-xl border border-subtle bg-card p-2.5 space-y-1">
                <span className="text-[10px] font-mono uppercase tracking-wider text-text-muted">
                  Inherited from Scene / Script / Story
                </span>
                <div className="text-[11px] text-text-secondary space-y-0.5">
                  {inheritedDirection.mood && <div>Mood: {inheritedDirection.mood}</div>}
                  {inheritedDirection.tone && <div>Tone: {inheritedDirection.tone}</div>}
                  {inheritedDirection.pacing && <div>Pacing: {inheritedDirection.pacing}</div>}
                  {inheritedDirection.negativeGuards && inheritedDirection.negativeGuards.length > 0 && (
                    <div>Guards: {inheritedDirection.negativeGuards.join(', ')}</div>
                  )}
                </div>
              </div>
            )}

            <div>
              <label className={fieldLabelClass}>Mood override</label>
              <input
                type="text"
                value={directionDraft.mood ?? ''}
                onChange={(e) =>
                  setDirectionDraft((prev) => ({ ...prev, mood: e.target.value }))
                }
                placeholder="e.g. Tense & claustrophobic"
                className={cn(inputClass, 'mt-1')}
              />
              <div className="flex flex-wrap gap-1 mt-1.5">
                {MOOD_SUGGESTIONS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => setDirectionDraft((prev) => ({ ...prev, mood: chip }))}
                    className="px-1.5 py-0.5 rounded bg-card hover:bg-canvas border border-subtle text-[10px] text-text-muted hover:text-text-primary transition"
                  >
                    {chip}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className={fieldLabelClass}>Tone</label>
              <input
                type="text"
                value={directionDraft.tone ?? ''}
                onChange={(e) =>
                  setDirectionDraft((prev) => ({ ...prev, tone: e.target.value }))
                }
                placeholder="e.g. Dry, grounded realism"
                className={cn(inputClass, 'mt-1')}
              />
            </div>

            <div>
              <label className={fieldLabelClass}>Editorial Pacing</label>
              <input
                type="text"
                value={directionDraft.pacing ?? ''}
                onChange={(e) =>
                  setDirectionDraft((prev) => ({ ...prev, pacing: e.target.value }))
                }
                placeholder="e.g. Tight & urgent"
                className={cn(inputClass, 'mt-1')}
              />
              <div className="flex flex-wrap gap-1 mt-1.5">
                {PACING_SUGGESTIONS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => setDirectionDraft((prev) => ({ ...prev, pacing: chip }))}
                    className="px-1.5 py-0.5 rounded bg-card hover:bg-canvas border border-subtle text-[10px] text-text-muted hover:text-text-primary transition"
                  >
                    {chip}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className={fieldLabelClass}>Negative Guards (comma-separated)</label>
              <input
                type="text"
                value={guardsDraft}
                onChange={(e) => setGuardsDraft(e.target.value)}
                placeholder="e.g. No CGI polish, no lens flare"
                className={cn(inputClass, 'mt-1')}
              />
            </div>

            <div>
              <label className={fieldLabelClass}>Director Notes</label>
              <textarea
                rows={3}
                value={directionDraft.notes ?? ''}
                onChange={(e) =>
                  setDirectionDraft((prev) => ({ ...prev, notes: e.target.value }))
                }
                placeholder="Visual grammar, framing rules, or coverage priorities…"
                className={cn(inputClass, 'mt-1 resize-none')}
              />
            </div>
          </div>
        )}
      </div>

      </Tabs.Root>

      {/* Refine Bar */}
      {activeTab === 'panels' && panels.length > 0 && (
        <div className="shrink-0 px-4 py-2 border-t border-subtle bg-surface">
          <form className="flex gap-2" onSubmit={(event) => {
            if (event.target !== event.currentTarget) return;
            event.preventDefault();
            if (!isSaving && refinePrompt.trim() && !generation.running) void runPlanner('refine', refinePrompt.trim());
          }}>
            <input aria-label="Refine storyboard" value={refinePrompt} onChange={(event) => setRefinePrompt(event.target.value)}
              placeholder="Refine panels, framing, pacing, or cuts…" className={cn(inputClass, 'min-w-0 flex-1')} />
            <StoryboardTextSettings action="storyboard refinement" model={refineModel} actionButton={
              <Button type="submit" size="sm" variant="ghost" disabled={isSaving || generation.running || !refinePrompt.trim() || !refineModel.available}>
                <Sparkles />Refine
              </Button>
            } />
          </form>
        </div>
      )}

      {(saveIssue || (generation.error && !plannerIssueDismissed) || (generation.running && plannerAction !== 'breakdown')) && (
        <div className="max-h-[24vh] shrink-0 space-y-2 overflow-y-auto border-t border-subtle bg-surface px-4 py-2">
          {generation.error && !plannerIssueDismissed && (
            <div className="rounded-lg border border-subtle bg-card px-3 py-2">
              <div className="flex items-center gap-2 text-xs font-semibold">
                <AlertCircle aria-hidden className="size-4 shrink-0 text-danger" />
                {plannerAction === 'insert' ? 'Panel draft unavailable' : plannerAction === 'breakdown' ? 'Scene breakdown unavailable' : 'Storyboard refinement unavailable'}
                <button type="button" aria-label="Dismiss generation error" onClick={() => setPlannerIssueDismissed(true)}
                  className="ml-auto grid size-7 place-items-center rounded-md text-text-muted hover:bg-canvas hover:text-text-primary focus-visible:outline focus-visible:outline-focus">
                  <X aria-hidden className="size-3.5" />
                </button>
              </div>
              <GenerationFeedback {...generation} onStop={generation.stop} />
              <button type="button" disabled={isSaving || generation.running || (plannerAction === 'breakdown' && panels.length > 0)} onClick={() => void runPlanner(plannerAction, plannerInstruction, plannerGap, coverageTarget)}
                className="rounded px-2 py-1 text-xs font-medium underline underline-offset-2 hover:bg-canvas focus-visible:outline focus-visible:outline-focus">
                Retry {plannerAction === 'insert' ? 'panel draft' : plannerAction === 'breakdown' ? 'breakdown' : 'refinement'}
              </button>
            </div>
          )}
          {generation.running && plannerAction !== 'breakdown' && (
            <GenerationFeedback {...generation} onStop={generation.stop} />
          )}
          {saveIssue && (
            <div role="alert" className="flex gap-2 rounded-lg border border-subtle bg-card px-3 py-2 text-xs">
              <AlertCircle aria-hidden className="mt-0.5 size-4 shrink-0 text-danger" />
              <div className="min-w-0 space-y-1 break-words">
                <p className="font-semibold">Storyboard changes weren’t saved</p>
                <p className="whitespace-pre-wrap text-text-muted">{saveIssue.message}</p>
                <p>{saveIssue.conflict
                  ? 'Your edits are still here. Use the project save controls to review the conflict.'
                  : 'Your edits are still here. Use Apply to retry or Cancel to discard them.'}</p>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Sticky Footer */}
      <div className="shrink-0 flex items-center justify-between gap-2 bg-surface px-4 py-2.5 border-t border-subtle">
        <span className="text-[11px] font-mono text-text-muted">
          {isDirty ? 'Unsaved changes' : justApplied ? '✓ Applied' : 'Up to date'}
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={!isDirty || isSaving}
            onClick={handleCancel}
            className="h-7 px-2.5 rounded-lg bg-card hover:bg-surface border border-subtle text-[11px] font-mono text-text-muted hover:text-text-primary transition disabled:opacity-40 disabled:pointer-events-none"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!isDirty || isSaving || singleJobsRunning}
            onClick={() => void persistStoryboard()}
            className="h-7 px-2.5 rounded-lg bg-text-primary hover:opacity-90 text-surface text-[11px] font-mono font-medium inline-flex items-center gap-1 transition disabled:opacity-40 disabled:pointer-events-none"
          >
            {isSaving ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" />}
            <span>{isSaving ? 'Applying…' : 'Apply'}</span>
          </button>
        </div>
      </div>
    </div>
    </StoryboardMenuContext.Provider>
  );
}

/** Field → owner map for the storyboard planner input (recorded on the server trace, never used for generation). */
function storyboardPlannerContextSources(ids: {
  storyboardId: string; sceneNodeId?: string; scriptNodeId?: string; scriptSceneId?: string; productionSceneId?: string; assetIds: string[];
}) {
  const scene = (path: string) => ({ stage: 'scene', nodeId: ids.sceneNodeId, path });
  const script = (path: string) => ({ stage: 'script', nodeId: ids.scriptNodeId, path: `artifacts.scenes[${ids.scriptSceneId ?? '?'}].${path}` });
  return {
    fps: { stage: 'project', path: 'project.fps' },
    'scene.slugline': ids.scriptSceneId ? script('slugline') : scene('title'),
    'scene.objective': ids.scriptSceneId ? script('objective') : scene('prompt'),
    'scene.targetDurationSec': { stage: 'scene', path: `project.scenes[${ids.productionSceneId ?? '?'}].targetDurationSec` },
    'scene.environment': scene('artifacts.environment'),
    'scene.blocking': scene('artifacts.blocking'),
    'scene.continuity': scene('artifacts.continuity'),
    'scene.elements': script('elements'),
    'scene.scriptDialogue': script('elements (dialogue)'),
    'scene.scriptAction': script('elements (action)'),
    direction: { stage: 'direction', nodeId: ids.storyboardId, path: 'effectiveDirection(storyboard) + filmCameraApproach(idea)' },
    assets: { stage: 'asset', path: 'resolveNodeAssets(storyboard).active', assetIds: ids.assetIds },
    currentPanels: { stage: 'storyboard', nodeId: ids.storyboardId, path: 'storyboardPanels' },
  };
}
