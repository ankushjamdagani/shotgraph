import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  ASPECT_RATIOS,
  canonicalAspectRatio,
} from '../../../../../server/src/domain/aspectRatio';
import type { ScreenplayScene } from '../../../../../server/src/domain/screenplay';
import {
  compileScriptAction,
  compileScriptDialogue,
} from '../../../../../server/src/domain/screenplay';
import {
  PANEL_TRANSITIONS,
  SHOT_SIZES,
  isStoryboardFrameStale,
  type StoryboardFrameStyle,
  type StoryboardPanel,
} from '../../../../../server/src/domain/storyboard';
import type { FilmProject, NodeDirection, VersionNode } from '../../../types';
import { apiFetch } from '../../../services/api';
import { toast } from '../../../services/toastService';
import { useSkillGeneration } from '../../../services/useSkillGeneration';
import { useHudDraft } from '../graph/HudDraftContext';
import { GenerationFeedback } from '../../ui/generation-feedback';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select';
import { cn } from '../../ui/cn';
import { RefineBar } from './RefineBar';
import { NodeAssetsTab } from '../../assets/NodeAssetsTab';
import { resolveClientNodeAssets } from '../../../utils/resolveClientAssets';
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  ExternalLink,
  Film,
  Image as ImageIcon,
  Loader2,
  PanelsTopLeft,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';

type StoryboardTab = 'panels' | 'assets' | 'direction';

const LENS_OPTIONS = ['18mm', '24mm', '35mm', '50mm', '85mm', '135mm'];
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
];
const EYELINE_OPTIONS = ['L -> R', 'R -> L', 'To Camera', 'Neutral'];
const PACING_SUGGESTIONS = ['Tight & urgent', 'Measured', 'Lingering & still', 'Building tension'];
const MOOD_SUGGESTIONS = ['Tense & claustrophobic', 'Warm & nostalgic', 'Cold & clinical', 'Electric dusk'];

const FRAME_STYLE_OPTIONS: Array<{ id: StoryboardFrameStyle; label: string }> = [
  { id: 'storyboard_sketch', label: 'Storyboard sketch' },
  { id: 'cinematic_frame', label: 'Cinematic frame' },
];

interface FrameProviderDescriptor {
  id: string;
  label: string;
  defaultModelId: string;
  availability: { status: 'ready' | 'missing_credentials' | 'unavailable'; reason?: string };
}

interface PanelFrameJobState {
  jobId: string;
  status: 'queued' | 'running' | 'complete' | 'failed';
  error?: string;
}

interface BatchFrameJobState {
  jobId: string;
  status: 'queued' | 'running' | 'complete' | 'failed';
  total: number;
  completed: number;
  error?: string;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function frameAspectCss(ratio: string | undefined): string {
  const [width, height] = (ratio ?? '16:9').split(':');
  return width && height ? `${width} / ${height}` : '16 / 9';
}


const SHOT_SIZE_TO_TYPE: Record<string, string> = {
  EWS: 'extreme_wide',
  WS: 'wide_establishing',
  MS: 'medium_shot',
  MCU: 'medium_close_up',
  CU: 'close_up',
  ECU: 'extreme_close_up',
  OTS: 'over_the_shoulder',
  POV: 'pov',
  Insert: 'macro_detail',
};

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

function makeDefaultPanels(node: VersionNode): StoryboardPanel[] {
  if (Array.isArray(node.storyboardPanels) && node.storyboardPanels.length > 0) {
    return node.storyboardPanels.map((p, idx) => ({
      id: p.id || `pnl-${idx + 1}`,
      label: p.label || `Panel ${String(idx + 1).padStart(2, '0')}`,
      beat: p.beat || '',
      shotSize: p.shotSize || 'WS',
      lens: p.lens || '24mm',
      movement: p.movement || 'Static',
      dialogueCue: p.dialogueCue || '',
      transition: p.transition || 'Cut',
      eyeline: p.eyeline || '',
      notes: p.notes || '',
      duration: p.duration ?? 4.0,
      reference: p.reference || '',
      referenceAssetId: p.referenceAssetId,
      referenceVariantId: p.referenceVariantId,
      subjectAssetIds: p.subjectAssetIds,
      frame: p.frame,
      frameTakes: p.frameTakes,
      frameError: p.frameError,
      linkedShotId: p.linkedShotId,
    }));
  }
  return [
    {
      id: 'pnl-1',
      label: 'Panel 01: Establishing',
      beat: node.prompt || '',
      shotSize: 'WS',
      lens: '24mm',
      movement: 'Static',
      dialogueCue: '',
      transition: 'Cut',
      eyeline: '',
      notes: '',
      duration: 4.0,
      reference: '',
    },
  ];
}

function normalizePanelPayload(panel: StoryboardPanel): StoryboardPanel {
  const next: StoryboardPanel = {
    id: panel.id,
    beat: panel.beat ?? '',
    notes: panel.notes ?? '',
  };
  if (panel.label?.trim()) next.label = panel.label.trim();
  if (panel.shotSize?.trim()) next.shotSize = panel.shotSize.trim();
  if (panel.lens?.trim()) next.lens = panel.lens.trim();
  if (panel.movement?.trim()) next.movement = panel.movement.trim();
  if (panel.dialogueCue?.trim()) next.dialogueCue = panel.dialogueCue.trim();
  if (panel.transition?.trim()) next.transition = panel.transition.trim();
  if (panel.eyeline?.trim()) next.eyeline = panel.eyeline.trim();
  if (typeof panel.duration === 'number' && panel.duration > 0) next.duration = panel.duration;
  if (panel.reference?.trim()) next.reference = panel.reference.trim();
  if (panel.referenceAssetId?.trim()) next.referenceAssetId = panel.referenceAssetId.trim();
  if (panel.referenceVariantId?.trim()) next.referenceVariantId = panel.referenceVariantId.trim();
  if (panel.subjectAssetIds && panel.subjectAssetIds.length > 0) {
    next.subjectAssetIds = Array.from(new Set(panel.subjectAssetIds));
  }
  return next;
}

function resolveMediaPreviewSrc(projectId: string, ref?: string): string | null {
  const trimmed = ref?.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('data:') || trimmed.startsWith('/api/')) {
    return trimmed;
  }
  return `/api/projects/${projectId}/media/${trimmed.replace(/^\//, '')}`;
}

interface StoryboardFloatingHudProps {
  node: VersionNode;
  project: FilmProject;
  onUpdateProject: (project: FilmProject) => void;
  onClose: () => void;
  onAutoAddNextStage?: (nodeId: string, nextStage: string) => void;
  onOpenAsset?: (assetId: string) => void;
  onFocusNode?: (nodeId: string) => void;
}

