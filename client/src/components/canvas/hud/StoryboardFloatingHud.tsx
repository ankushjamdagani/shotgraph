import { useMemo, useState } from 'react';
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
  type StoryboardPanel,
} from '../../../../../server/src/domain/storyboard';
import type { FilmProject, NodeDirection, VersionNode } from '../../../types';
import { apiFetch } from '../../../services/api';
import { toast } from '../../../services/toastService';
import { useSkillGeneration } from '../../../services/useSkillGeneration';
import { useHudDraft } from '../graph/HudDraftContext';
import { GenerationFeedback } from '../../ui/generation-feedback';
import { cn } from '../../ui/cn';
import { RefineBar } from './RefineBar';
import { NodeAssetsTab } from '../../assets/NodeAssetsTab';
import {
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
  Sparkles,
  Trash2,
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
  if (panel.linkedShotId?.trim()) next.linkedShotId = panel.linkedShotId.trim();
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

  const isDirty = isPanelsDirty || isDirectionDirty;

  const persistStoryboard = async (
    nextPanels: StoryboardPanel[] = panels,
    nextAspectRatio: string = aspectRatio,
  ): Promise<boolean> => {
    setIsSaving(true);
    try {
      const cleanedDir = cleanDirection(directionDraft, guardsDraft);
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          storyboardPanels: nextPanels.map(normalizePanelPayload),
          direction: cleanedDir,
          artifacts: {
            ...node.artifacts,
            metadata: {
              ...(node.artifacts?.metadata || {}),
              aspectRatio: canonicalAspectRatio(nextAspectRatio) ?? nextAspectRatio,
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
    setPanels(initialPanels);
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
      setPanels(
        nextPanels.map((p, idx) => ({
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
          linkedShotId: p.linkedShotId,
        })),
      );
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
          artifacts: panel.reference?.trim()
            ? { metadata: { storyboardPanelId: panel.id, referenceUrl: panel.reference.trim() } }
            : { metadata: { storyboardPanelId: panel.id } },
        }),
      });
      const result = await response.json();
      if (!response.ok || !result.node) {
        toast.error(result.error || 'Failed to create Shot from panel');
        return;
      }
      const nextPanels = panels.map((p) =>
        p.id === panel.id ? { ...p, linkedShotId: result.node.id } : p,
      );
      setPanels(nextPanels);
      if (result.project) {
        onUpdateProject(result.project);
      }
      await persistStoryboard(nextPanels, aspectRatio);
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
                const previewSrc = resolveMediaPreviewSrc(project.id, panel.reference);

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

                    {/* Reference Frame Picker + Preview */}
                    <div className="space-y-1.5">
                      <label className="text-[9px] font-mono text-text-muted flex items-center gap-1">
                        <ImageIcon className="size-2.5" />
                        <span>Reference Frame</span>
                      </label>
                      <div className="flex items-center gap-1.5">
                        {imageAssetVariants.length > 0 && (
                          <select
                            value={
                              imageAssetVariants.some((v) => v.url === panel.reference)
                                ? panel.reference
                                : ''
                            }
                            onChange={(e) => {
                              if (e.target.value) patchPanel(panel.id, { reference: e.target.value });
                            }}
                            className="w-32 shrink-0 h-7 rounded-lg border border-subtle bg-canvas px-1.5 text-[10px] font-mono text-text-primary focus:border-text-primary focus:outline-none"
                          >
                            <option value="">Pick asset…</option>
                            {imageAssetVariants.map((v) => (
                              <option key={v.id} value={v.url}>
                                {v.label}
                              </option>
                            ))}
                          </select>
                        )}
                        <input
                          type="text"
                          value={panel.reference ?? ''}
                          onChange={(e) => patchPanel(panel.id, { reference: e.target.value })}
                          placeholder="Asset path or https://…"
                          className="flex-1 min-w-0 h-7 rounded-lg border border-subtle bg-canvas px-2 text-[11px] text-text-primary placeholder:text-text-muted focus:border-text-primary focus:outline-none truncate"
                        />
                      </div>
                      {previewSrc && (
                        <div className="overflow-hidden rounded-lg border border-subtle bg-canvas h-24">
                          <img
                            src={previewSrc}
                            alt={panel.label || `Panel ${idx + 1}`}
                            className="size-full object-cover"
                            onError={(e) => {
                              (e.target as HTMLElement).style.display = 'none';
                            }}
                          />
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
            disabled={!isDirty || isSaving}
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