export function StoryboardFloatingHud({
  node,
  project,
  onUpdateProject,
  onClose,
  onAutoAddNextStage,
  onOpenAsset,
  onFocusNode,
}: StoryboardFloatingHudProps) {
  const [activeTab, setActiveTab] = useState<StoryboardTab>('panels');

  const initialPanels = useMemo(() => makeDefaultPanels(node), [node]);
  const initialAspectRatio = useMemo(
    () =>
      canonicalAspectRatio(node.artifacts?.metadata?.aspectRatio) ??
      canonicalAspectRatio(project.aspectRatio) ??
      '16:9',
    [node.artifacts?.metadata?.aspectRatio, project.aspectRatio],
  );
  const savedDirection = useMemo<NodeDirection>(() => node.direction ?? {}, [node.direction]);
  const savedGuardsText = useMemo(
    () => (node.direction?.negativeGuards ?? []).join(', '),
    [node.direction],
  );

  const [panels, setPanels] = useState<StoryboardPanel[]>(initialPanels);
  const [aspectRatio, setAspectRatio] = useState<string>(initialAspectRatio);
  const [directionDraft, setDirectionDraft] = useState<NodeDirection>(savedDirection);
  const [guardsDraft, setGuardsDraft] = useState(savedGuardsText);

  const [refinePrompt, setRefinePrompt] = useState('');
  const [copied, setCopied] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [justApplied, setJustApplied] = useState(false);
  const [spawningPanelId, setSpawningPanelId] = useState<string | null>(null);
  const [providers, setProviders] = useState<FrameProviderDescriptor[]>([]);
  const [providerId, setProviderId] = useState('antigravity-cli');
  const [workflows, setWorkflows] = useState<Array<{ id: string; name: string; kind: string }>>([]);
  const [workflowId, setWorkflowId] = useState('');
  const [staleFrames, setStaleFrames] = useState<Record<string, string>>({});
  const [frameSelections, setFrameSelections] = useState<Record<string, string>>({});
  const workflowMissing = providerId === 'comfyui' && !workflows.some((workflow) => workflow.id === workflowId);
  const [frameStyle, setFrameStyle] = useState<StoryboardFrameStyle>('storyboard_sketch');
  const [panelJobs, setPanelJobs] = useState<Record<string, PanelFrameJobState>>({});
  const [batchJob, setBatchJob] = useState<BatchFrameJobState | null>(null);

  const activeEngine =
    node.modelEngine === 'external' ? 'antigravity-cli' : node.modelEngine || 'antigravity-cli';
  const generation = useSkillGeneration(activeEngine, 'script');

  const parentSceneNode = useMemo(() => {
    const incomingEdge = Object.values(project.edges ?? {}).find((e) => e.targetNodeId === node.id);
    const candidate =
      (node.parentId ? project.nodes[node.parentId] : undefined) ??
      (incomingEdge ? project.nodes[incomingEdge.sourceNodeId] : undefined);
    if (candidate?.stage === 'scene') return candidate;
    if (node.sceneId) {
      return Object.values(project.nodes).find(
        (n) => n.stage === 'scene' && n.sceneId === node.sceneId,
      );
    }
    return undefined;
  }, [node.id, node.parentId, node.sceneId, project.edges, project.nodes]);

  const productionScene = useMemo(
    () => project.scenes?.find((s) => s.id === (node.sceneId ?? parentSceneNode?.sceneId)),
    [node.sceneId, parentSceneNode?.sceneId, project.scenes],
  );

  const linkedScriptScene = useMemo<ScreenplayScene | undefined>(() => {
    const scriptSceneId = parentSceneNode?.artifacts?.scriptSceneId as string | undefined;
    if (!scriptSceneId) return undefined;
    const scriptNodes = Object.values(project.nodes).filter(
      (n) => n.stage === 'script' && Array.isArray(n.artifacts?.scenes),
    );
    for (const sNode of scriptNodes) {
      const found = (sNode.artifacts.scenes as ScreenplayScene[]).find(
        (sc) => sc.id === scriptSceneId,
      );
      if (found) return found;
    }
    return undefined;
  }, [parentSceneNode?.artifacts?.scriptSceneId, project.nodes]);

  const inheritedDirection = useMemo(() => {
    const merged: NodeDirection = {};
    let cur: VersionNode | undefined = node.parentId ? project.nodes[node.parentId] : undefined;
    const chain: VersionNode[] = [];
    while (cur) {
      chain.unshift(cur);
      cur = cur.parentId ? project.nodes[cur.parentId] : undefined;
    }
    for (const ancestor of chain) {
      if (ancestor.direction) Object.assign(merged, ancestor.direction);
    }
    return merged;
  }, [node.parentId, project.nodes]);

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

  const boundAssetsSummary = useMemo(() => {
    const ids = new Set<string>();
    for (const b of parentSceneNode?.assetBindings ?? []) ids.add(b.assetId);
    for (const b of node.assetBindings ?? []) ids.add(b.assetId);
    for (const ex of node.excludedAssetIds ?? []) ids.delete(ex);
    return Array.from(ids)
      .map((id) => project.assets?.[id])
      .filter(Boolean)
      .map((asset) => ({
        name: asset!.name,
        category: asset!.category,
        role: asset!.coreDescription,
      }));
  }, [node.assetBindings, node.excludedAssetIds, parentSceneNode?.assetBindings, project.assets]);

  const totalDuration = panels.reduce((acc, p) => acc + (p.duration ?? 4.0), 0);
  const sceneBudgetSec =
    parentSceneNode?.plannedDurationSec ?? productionScene?.targetDurationSec ?? undefined;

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
      setPanels(makeDefaultPanels(node));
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
        linkedShotId: saved.linkedShotId,
      };
    }));
  }, [savedPanelsKey]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await apiFetch('/api/assets/providers', { errorToast: false });
        const data = await response.json().catch(() => ({}));
        if (cancelled || !Array.isArray(data.providers)) return;
        const list = data.providers as FrameProviderDescriptor[];
        setProviders(list);
        const ready =
          list.find(
            (provider) =>
              provider.id === 'antigravity-cli' && provider.availability.status === 'ready',
          ) ?? list.find((provider) => provider.availability.status === 'ready');
        if (ready) setProviderId(ready.id);
        else if (list[0]) setProviderId(list[0].id);
      } catch {
        // Provider discovery is best-effort; generation will report the real error.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const panelProviders = useMemo<FrameProviderDescriptor[]>(
    () =>
      providers.length > 0
        ? providers
        : [
            {
              id: 'antigravity-cli',
              label: 'Antigravity CLI',
              defaultModelId: 'default',
              availability: { status: 'ready' },
            },
          ],
    [providers],
  );

  const castAssets = useMemo(
    () => resolveClientNodeAssets(project, node.id).active,
    [node.id, project],
  );

  useEffect(() => {
    if (providerId !== 'comfyui') return;
    const controller = new AbortController();
    void apiFetch(`/api/projects/${project.id}/comfy/workflows`, {
      signal: controller.signal, errorToast: false,
    }).then(async (response) => {
      if (!response.ok) return;
      const data = await response.json();
      if (controller.signal.aborted) return;
      setWorkflows((data.workflows ?? []).filter((workflow: { kind: string } | null) => workflow?.kind === 'image'));
    }).catch(() => {});
    return () => controller.abort();
  }, [project.id, providerId]);

  const selectedWorkflowId = providerId === 'comfyui' ? workflowId : '';
  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({
      style: frameStyle, aspectRatio,
    });
    void apiFetch(`/api/projects/${project.id}/nodes/${node.id}/storyboard-frame-status?${query}`, {
      signal: controller.signal, errorToast: false,
    }).then(async (response) => {
      if (!response.ok) return;
      const data = await response.json();
      if (!controller.signal.aborted) setStaleFrames(data.staleFrames ?? {});
    }).catch(() => {});
    return () => controller.abort();
  }, [project.id, project.revision, node.id, frameStyle, aspectRatio]);

  const frameIsOutdated = (panel: StoryboardPanel) =>
    Boolean(panel.frame && staleFrames[panel.id] === panel.frame.id) ||
    isStoryboardFrameStale(panel, { aspectRatio, style: frameStyle });

  const batchRunning = batchJob?.status === 'running' || batchJob?.status === 'queued';
  const singleJobsRunning = Object.values(panelJobs).some(
    (job) => job.status === 'queued' || job.status === 'running',
  );
  const framesToGenerate = panels.filter((panel) => !panel.frame || frameIsOutdated(panel)).length;

  const persistStoryboard = async (): Promise<boolean> => {
    if (singleJobsRunning || batchRunning) {
      toast.warning('Wait for the frame job to finish before applying.');
      return false;
    }
    setIsSaving(true);
    try {
      const cleanedDir = cleanDirection(directionDraft, guardsDraft);
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}`, {
        method: 'PATCH',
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
        }),
      });
      const result = await response.json();
      if (!response.ok || !result.project) {
        toast.error(result.error || 'Failed to save storyboard changes');
        return false;
      }
      onUpdateProject(result.project);
      setFrameSelections({});
      setJustApplied(true);
      setTimeout(() => setJustApplied(false), 2000);
      return true;
    } catch (err) {
      console.error('Failed to save storyboard HUD:', err);
      toast.error('Failed to save storyboard changes');
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  useHudDraft(isDirty, () => persistStoryboard(), {
    signature: JSON.stringify({ panels, aspectRatio, directionDraft, guardsDraft }),
  });

  const handleCancel = () => {
    setPanels(makeDefaultPanels(node));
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

  const pollPanelFrameJob = async (panelId: string, jobId: string) => {
    for (let attempt = 0; attempt < 240; attempt += 1) {
      await sleep(attempt === 0 ? 300 : 1200);
      if (!aliveRef.current) return;
      let data;
      try {
        const response = await apiFetch(
          `/api/projects/${project.id}/nodes/${node.id}/storyboard-jobs/${jobId}`,
          { errorToast: false },
        );
        data = await response.json();
      } catch (error) {
        if (!aliveRef.current) return;
        const message = error instanceof Error ? error.message : 'Could not check frame generation.';
        setPanelJobs((previous) => ({
          ...previous,
          [panelId]: { jobId, status: 'failed', error: message },
        }));
        toast.error(message);
        return;
      }
      if (!aliveRef.current) return;
      const job = data.job;
      setPanelJobs((previous) => ({
        ...previous,
        [panelId]: { jobId, status: job.status, error: job.error },
      }));
      if (job.status === 'complete') {
        if (data.project) onUpdateProject(data.project);
        setPanelJobs((previous) => {
          const next = { ...previous };
          delete next[panelId];
          return next;
        });
        toast.success('Frame generated');
        return;
      }
      if (job.status === 'failed') {
        if (data.project) onUpdateProject(data.project);
        toast.error(job.error || 'Frame generation failed.');
        return;
      }
    }
    setPanelJobs((previous) => ({
      ...previous,
      [panelId]: { jobId, status: 'failed', error: 'Generation timed out.' },
    }));
  };

  const handleGenerateFrame = async (panel: StoryboardPanel) => {
    if (isDirectionDirty) {
      toast.warning('Apply Direction changes before generating a frame.');
      return;
    }
    const existingJob = panelJobs[panel.id];
    if (
      (existingJob && (existingJob.status === 'queued' || existingJob.status === 'running')) ||
      batchJob?.status === 'running' ||
      batchJob?.status === 'queued'
    ) {
      return;
    }
    if (!(node.storyboardPanels ?? []).some((saved) => saved.id === panel.id)) {
      toast.warning('Apply this panel before generating a frame.');
      return;
    }
    const savedInput = normalizePanelPayload(panel);
    const panelSnapshot = {
      label: savedInput.label ?? null,
      beat: savedInput.beat,
      shotSize: savedInput.shotSize ?? null,
      lens: savedInput.lens ?? null,
      movement: savedInput.movement ?? null,
      dialogueCue: savedInput.dialogueCue ?? null,
      eyeline: savedInput.eyeline ?? null,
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
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            providerId,
            ...(selectedWorkflowId ? { workflowId: selectedWorkflowId } : {}),
            requestId: crypto.randomUUID(),
            style: frameStyle,
            aspectRatio,
            panelSnapshot,
          }),
        },
      );
      const data: any = await response.json().catch(() => ({}));
      if (!response.ok || !data.job) {
        toast.error(data.error || 'Could not start frame generation.');
        return;
      }
      setPanelJobs((previous) => ({
        ...previous,
        [panel.id]: { jobId: data.job.id, status: 'queued' },
      }));
      void pollPanelFrameJob(panel.id, data.job.id);
    } catch (error) {
      console.error('Failed to start storyboard frame generation:', error);
      toast.error('Could not start frame generation.');
    }
  };

  const pollBatchFrameJob = async (jobId: string) => {
    for (let attempt = 0; attempt < 1600; attempt += 1) {
      await sleep(attempt === 0 ? 500 : 1500);
      if (!aliveRef.current) return;
      let data;
      try {
        const response = await apiFetch(
          `/api/projects/${project.id}/nodes/${node.id}/storyboard-jobs/${jobId}`,
          { errorToast: false },
        );
        data = await response.json();
      } catch (error) {
        if (!aliveRef.current) return;
        const message = error instanceof Error ? error.message : 'Could not check frame generation.';
        setBatchJob((previous) => (previous ? { ...previous, status: 'failed' } : previous));
        toast.error(message);
        return;
      }
      if (!aliveRef.current) return;
      const job = data.job;
      setBatchJob({
        jobId,
        status: job.status,
        total: job.panelIds?.length ?? 0,
        completed: job.completedPanelIds?.length ?? 0,
        ...(job.error ? { error: job.error } : {}),
      });
      if (job.status === 'complete' || job.status === 'failed') {
        if (data.project) onUpdateProject(data.project);
        if (job.status === 'complete') {
          const failedCount = job.failed?.length ?? 0;
          toast.success(`Generated ${job.completedPanelIds?.length ?? 0} frame(s)`);
          if (failedCount > 0) toast.warning(`${failedCount} panel(s) failed to generate.`);
        } else {
          toast.error(job.error || 'Batch frame generation failed.');
        }
        return;
      }
    }
    setBatchJob((previous) => (previous ? { ...previous, status: 'failed' } : previous));
    toast.error('Batch frame generation timed out.');
  };

  const handleGenerateMissingFrames = async () => {
    if (batchJob?.status === 'running' || batchJob?.status === 'queued') return;
    if (isDirty) {
      toast.warning('Apply or discard panel edits before batch generation.');
      return;
    }
    try {
      const response = await apiFetch(
        `/api/projects/${project.id}/nodes/${node.id}/storyboard-frames/batch`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            providerId,
            ...(selectedWorkflowId ? { workflowId: selectedWorkflowId } : {}),
            requestId: crypto.randomUUID(),
            style: frameStyle,
            aspectRatio,
            onlyMissing: true,
          }),
        },
      );
      const data: any = await response.json().catch(() => ({}));
      if (!response.ok || !data.job) {
        toast.warning(data.error || 'Nothing to generate.');
        return;
      }
      setBatchJob({
        jobId: data.job.id,
        status: 'queued',
        total: data.job.panelIds?.length ?? 0,
        completed: 0,
      });
      void pollBatchFrameJob(data.job.id);
    } catch (error) {
      console.error('Failed to start storyboard batch generation:', error);
      toast.error('Could not start batch generation.');
    }
  };

  const handleImportFrame = async (panel: StoryboardPanel, file: File) => {
    if (!node.storyboardPanels?.some((saved) => saved.id === panel.id)) {
      toast.warning('Apply this panel before importing a frame.');
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      toast.error('Frame image must be under 12 MB.');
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
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ base64 }),
        },
      );
      const data: any = await response.json().catch(() => ({}));
      if (!response.ok || !data.frame) {
        toast.error(data.error || 'Could not import frame.');
        return;
      }
      if (data.project) onUpdateProject(data.project);
      toast.success('Frame imported');
    } catch (error) {
      console.error('Failed to import storyboard frame:', error);
      toast.error('Could not import frame.');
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
    setPanels((items) => {
      const target = index + direction;
      if (target < 0 || target >= items.length) return items;
      const updated = [...items];
      [updated[index], updated[target]] = [updated[target], updated[index]];
      return updated;
    });
  };

  const duplicatePanel = (index: number) => {
    const source = panels[index];
    if (!source) return;
    const copy: StoryboardPanel = {
      ...source,
      id: `pnl-${Date.now()}`,
      label: `${source.label || `Panel ${String(index + 1).padStart(2, '0')}`} (Copy)`,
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
  };

  const removePanel = (id: string) => {
    if (panels.length <= 1) {
      toast.warning('A storyboard must have at least one keyframe panel.');
      return;
    }
    setPanels((items) => items.filter((item) => item.id !== id));
    setFrameSelections((previous) => Object.fromEntries(
      Object.entries(previous).filter(([panelId]) => panelId !== id),
    ));
  };

  const addPanel = () => {
    const nextIdx = panels.length + 1;
    const newPanel: StoryboardPanel = {
      id: `pnl-${Date.now()}`,
      label: `Panel ${String(nextIdx).padStart(2, '0')}`,
      beat: '',
      shotSize: 'MS',
      lens: '35mm',
      movement: 'Push-In',
      dialogueCue: '',
      transition: 'Cut',
      eyeline: '',
      notes: '',
      duration: 3.5,
      reference: '',
    };
    setPanels((items) => [...items, newPanel]);
  };

  const handleCopyStoryboard = () => {
    const lines = [
      `STORYBOARD: ${node.title.toUpperCase()}`,
      `ASPECT RATIO: ${aspectRatio} · RUNTIME: ${totalDuration.toFixed(1)}s · ${panels.length} PANELS`,
      '',
      ...panels.map(
        (p, i) =>
          `[${i + 1}] ${p.label || `Panel ${i + 1}`} (${(p.duration ?? 4.0).toFixed(1)}s) · ${[p.shotSize, p.lens, p.movement].filter(Boolean).join(' · ')}${p.transition ? ` · ${p.transition}` : ''}\nBEAT: ${p.beat}${p.dialogueCue ? `\nAUDIO/CUE: ${p.dialogueCue}` : ''}${p.eyeline ? `\nEYELINE: ${p.eyeline}` : ''}${p.notes ? `\nNOTES: ${p.notes}` : ''}\n`,
      ),
    ];
    navigator.clipboard.writeText(lines.join('\n'));
    setCopied(true);
    toast.success('Storyboard shotlist copied to clipboard');
    setTimeout(() => setCopied(false), 2000);
  };

  const runPlanner = async (instruction?: string) => {
    const sceneEnv = parentSceneNode?.artifacts?.environment
      ? {
          locationLook: String(parentSceneNode.artifacts.environment.locationLook ?? ''),
          timeAndWeather: String(parentSceneNode.artifacts.environment.timeAndWeather ?? ''),
          lightingSetup: String(parentSceneNode.artifacts.environment.lightingSetup ?? ''),
        }
      : undefined;
    const sceneBlocking = parentSceneNode?.artifacts?.blocking
      ? {
          spatialLayout: String(parentSceneNode.artifacts.blocking.spatialLayout ?? ''),
          cameraAxisNote: String(parentSceneNode.artifacts.blocking.cameraAxisNote ?? ''),
        }
      : undefined;
    const sceneContinuity = parentSceneNode?.artifacts?.continuity
      ? {
          enteringState: String(parentSceneNode.artifacts.continuity.enteringState ?? ''),
          exitingState: String(parentSceneNode.artifacts.continuity.exitingState ?? ''),
        }
      : undefined;
    const dirSummary = [
      directionDraft.mood || inheritedDirection.mood,
      directionDraft.tone || inheritedDirection.tone,
      directionDraft.pacing || inheritedDirection.pacing,
      directionDraft.notes || inheritedDirection.notes,
    ]
      .filter(Boolean)
      .join(' · ');

    const outcome = await generation.run<{
      result?: { panels?: StoryboardPanel[] };
      output?: { panels?: StoryboardPanel[] };
      panels?: StoryboardPanel[];
    }>({
      projectId: project.id,
      skillId: 'skill-storyboard-planner',
      targetNodeId: node.id,
      autoAttach: false,
      modelEngine: node.modelEngine,
      modelName: node.modelName,
      input: {
        scene: {
          slugline:
            linkedScriptScene?.slugline ||
            parentSceneNode?.title ||
            productionScene?.name ||
            node.title,
          objective: linkedScriptScene?.objective || parentSceneNode?.prompt || node.prompt || '',
          targetDurationSec: sceneBudgetSec,
          ...(sceneEnv ? { environment: sceneEnv } : {}),
          ...(sceneBlocking ? { blocking: sceneBlocking } : {}),
          ...(sceneContinuity ? { continuity: sceneContinuity } : {}),
          ...(linkedScriptScene
            ? {
                scriptDialogue: compileScriptDialogue([linkedScriptScene]),
                scriptAction: compileScriptAction([linkedScriptScene]),
              }
            : {}),
        },
        ...(dirSummary ? { direction: dirSummary } : {}),
        ...(boundAssetsSummary.length > 0 ? { assets: boundAssetsSummary } : {}),
        aspectRatio,
        targetPanels: instruction ? panels.length : Math.max(3, Math.min(6, panels.length || 4)),
        ...(instruction ? { currentPanels: panels.map(normalizePanelPayload), instruction } : {}),
      },
    });

    const nextPanels = outcome?.result?.panels ?? outcome?.output?.panels ?? outcome?.panels;
    if (Array.isArray(nextPanels) && nextPanels.length > 0) {
      setPanels((currentPanels) => {
        const existingById = new Map(currentPanels.map((panel) => [panel.id, panel]));
        return nextPanels.map((p, idx) => {
          const existing = existingById.get(p.id);
          return {
            id: p.id || `pnl-${Date.now()}-${idx}`,
            label: p.label || `Panel ${String(idx + 1).padStart(2, '0')}`,
            beat: p.beat || '',
            shotSize: p.shotSize || 'WS',
            lens: p.lens || '35mm',
            movement: p.movement || 'Static',
            dialogueCue: p.dialogueCue || '',
            transition: p.transition || 'Cut',
            eyeline: p.eyeline || '',
            notes: p.notes || '',
            duration: p.duration ?? 4.0,
            reference: p.reference || '',
            referenceAssetId: p.referenceAssetId,
            referenceVariantId: p.referenceVariantId,
            subjectAssetIds: p.subjectAssetIds,
            frame: existing?.frame,
            frameTakes: existing?.frameTakes,
            frameError: existing?.frameError,
            linkedShotId: existing?.linkedShotId,
          };
        });
      });
      if (instruction) setRefinePrompt('');
      toast.success(
        instruction
          ? 'Refined storyboard panels in draft — click Apply to save'
          : `Drafted ${nextPanels.length} storyboard panels — click Apply to save`,
      );
    }
  };

  const handleCreateShotFromPanel = async (panel: StoryboardPanel, index: number) => {
    if (panel.linkedShotId && project.nodes[panel.linkedShotId]) {
      onFocusNode?.(panel.linkedShotId);
      return;
    }
    if (isDirty || !node.storyboardPanels?.some((saved) => saved.id === panel.id)) {
      toast.warning('Apply storyboard changes before creating a Shot.');
      return;
    }
    setSpawningPanelId(panel.id);
    try {
      const shotPrompt = [
        panel.beat,
        panel.notes ? `Composition: ${panel.notes}` : '',
        panel.dialogueCue ? `Cue: ${panel.dialogueCue}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      const shotType = (panel.shotSize && SHOT_SIZE_TO_TYPE[panel.shotSize]) || 'medium_shot';
      const response = await apiFetch(`/api/projects/${project.id}/nodes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stage: 'shot',
          storyboardPanelId: panel.id,
          parentId: node.id,
          sceneId: node.sceneId ?? parentSceneNode?.sceneId,
          title: panel.label || `Shot ${index + 1}`,
          prompt: shotPrompt,
          plannedDurationSec: panel.duration ?? 4.0,
          shotContextOverrides: {
            shotType,
            ...(panel.lens ? { lensFocalLength: panel.lens } : {}),
            ...(panel.movement ? { cameraMovement: panel.movement } : {}),
            aspectRatio: canonicalAspectRatio(aspectRatio) ?? '16:9',
            ...(panel.eyeline ? { continuityNotes: `Eyeline: ${panel.eyeline}` } : {}),
          },
        }),
      });
      const result = await response.json();
      if (!response.ok || !result.node) {
        toast.error(result.error || 'Failed to create Shot from panel');
        return;
      }
      if (result.project) onUpdateProject(result.project);
      toast.success(`Created Shot from ${panel.label || `Panel ${index + 1}`}`);
    } catch (err) {
      console.error('Failed to spawn shot from panel:', err);
      toast.error('Failed to create Shot from panel');
    } finally {
      setSpawningPanelId(null);
    }
  };

  return (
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
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-md text-text-muted hover:text-text-primary hover:bg-card transition"
            title="Close"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-1 px-4 py-1.5">
          {(
            [
              ['panels', `Panels (${panels.length})`],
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
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-3.5 custom-scrollbar">
        {activeTab === 'panels' && (
          <>
            {/* Deck Telemetry & Actions */}
            <div className="rounded-xl border border-subtle bg-card p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
                  <Film className="size-3" />
                  <span>Animatic Deck</span>
                </span>
                <div className="flex items-center gap-1.5 font-mono text-[10px]">
                  <Clock className="size-3 text-text-muted" />
                  <span className="font-semibold text-text-primary tabular-nums">
                    {totalDuration.toFixed(1)}s
                  </span>
                  {sceneBudgetSec !== undefined && (
                    <span className="text-text-muted tabular-nums">
                      / {sceneBudgetSec.toFixed(1)}s scene
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className={fieldLabelClass}>Aspect Ratio</label>
                  <select
                    value={aspectRatio}
                    onChange={(e) => setAspectRatio(e.target.value)}
                    className="mt-1 w-full h-7 rounded-lg border border-subtle bg-canvas px-2 text-xs font-mono text-text-primary focus:border-text-primary focus:outline-none"
                  >
                    {ASPECT_RATIOS.map((ratio) => (
                      <option key={ratio} value={ratio}>
                        {ratio}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className={fieldLabelClass}>Coverage</label>
                  <div className="mt-1 flex items-center justify-between h-7 px-2.5 rounded-lg border border-subtle bg-canvas font-mono text-[11px] text-text-primary">
                    <span>
                      {panels.filter((p) => p.linkedShotId && project.nodes[p.linkedShotId]).length}/
                      {panels.length} shots
                    </span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className={fieldLabelClass}>Frame Provider</label>
                  <select
                    value={providerId}
                    onChange={(e) => setProviderId(e.target.value)}
                    className="mt-1 w-full h-7 rounded-lg border border-subtle bg-canvas px-2 text-[11px] font-mono text-text-primary focus:border-text-primary focus:outline-none"
                  >
                    {panelProviders.map((provider) => (
                      <option key={provider.id} value={provider.id}>
                        {provider.label}
                        {provider.availability.status !== 'ready' ? ' (unavailable)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={fieldLabelClass}>Frame Style</label>
                  <select
                    value={frameStyle}
                    onChange={(e) => setFrameStyle(e.target.value as StoryboardFrameStyle)}
                    className="mt-1 w-full h-7 rounded-lg border border-subtle bg-canvas px-2 text-[11px] font-mono text-text-primary focus:border-text-primary focus:outline-none"
                  >
                    {FRAME_STYLE_OPTIONS.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {providerId === 'comfyui' && (
                <div>
                  <label className={fieldLabelClass}>Image Workflow</label>
                  <Select value={workflowId} onValueChange={setWorkflowId}>
                    <SelectTrigger aria-label="Storyboard image workflow" className="mt-1 h-7 w-full">
                      <SelectValue placeholder={workflows.length ? 'Choose a workflow' : 'Import an image workflow in Project Settings'} />
                    </SelectTrigger>
                    <SelectContent>
                      {workflows.map((workflow) => (
                        <SelectItem key={workflow.id} value={workflow.id}>{workflow.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              <button
                type="button"
                onClick={() => void handleGenerateMissingFrames()}
                disabled={batchRunning || singleJobsRunning || workflowMissing || isDirty || framesToGenerate === 0}
                className="w-full inline-flex items-center justify-center gap-1.5 h-7 rounded-lg border border-subtle bg-surface hover:bg-canvas px-2.5 text-[11px] font-mono font-medium text-text-primary transition disabled:opacity-40 disabled:pointer-events-none"
                title={
                  isDirty
                    ? 'Apply or discard edits before batch generation.'
                    : framesToGenerate === 0
                      ? 'Every panel already has a current frame.'
                      : 'Generate frames for panels with no frame or stale input'
                }
              >
                {batchRunning ? <Loader2 className="size-3 animate-spin" /> : <Wand2 className="size-3" />}
                <span>
                  {batchRunning && batchJob
                    ? `Generating frames ${batchJob.completed}/${batchJob.total}…`
                    : singleJobsRunning
                      ? 'A frame is generating…'
                      : framesToGenerate > 0
                        ? `Generate Missing Frames (${framesToGenerate})`
                        : 'Frames up to date'}
                </span>
              </button>

              <div className="flex items-center gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => void runPlanner()}
                  disabled={generation.running}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 h-7 rounded-lg border border-subtle bg-surface hover:bg-canvas px-2.5 text-[11px] font-mono font-medium text-text-primary transition disabled:opacity-50"
                >
                  {generation.running ? (
                    <Loader2 className="size-3 animate-spin" />
                  ) : (
                    <Sparkles className="size-3" />
                  )}
                  <span>
                    {generation.running ? 'Drafting…' : 'AI Breakdown from Scene'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleCopyStoryboard}
                  className="inline-flex items-center justify-center gap-1 h-7 rounded-lg border border-subtle bg-surface hover:bg-canvas px-2.5 text-[11px] font-mono text-text-muted hover:text-text-primary transition shrink-0"
                  title="Copy Shotlist"
                >
                  {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
              </div>

              {(generation.running || generation.error) && (
                <GenerationFeedback {...generation} onStop={generation.stop} />
              )}
            </div>

            {/* Visual strip across the deck: frame first, then reference, then placeholder */}
            {panels.length > 1 && (
              <div className="rounded-xl border border-subtle bg-card p-2">
                <div className="flex gap-1.5 overflow-x-auto custom-scrollbar pb-0.5">
                  {panels.map((panel, index) => {
                    const thumbnailSrc = resolveMediaPreviewSrc(
                      project.id,
                      panel.frame?.mediaUrl ?? panel.reference,
                    );
                    return (
                      <div
                        key={`strip-${panel.id}`}
                        className="relative w-20 shrink-0 overflow-hidden rounded border border-subtle bg-canvas"
                        style={{ aspectRatio: '16 / 9' }}
                        title={panel.label || `Panel ${index + 1}`}
                      >
                        {thumbnailSrc ? (
                          <img
                            src={thumbnailSrc}
                            alt={panel.label || `Panel ${index + 1}`}
                            className="size-full object-cover"
                            onError={(event) => {
                              (event.target as HTMLElement).style.visibility = 'hidden';
                            }}
                          />
                        ) : (
                          <div className="flex size-full items-center justify-center text-[9px] font-mono text-text-muted">
                            {index + 1}
                          </div>
                        )}
                        <span className="absolute bottom-0 right-0 bg-black/70 px-1 text-[8px] font-mono text-white tabular-nums">
                          {(panel.duration ?? 4).toFixed(1)}s
                        </span>
                        {panel.frame && frameIsOutdated(panel) && (
                          <span className="absolute left-0 top-0 bg-amber-400 px-1 text-[8px] font-mono font-semibold text-black">
                            STALE
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Panels Sequence */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className={fieldLabelClass}>Panels Sequence ({panels.length})</span>
                <button
                  type="button"
                  onClick={addPanel}
                  className="inline-flex items-center gap-1 text-[10px] font-mono text-text-muted hover:text-text-primary transition"
                >
                  <Plus className="size-3" />
                  <span>Add Panel</span>
                </button>
              </div>

              {panels.map((panel, idx) => {
                const linkedShot =
                  panel.linkedShotId && project.nodes[panel.linkedShotId]
                    ? project.nodes[panel.linkedShotId]
                    : undefined;
                const frameSrc = resolveMediaPreviewSrc(
                  project.id,
                  panel.frame?.mediaUrl ?? panel.reference,
                );
                const panelJob = panelJobs[panel.id];
                const panelGenerating =
                  panelJob?.status === 'queued' || panelJob?.status === 'running';
                const frameIsStale = frameIsOutdated(panel);
                const panelFrameRatio = panel.frame?.aspectRatio ?? aspectRatio;

                return (
                  <div
                    key={panel.id}
                    className="rounded-xl border border-subtle bg-card p-3 space-y-2.5"
                  >
                    {/* Panel Header */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0 flex-1">
                        <span className="rounded bg-canvas px-1.5 py-0.5 font-mono text-[9px] font-bold text-text-primary border border-subtle shrink-0">
                          #{idx + 1}
                        </span>
                        <input
                          type="text"
                          value={panel.label ?? `Panel ${String(idx + 1).padStart(2, '0')}`}
                          onChange={(e) => patchPanel(panel.id, { label: e.target.value })}
                          className="min-w-0 flex-1 font-medium text-xs text-text-primary bg-transparent focus:outline-none focus:border-b focus:border-text-primary truncate"
                          placeholder={`Panel ${String(idx + 1).padStart(2, '0')}`}
                        />
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <div className="flex items-center gap-0.5 font-mono text-[10px] text-text-muted bg-canvas px-1.5 py-0.5 rounded border border-subtle">
                          <input
                            type="number"
                            step="0.5"
                            min="0.5"
                            max="300"
                            value={panel.duration ?? 4.0}
                            onChange={(e) =>
                              patchPanel(panel.id, {
                                duration: Math.max(0.5, parseFloat(e.target.value) || 1.0),
                              })
                            }
                            className="w-8 bg-transparent text-right text-text-primary font-semibold focus:outline-none tabular-nums"
                          />
                          <span>s</span>
                        </div>

                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => movePanel(idx, -1)}
                          className="p-1 rounded text-text-muted hover:text-text-primary hover:bg-canvas disabled:opacity-25"
                          title="Move earlier"
                        >
                          <ChevronUp className="size-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === panels.length - 1}
                          onClick={() => movePanel(idx, 1)}
                          className="p-1 rounded text-text-muted hover:text-text-primary hover:bg-canvas disabled:opacity-25"
                          title="Move later"
                        >
                          <ChevronDown className="size-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => duplicatePanel(idx)}
                          className="p-1 rounded text-text-muted hover:text-text-primary hover:bg-canvas"
                          title="Duplicate panel"
                        >
                          <Copy className="size-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removePanel(panel.id)}
                          className="p-1 rounded text-text-muted hover:text-red-400 hover:bg-red-500/10"
                          title="Delete panel"
                        >
                          <Trash2 className="size-3" />
                        </button>
                      </div>
                    </div>

                    {/* Visual-first frame canvas (output), separate from the reference input */}
                    <div className="overflow-hidden rounded-lg border border-subtle bg-black">
                      <div
                        className="relative w-full max-h-[240px]"
                        style={{ aspectRatio: frameAspectCss(panelFrameRatio) }}
                      >
                        {frameSrc ? (
                          <img
                            src={frameSrc}
                            alt={panel.label || `Panel ${idx + 1}`}
                            className="absolute inset-0 size-full object-contain"
                            onError={(e) => {
                              (e.target as HTMLElement).style.visibility = 'hidden';
                            }}
                          />
                        ) : (
                          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-text-muted">
                            <ImageIcon className="size-5" />
                            <span className="text-[10px] font-mono">No frame yet</span>
                          </div>
                        )}

                        <div className="absolute left-1.5 top-1.5 flex items-center gap-1">
                          {panel.frame ? (
                            <span
                              className={cn(
                                'rounded px-1.5 py-0.5 text-[9px] font-mono font-semibold',
                                frameIsStale
                                  ? 'bg-amber-400 text-black'
                                  : 'bg-emerald-400 text-black',
                              )}
                            >
                              {frameIsStale ? 'STALE' : 'FRAME'}
                            </span>
                          ) : panel.reference ? (
                            <span className="rounded bg-blue-500/90 px-1.5 py-0.5 text-[9px] font-mono font-semibold text-white">
                              REFERENCE
                            </span>
                          ) : null}
                        </div>

                        {panelGenerating && (
                          <div className="absolute inset-0 flex items-center justify-center bg-black/60">
                            <span className="inline-flex items-center gap-1.5 rounded-md bg-surface/95 px-2 py-1 text-[10px] font-mono text-text-primary">
                              <Loader2 className="size-3 animate-spin" />
                              {panelJob?.status === 'queued' ? 'Queued…' : 'Generating…'}
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 border-t border-subtle bg-card/70 p-1.5">
                        <button
                          type="button"
                          onClick={() => void handleGenerateFrame(panel)}
                          disabled={panelGenerating || batchRunning || workflowMissing}
                          className="inline-flex items-center gap-1 h-7 rounded-lg border border-subtle bg-surface hover:bg-canvas px-2 text-[10px] font-mono font-medium text-text-primary transition disabled:opacity-40 disabled:pointer-events-none"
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
                              ? 'Generating…'
                              : panel.frame
                                ? 'Regenerate'
                                : 'Generate Frame'}
                          </span>
                        </button>

                        <label className="inline-flex cursor-pointer items-center gap-1 h-7 rounded-lg border border-subtle bg-surface hover:bg-canvas px-2 text-[10px] font-mono text-text-muted hover:text-text-primary transition">
                          <Upload className="size-3" />
                          <span>Upload</span>
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            className="hidden"
                            onChange={(event) => handleFrameFile(panel, event)}
                          />
                        </label>

                        {(panel.frameTakes?.length ?? 0) > 1 && (
                          <select
                            value={panel.frame?.id ?? ''}
                            onChange={(event) => {
                              const take = panel.frameTakes?.find(
                                (item) => item.id === event.target.value,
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
                            }}
                            title="Select take"
                            className="ml-auto h-7 rounded-lg border border-subtle bg-canvas px-1 text-[10px] font-mono text-text-primary focus:border-text-primary focus:outline-none"
                          >
                            {panel.frameTakes!.map((take, takeIndex) => (
                              <option key={take.id} value={take.id}>
                                Take {takeIndex + 1}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>

                      {(panel.frameError || panelJob?.error) && (
                        <div className="flex items-start gap-1 border-t border-subtle px-2 py-1 text-[10px] text-red-400">
                          <AlertTriangle className="mt-0.5 size-3 shrink-0" />
                          <span className="min-w-0 break-words">
                            {panel.frameError || panelJob?.error}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Structured Camera Row */}
                    <div className="grid grid-cols-3 gap-1.5">
                      <div>
                        <label className="text-[9px] font-mono text-text-muted block mb-0.5">
                          Framing
                        </label>
                        <select
                          value={panel.shotSize ?? 'WS'}
                          onChange={(e) => patchPanel(panel.id, { shotSize: e.target.value })}
                          className="w-full h-7 rounded-lg border border-subtle bg-canvas px-1.5 text-[11px] font-mono text-text-primary focus:border-text-primary focus:outline-none"
                        >
                          {SHOT_SIZES.map((sz) => (
                            <option key={sz} value={sz}>
                              {sz}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="text-[9px] font-mono text-text-muted block mb-0.5">
                          Lens
                        </label>
                        <input
                          type="text"
                          list={`lens-opts-${panel.id}`}
                          value={panel.lens ?? ''}
                          onChange={(e) => patchPanel(panel.id, { lens: e.target.value })}
                          placeholder="35mm"
                          className="w-full h-7 rounded-lg border border-subtle bg-canvas px-2 text-[11px] font-mono text-text-primary focus:border-text-primary focus:outline-none"
                        />
                        <datalist id={`lens-opts-${panel.id}`}>
                          {LENS_OPTIONS.map((opt) => (
                            <option key={opt} value={opt} />
                          ))}
                        </datalist>
                      </div>

                      <div>
                        <label className="text-[9px] font-mono text-text-muted block mb-0.5">
                          Movement
                        </label>
                        <input
                          type="text"
                          list={`move-opts-${panel.id}`}
                          value={panel.movement ?? ''}
                          onChange={(e) => patchPanel(panel.id, { movement: e.target.value })}
                          placeholder="Static"
                          className="w-full h-7 rounded-lg border border-subtle bg-canvas px-2 text-[11px] font-mono text-text-primary focus:border-text-primary focus:outline-none"
                        />
                        <datalist id={`move-opts-${panel.id}`}>
                          {MOVEMENT_OPTIONS.map((opt) => (
                            <option key={opt} value={opt} />
                          ))}
                        </datalist>
                      </div>
                    </div>

                    {/* Visual Beat */}
                    <div>
                      <label className="text-[9px] font-mono text-text-muted block mb-0.5">
                        Visual Beat & Action
                      </label>
                      <textarea
                        value={panel.beat}
                        onChange={(e) => patchPanel(panel.id, { beat: e.target.value })}
                        rows={2}
                        className={cn(inputClass, 'resize-none')}
                        placeholder="Describe subject action, staging, and key visual beat…"
                      />
                    </div>

                    {/* Dialogue / Audio Cue + Transition + Eyeline */}
                    <div className="grid grid-cols-12 gap-1.5">
                      <div className="col-span-6">
                        <label className="text-[9px] font-mono text-text-muted block mb-0.5">
                          Dialogue / Audio Cue
                        </label>
                        <input
                          type="text"
                          value={panel.dialogueCue ?? ''}
                          onChange={(e) => patchPanel(panel.id, { dialogueCue: e.target.value })}
                          placeholder="Spoken line or SFX…"
                          className="w-full h-7 rounded-lg border border-subtle bg-canvas px-2 text-[11px] text-text-primary placeholder:text-text-muted focus:border-text-primary focus:outline-none"
                        />
                      </div>
                      <div className="col-span-3">
                        <label className="text-[9px] font-mono text-text-muted block mb-0.5">
                          Cut
                        </label>
                        <select
                          value={panel.transition ?? 'Cut'}
                          onChange={(e) => patchPanel(panel.id, { transition: e.target.value })}
                          className="w-full h-7 rounded-lg border border-subtle bg-canvas px-1 text-[10px] font-mono text-text-primary focus:border-text-primary focus:outline-none"
                        >
                          {PANEL_TRANSITIONS.map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="col-span-3">
                        <label className="text-[9px] font-mono text-text-muted block mb-0.5">
                          Eyeline
                        </label>
                        <input
                          type="text"
                          list={`eye-opts-${panel.id}`}
                          value={panel.eyeline ?? ''}
                          onChange={(e) => patchPanel(panel.id, { eyeline: e.target.value })}
                          placeholder="L -> R"
                          className="w-full h-7 rounded-lg border border-subtle bg-canvas px-1.5 text-[10px] font-mono text-text-primary focus:border-text-primary focus:outline-none"
                        />
                        <datalist id={`eye-opts-${panel.id}`}>
                          {EYELINE_OPTIONS.map((opt) => (
                            <option key={opt} value={opt} />
                          ))}
                        </datalist>
                      </div>
                    </div>

                    {/* Reference image = conditioning input, never the generated output */}
                    <div className="space-y-1.5">
                      <label className="text-[9px] font-mono text-text-muted flex items-center gap-1">
                        <ImageIcon className="size-2.5" />
                        <span>Reference Image</span>
                        <span className="text-[9px] text-text-muted opacity-70">(input)</span>
                      </label>
                      <div className="flex items-center gap-1.5">
                        {imageAssetVariants.length > 0 && (
                          <select
                            value={
                              imageAssetVariants.find((v) => v.url === panel.reference)?.id ?? ''
                            }
                            onChange={(event) => {
                              const variant = imageAssetVariants.find(
                                (item) => item.id === event.target.value,
                              );
                              if (!variant) {
                                patchPanel(panel.id, {
                                  reference: undefined,
                                  referenceAssetId: undefined,
                                  referenceVariantId: undefined,
                                });
                                return;
                              }
                              const [assetId, variantId] = variant.id.split(':');
                              patchPanel(panel.id, {
                                reference: variant.url,
                                referenceAssetId: assetId,
                                referenceVariantId: variantId,
                              });
                            }}
                            className="w-32 shrink-0 h-7 rounded-lg border border-subtle bg-canvas px-1.5 text-[10px] font-mono text-text-primary focus:border-text-primary focus:outline-none"
                          >
                            <option value="">Pick asset…</option>
                            {imageAssetVariants.map((v) => (
                              <option key={v.id} value={v.id}>
                                {v.label}
                              </option>
                            ))}
                          </select>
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
                          className="flex-1 min-w-0 h-7 rounded-lg border border-subtle bg-canvas px-2 text-[11px] text-text-primary placeholder:text-text-muted focus:border-text-primary focus:outline-none truncate"
                        />
                      </div>

                      {castAssets.length > 0 && (
                        <div className="pt-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[9px] font-mono text-text-muted">
                              Subjects in frame
                            </span>
                            <span className="text-[9px] font-mono text-text-muted opacity-70">
                              {panel.subjectAssetIds?.length
                                ? `${panel.subjectAssetIds.length} cast`
                                : 'All inherited'}
                            </span>
                          </div>
                          <div className="mt-1 flex flex-wrap gap-1">
                            {castAssets.slice(0, 10).map((entry) => {
                              const selected = panel.subjectAssetIds?.includes(entry.asset.id);
                              return (
                                <button
                                  key={entry.asset.id}
                                  type="button"
                                  onClick={() => togglePanelSubject(panel, entry.asset.id)}
                                  className={cn(
                                    'px-1.5 py-0.5 rounded border text-[10px] font-mono transition',
                                    selected
                                      ? 'border-text-primary bg-text-primary text-surface'
                                      : 'border-subtle bg-card text-text-muted hover:text-text-primary',
                                  )}
                                  title={entry.asset.coreDescription || entry.asset.name}
                                >
                                  {entry.asset.name}
                                </button>
                              );
                            })}
                            {panel.subjectAssetIds && panel.subjectAssetIds.length > 0 && (
                              <button
                                type="button"
                                onClick={() => patchPanel(panel.id, { subjectAssetIds: undefined })}
                                className="px-1.5 py-0.5 rounded border border-dashed border-subtle text-[10px] font-mono text-text-muted hover:text-text-primary transition"
                              >
                                All
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Notes & Shot Link Footer */}
                    <div className="flex items-end gap-2">
                      <div className="flex-1 min-w-0">
                        <label className="text-[9px] font-mono text-text-muted block mb-0.5">
                          Director / Lighting Notes
                        </label>
                        <input
                          type="text"
                          value={panel.notes ?? ''}
                          onChange={(e) => patchPanel(panel.id, { notes: e.target.value })}
                          placeholder="Lighting, depth of field, continuity…"
                          className="w-full h-7 rounded-lg border border-subtle bg-canvas px-2 text-[11px] text-text-primary placeholder:text-text-muted focus:border-text-primary focus:outline-none"
                        />
                      </div>

                      <button
                        type="button"
                        disabled={spawningPanelId === panel.id}
                        onClick={() => void handleCreateShotFromPanel(panel, idx)}
                        className={cn(
                          'h-7 px-2.5 rounded-lg border text-[10px] font-mono inline-flex items-center gap-1 shrink-0 transition disabled:opacity-50',
                          linkedShot
                            ? 'border-subtle bg-canvas text-text-primary hover:bg-surface'
                            : 'border-subtle bg-surface text-text-primary hover:bg-canvas',
                        )}
                        title={linkedShot ? `Open ${linkedShot.title}` : 'Create Shot from this panel'}
                      >
                        {spawningPanelId === panel.id ? (
                          <Loader2 className="size-3 animate-spin" />
                        ) : linkedShot ? (
                          <ExternalLink className="size-3" />
                        ) : (
                          <Camera className="size-3" />
                        )}
                        <span>{linkedShot ? 'Open Shot' : '+ Shot'}</span>
                      </button>
                    </div>
                  </div>
                );
              })}

              {onAutoAddNextStage && (
                <div className="pt-1 flex items-center justify-end">
                  <button
                    type="button"
                    onClick={() => onAutoAddNextStage(node.id, 'shot')}
                    className="inline-flex items-center gap-1.5 h-7 rounded-lg border border-subtle bg-card hover:bg-surface px-2.5 text-[11px] font-mono text-text-primary transition"
                    title="Add blank downstream Shot node"
                  >
                    <span>+ Blank Shot</span>
                    <ArrowRight className="size-3" />
                  </button>
                </div>
              )}
            </div>
          </>
        )}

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

      {/* Refine Bar */}
      {activeTab === 'panels' && panels.length > 0 && (
        <div className="shrink-0 px-4 py-2 border-t border-subtle bg-surface">
          <RefineBar
            mode="refine"
            prompt={refinePrompt}
            onPromptChange={setRefinePrompt}
            placeholder="Refine panels, framing, pacing, or cuts…"
            onSubmit={() => void runPlanner(refinePrompt)}
            running={generation.running}
            disabled={!refinePrompt.trim()}
            submitLabel="Refine"
            runningLabel={generation.elapsedSec > 0 ? `${generation.elapsedSec}s…` : 'Refining…'}
          />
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
            disabled={!isDirty || isSaving || batchRunning || singleJobsRunning}
            onClick={() => void persistStoryboard()}
            className="h-7 px-2.5 rounded-lg bg-text-primary hover:opacity-90 text-surface text-[11px] font-mono font-medium inline-flex items-center gap-1 transition disabled:opacity-40 disabled:pointer-events-none"
          >
            {isSaving ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" />}
            <span>{isSaving ? 'Applying…' : 'Apply'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
