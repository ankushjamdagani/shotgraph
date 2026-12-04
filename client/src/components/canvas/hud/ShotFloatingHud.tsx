import { TakeFloatingHud } from './TakeFloatingHud';
import { ComfyGenerationPanel } from './ComfyGenerationPanel';
import { planningSubject } from '../../../../../server/src/domain/planningSubject';
import { usePromptReferences } from './usePromptReferences';
import { ShotAssetPreflight } from '../../assets/ShotAssetPreflight';
import { NodeAssetsTab } from '../../assets/NodeAssetsTab';
import { canonicalAspectRatio, effectiveShotAspectRatio } from '../../../../../server/src/domain/aspectRatio';
import {
  resolveCreativePlan,
  buildPlatformPromptsFromPlan,
  type CreativePlanInput,
  type HazeLevel,
  type ShotType,
} from '../../../../../server/src/domain/creativePlan';
import { enrichPromptWithCreativeSkills } from '../../../../../server/src/skills/external/creativeSuite';
import type {
  CharacterContinuityState,
  ContinuityCheckStatus,
  ShotContinuitySnapshot,
} from '../../../../../server/src/domain/continuity';

type CreativePlatform = NonNullable<CreativePlanInput['targetPlatform']>;
import { useEffect, useMemo, useState } from 'react';
import { useHudDraft } from '../graph/HudDraftContext';
import { apiFetch } from '../../../services/api';
import type { FilmProject, VersionNode } from '../../../types';
import { toast } from '../../../services/toastService';
import {
  Camera,
  X,
  Copy,
  Check,
  Sparkles,
  Sliders,
  Film,
  Eye,
  Aperture,
  Compass,
  RotateCw,
  MoveRight,
  MoveLeft,
  ChevronUp,
  Lock,
  Activity,
  Zap,
  Loader2,
  Clock,
  Layers,
  ShieldCheck,
  Plus,
  Trash2,
} from 'lucide-react';

function canonicalOverrides(value: Record<string, any>) {
  const ratio = canonicalAspectRatio(value.aspectRatio);
  return { ...value, ...(ratio ? { aspectRatio: ratio } : {}) };
}

const DEFAULT_CREATIVE_SKILLS = ['video-director', 'take-one', 'rossark-motion'];

const DEFAULT_CONTINUITY_CHECKS: ShotContinuitySnapshot['checks'] = {
  eyelineMatch: 'unreviewed',
  actionMatch: 'unreviewed',
  wardrobePropMatch: 'unreviewed',
  geographyMatch: 'unreviewed',
  audioPerspectiveMatch: 'unreviewed',
};

const CONTINUITY_CHECK_FIELDS: Array<{
  key: keyof ShotContinuitySnapshot['checks'];
  label: string;
}> = [
  { key: 'eyelineMatch', label: 'Eyeline Match' },
  { key: 'actionMatch', label: 'Action Match' },
  { key: 'wardrobePropMatch', label: 'Wardrobe & Props' },
  { key: 'geographyMatch', label: '180° Geography' },
  { key: 'audioPerspectiveMatch', label: 'Audio Perspective' },
];

function cleanOptionalText(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function buildContinuitySnapshot(
  shotId: string,
  sceneId: string | undefined,
  draft: Partial<ShotContinuitySnapshot>,
): ShotContinuitySnapshot {
  const characterStates: CharacterContinuityState[] = (draft.characterStates ?? [])
    .filter((ch) => ch.characterName?.trim())
    .map((ch) => ({
      ...(ch.assetId ? { assetId: ch.assetId } : {}),
      characterName: ch.characterName.trim(),
      ...(cleanOptionalText(ch.costumeVariantId) ? { costumeVariantId: cleanOptionalText(ch.costumeVariantId) } : {}),
      ...(cleanOptionalText(ch.costumeNote) ? { costumeNote: cleanOptionalText(ch.costumeNote) } : {}),
      handedness: ch.handedness ?? 'unspecified',
      propsHeld: (ch.propsHeld ?? []).map((p) => p.trim()).filter(Boolean),
      ...(cleanOptionalText(ch.emotionalState) ? { emotionalState: cleanOptionalText(ch.emotionalState) } : {}),
      ...(cleanOptionalText(ch.physicalState) ? { physicalState: cleanOptionalText(ch.physicalState) } : {}),
    }));

  return {
    shotId,
    ...(sceneId ? { sceneId } : {}),
    ...(cleanOptionalText(draft.storyTime) ? { storyTime: cleanOptionalText(draft.storyTime) } : {}),
    screenDirection: draft.screenDirection ?? 'unspecified',
    ...(cleanOptionalText(draft.axis180Line) ? { axis180Line: cleanOptionalText(draft.axis180Line) } : {}),
    ...(cleanOptionalText(draft.cameraSide) ? { cameraSide: cleanOptionalText(draft.cameraSide) } : {}),
    ...(cleanOptionalText(draft.eyelineTarget) ? { eyelineTarget: cleanOptionalText(draft.eyelineTarget) } : {}),
    ...(cleanOptionalText(draft.lightingCondition) ? { lightingCondition: cleanOptionalText(draft.lightingCondition) } : {}),
    ...(cleanOptionalText(draft.weatherTime) ? { weatherTime: cleanOptionalText(draft.weatherTime) } : {}),
    practicalsOn: (draft.practicalsOn ?? []).map((p) => p.trim()).filter(Boolean),
    characterStates,
    checks: {
      ...DEFAULT_CONTINUITY_CHECKS,
      ...(draft.checks ?? {}),
    },
    ...(cleanOptionalText(draft.notes) ? { notes: cleanOptionalText(draft.notes) } : {}),
    ...(cleanOptionalText(draft.intentionalDiscontinuity)
      ? { intentionalDiscontinuity: cleanOptionalText(draft.intentionalDiscontinuity) }
      : {}),
    ...(cleanOptionalText(draft.approvedBy) ? { approvedBy: cleanOptionalText(draft.approvedBy) } : {}),
    ...(cleanOptionalText(draft.approvedAt) ? { approvedAt: cleanOptionalText(draft.approvedAt) } : {}),
  };
}

function hasContinuityData(draft: Partial<ShotContinuitySnapshot>): boolean {
  const checksChanged = Object.entries(draft.checks ?? {}).some(([, status]) => status && status !== 'unreviewed');
  return Boolean(
    draft.shotId ||
      (draft.screenDirection && draft.screenDirection !== 'unspecified') ||
      draft.eyelineTarget?.trim() ||
      draft.storyTime?.trim() ||
      draft.axis180Line?.trim() ||
      draft.cameraSide?.trim() ||
      draft.lightingCondition?.trim() ||
      draft.weatherTime?.trim() ||
      (draft.practicalsOn ?? []).some((p) => p.trim()) ||
      (draft.characterStates ?? []).some((ch) => ch.characterName?.trim()) ||
      checksChanged ||
      draft.notes?.trim() ||
      draft.intentionalDiscontinuity?.trim() ||
      draft.approvedBy?.trim(),
  );
}

export interface ShotFloatingHudProps {
  node: VersionNode;
  project: FilmProject;
  onUpdateProject: (updated: FilmProject) => void;
  onClose: () => void;
  focusTakeId?: string;
  onApplyTake?: (node: VersionNode, placementId?: string, shorten?: boolean) => Promise<void>;
  onMediaDrop?: (nodeId: string, file: File) => void;
  onOpenAsset?: (assetId: string) => void;
}

export function ShotFloatingHud({
  node,
  project,
  onUpdateProject,
  onClose,
  onApplyTake,
  focusTakeId,
  onMediaDrop,
  onOpenAsset,
}: ShotFloatingHudProps) {
  const [tab, setTab] = useState<'optics' | 'prompt' | 'direction' | 'continuity' | 'assets' | 'takes'>(focusTakeId ? 'takes' : 'optics');
  const [takeId, setTakeId] = useState<string | undefined>(focusTakeId);
  useEffect(() => {
    if (focusTakeId) {
      setTakeId(focusTakeId);
      setTab('takes');
      setShowArchived(true);
    }
  }, [focusTakeId]);
  const [placementId, setPlacementId] = useState('');
  const [confirmShortening, setConfirmShortening] = useState(false);
  const cut = project.timelines?.[project.activeWorkingCutId ?? ''];
  const placements = cut?.sequence.filter(clip => clip.shotId === node.id) ?? [];
  const placement = placements.length === 1 ? placements[0] : placements.find(clip => clip.id === placementId);
  const [showArchived, setShowArchived] = useState(false);
  const [takeBusy, setTakeBusy] = useState(false);
  const takes = Object.values(project.nodes).filter(entry => entry.stage === 'footage' && entry.parentId === node.id);
  const currentTake = takes.find(entry => entry.id === takeId && (!entry.videoTakeArchived || showArchived));
  const duration = Number(currentTake?.artifacts.metadata?.durationSec);
  const usableFrames = placement && cut && Number.isFinite(duration)
    ? Math.floor((duration - placement.sourceStartSec) * cut.fps + 0.001) : placement?.frames ?? 0;
  const latestRehearsal = project.nodes[node.parentId ?? '']?.approvedRehearsal;
  const needsShortening = Boolean(placement && usableFrames < placement.frames);
  const updateTakes = async (operation: 'add' | 'prefer' | 'archive' | 'pull', id?: string) => {
    setTakeBusy(true);
    try {
      const root = `/api/projects/${project.id}/nodes`;
      const url = operation === 'add' ? root : operation === 'archive' ? `${root}/${id}/archive-video-take`
        : `${root}/${node.id}/${operation === 'pull' ? 'pull-rehearsal' : 'prefer-video-take'}`;
      const input = operation === 'add' ? { stage: 'footage', parentId: node.id, title: `Take ${takes.length + 1}` }
        : operation === 'archive' ? { archived: !currentTake?.videoTakeArchived }
        : operation === 'pull' ? { rehearsalId: id } : { takeId: id };
      const response = await apiFetch(url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not update the take.');
      onUpdateProject(result.project);
      if (operation === 'add') setTakeId(result.node.id);
      if (operation === 'pull') {
        const updated = result.project.nodes[node.id];
        setOverrides(canonicalOverrides(updated.shotContextOverrides ?? {}));
        setPlannedDuration(updated.plannedDurationSec);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not update the take.');
    } finally {
      setTakeBusy(false);
    }
  };
  const [platform, setPlatform] = useState<CreativePlatform>('runway');
  const [copied, setCopied] = useState(false);
  const [isEnriching, setIsEnriching] = useState(false);
  const [enrichedOverride, setEnrichedOverride] = useState<string | null>(null);

  const baselineDuration =
    node.plannedDurationSec ??
    project.scenes.find((scene) => scene.id === node.sceneId)?.targetDurationSec ??
    4.0;
  const [plannedDuration, setPlannedDuration] = useState<number>(baselineDuration);
  const [overrides, setOverrides] = useState<Record<string, any>>(
    canonicalOverrides((node.shotContextOverrides as Record<string, any>) ?? {}),
  );
  const [direction, setDirection] = useState<Record<string, string>>(
    (node.direction as Record<string, string>) ?? {},
  );
  const [continuitySnapshot, setContinuitySnapshot] = useState<Partial<ShotContinuitySnapshot>>(
    node.continuitySnapshot ?? {},
  );
  const [savingPlan, setSavingPlan] = useState(false);
  const [isSaved, setIsSaved] = useState(false);

  const activeSkills: string[] = Array.isArray(overrides.creativeSkills)
    ? overrides.creativeSkills
    : DEFAULT_CREATIVE_SKILLS;

  const lens = String(overrides.lensFocalLength || '35mm Cinematic Natural');
  const aperture = String(overrides.aperture || 'f/2.8');
  const cameraMove = String(overrides.cameraMovement || 'Static Locked-off');
  const shutter = String(overrides.shutterAngle || '180° Cinema Standard');
  const elevation = String(overrides.elevation || 'Eye Level');
  const shotType = String(overrides.shotType || 'medium_shot');
  const hazeAtmosphere = String(overrides.hazeAtmosphere || 'subtle');
  const aspectRatio = effectiveShotAspectRatio(overrides.aspectRatio, project.aspectRatio);
  const lightingStyle = String(overrides.lightingStyle || project.styleTokens?.lightingMood || 'Warm Morning Rim');

  const dirty =
    plannedDuration !== baselineDuration ||
    JSON.stringify(overrides) !== JSON.stringify(canonicalOverrides(node.shotContextOverrides ?? {})) ||
    JSON.stringify(direction) !== JSON.stringify(node.direction ?? {}) ||
    JSON.stringify(continuitySnapshot) !== JSON.stringify(node.continuitySnapshot ?? {});

  const handleUpdateOverride = (field: string, value: any) => {
    setOverrides((prev) => ({ ...prev, [field]: value }));
  };

  const handleUpdateDirection = (field: string, value: string) => {
    setDirection((prev) => ({ ...prev, [field]: value }));
  };

  const setActiveSkills = (updater: string[] | ((prev: string[]) => string[])) => {
    setOverrides((prev) => {
      const current = Array.isArray(prev.creativeSkills) ? prev.creativeSkills : DEFAULT_CREATIVE_SKILLS;
      const next = typeof updater === 'function' ? updater(current) : updater;
      return { ...prev, creativeSkills: next };
    });
  };

  const hasContinuityEdits = hasContinuityData(continuitySnapshot);

  const savePlan = async () => {
    if (!Number.isFinite(plannedDuration) || plannedDuration <= 0) return false;
    setSavingPlan(true);
    try {
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          plannedDurationSec: plannedDuration,
          shotContextOverrides: canonicalOverrides(overrides),
          direction: Object.fromEntries(
            Object.entries(direction).filter(([, val]) => val?.trim()),
          ),
          ...(hasContinuityEdits
            ? {
                continuitySnapshot: buildContinuitySnapshot(node.id, node.sceneId, continuitySnapshot),
              }
            : {}),
        }),
      });
      const result = await response.json();
      if (!response.ok) return false;
      onUpdateProject(result.project);
      setIsSaved(true);
      setTimeout(() => setIsSaved(false), 2000);
      return true;
    } finally {
      setSavingPlan(false);
    }
  };

  useHudDraft(dirty, savePlan, {
    signature: JSON.stringify({ plannedDuration, overrides, direction, continuitySnapshot }),
    valid: Number.isFinite(plannedDuration) && plannedDuration > 0,
  });

  const verified = usePromptReferences(project.id, node.id, project.revision);
  const subject = planningSubject(project, node);

  const resolvedPlan = useMemo(() => {
    const mergedDirection = { ...verified.direction, ...direction };
    const cleanContinuity = hasContinuityData(continuitySnapshot)
      ? buildContinuitySnapshot(node.id, node.sceneId, continuitySnapshot)
      : undefined;
    const plan = resolveCreativePlan({
      shotConcept: subject || 'Cinematic scene beat',
      targetPlatform: platform,
      aspectRatio: aspectRatio as any,
      durationSec: plannedDuration,
      fps: project.fps,
      shotType: shotType as ShotType,
      lensFocalLength: lens,
      aperture,
      shutterAngle: shutter,
      cameraElevation: elevation,
      cameraMovement: cameraMove,
      lightingStyle,
      hazeAtmosphere: hazeAtmosphere as HazeLevel,
      grainIntensity: project.styleTokens?.grainIntensity ?? project.styleOverrides?.grainIntensity,
      direction: mergedDirection,
      styleTokens: project.styleTokens,
      styleGuideMd: project.styleMarkdown,
      projectIntent: project.projectIntent,
      continuitySnapshot: cleanContinuity,
      referenceImageUrls: verified.references,
      creativeSkills: activeSkills,
    });
    const enrichment = enrichPromptWithCreativeSkills(plan.shotConcept, 'shot', activeSkills, {
      fps: plan.fps.value,
      aperture: plan.aperture.value,
      aspectRatio: plan.aspectRatio.value,
      cameraMovement: plan.cameraMovement.value,
      hazeAtmosphere: plan.hazeAtmosphere.value,
      allowRimLight: plan.allowRimLight,
      grainIntensity: plan.grainIntensity.value,
      styleGuideMd: project.styleMarkdown,
      projectMode: project.projectIntent?.mode,
    });
    plan.overriddenDirectives = enrichment.overriddenDirectives;
    const built = buildPlatformPromptsFromPlan(plan, enrichment.enrichedPrompt);
    return {
      plan,
      platforms: built.allPlatformPrompts,
      active: built.active,
    };
  }, [
    project,
    node.id,
    platform,
    aspectRatio,
    plannedDuration,
    shotType,
    lens,
    aperture,
    shutter,
    elevation,
    cameraMove,
    lightingStyle,
    hazeAtmosphere,
    direction,
    continuitySnapshot,
    subject,
    verified,
    activeSkills,
  ]);

  const activePlatformPrompt = resolvedPlan.platforms[platform] ?? resolvedPlan.active;
  const richSynthesizedPrompt = enrichedOverride || activePlatformPrompt.fullString;

  const handleCopyPrompt = async () => {
    if (!subject) { toast.warning('Add a Shot description or connect narrative context first.'); return; }
    navigator.clipboard.writeText(richSynthesizedPrompt);
    setCopied(true);
    toast.success(`Prompt copied for ${platform.toUpperCase()}!`);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleEnrichPrompt = async () => {
    if (!subject) { toast.warning('Add a Shot description or connect narrative context first.'); return; }
    setIsEnriching(true);
    try {
      const res = await apiFetch('/api/skills/enrich-prompt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: resolvedPlan.plan.shotConcept,
          stage: 'shot',
          activeSkillIds: activeSkills,
          constraints: {
            fps: resolvedPlan.plan.fps.value,
            aperture: resolvedPlan.plan.aperture.value,
            aspectRatio: resolvedPlan.plan.aspectRatio.value,
            cameraMovement: resolvedPlan.plan.cameraMovement.value,
            hazeAtmosphere: resolvedPlan.plan.hazeAtmosphere.value,
            allowRimLight: resolvedPlan.plan.allowRimLight,
            grainIntensity: resolvedPlan.plan.grainIntensity.value,
            projectMode: resolvedPlan.plan.projectIntent?.mode,
          },
        }),
      });
      const data = await res.json();
      if (data.success && data.enrichedPrompt !== undefined) {
        const text = `${data.enrichedPrompt} — ${activePlatformPrompt.fullString}`;
        setEnrichedOverride(text);
        navigator.clipboard.writeText(activePlatformPrompt.fullString);
        setCopied(true);
        toast.success('Prompt synthesized with current constraints & copied!');
        setTimeout(() => setCopied(false), 2000);
      } else {
        handleCopyPrompt();
      }
    } catch {
      handleCopyPrompt();
    } finally {
      setIsEnriching(false);
    }
  };

  const cameraMotions = [
    { id: 'Slow Push-In Z-Axis', label: 'Push-In Z', icon: MoveRight },
    { id: 'Dynamic Pull-Out Z', label: 'Pull-Out Z', icon: MoveLeft },
    { id: 'Orbit 360 Parallax', label: 'Orbit 360', icon: RotateCw },
    { id: 'Truck Left Dolly', label: 'Truck Left', icon: MoveLeft },
    { id: 'Truck Right Dolly', label: 'Truck Right', icon: MoveRight },
    { id: 'Boom Crane Up', label: 'Crane Boom', icon: ChevronUp },
    { id: 'Static Locked-off', label: 'Static Lock', icon: Lock },
    { id: 'Handheld Kinetic', label: 'Handheld', icon: Activity },
  ];

  const lensPresets = [
    { id: '18mm Ultra-Wide', label: '18mm Ultra' },
    { id: '24mm Wide Establishing', label: '24mm Wide' },
    { id: '35mm Cinematic Natural', label: '35mm Prime' },
    { id: '50mm Portrait Crisp', label: '50mm Crisp' },
    { id: '85mm Telephoto', label: '85mm Tele' },
    { id: '135mm Compression', label: '135mm Tight' },
  ];

  const aperturePresets = ['f/1.4', 'f/1.8', 'f/2.8', 'f/4.0', 'f/8.0'];

  return (
    <div className="w-[420px] max-h-[85vh] min-h-0 flex flex-col rounded-2xl bg-zinc-950/95 border border-indigo-500/40 shadow-2xl backdrop-blur-xl text-zinc-100 z-30 select-none overflow-hidden animate-in fade-in zoom-in-95 duration-150 ring-1 ring-indigo-500/20">
      {/* Header */}
      <div className="shrink-0 px-4 py-3 border-b border-zinc-800/80 bg-indigo-500/10 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="p-1.5 rounded-lg bg-indigo-500/20 border border-indigo-400/30 text-indigo-300">
            <Camera className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-mono uppercase tracking-wider text-indigo-400 font-semibold">
                Stage 6 · Shot
              </span>
              <span className="text-[9px] px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 font-mono">
                {lens.split(' ')[0]} · {aperture}
              </span>
            </div>
            <h3 className="text-xs font-bold text-zinc-100 font-mono">Camera Director & Optics HUD</h3>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[10px] text-zinc-400 font-mono">
            {savingPlan ? 'Saving…' : isSaved ? '✓ Saved' : dirty ? 'Unsaved' : 'Saved'}
          </span>
          <button
            onClick={onClose}
            aria-label="Close HUD"
            title="Close HUD"
            className="p-1 rounded-lg text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/60 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="shrink-0 flex items-center border-b border-zinc-800/80 bg-zinc-900/40 px-3 py-1.5 gap-1">
        <button
          onClick={() => setTab('optics')}
          className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-mono transition ${
            tab === 'optics'
              ? 'bg-indigo-600 text-white shadow-sm font-semibold'
              : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/40'
          }`}
        >
          <Sliders className="w-3.5 h-3.5" />
          Optics & Rig
        </button>
        <button
          onClick={() => setTab('prompt')}
          className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-mono transition ${
            tab === 'prompt'
              ? 'bg-indigo-600 text-white shadow-sm font-semibold'
              : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/40'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" />
          Prompt & Skills
        </button>
        <button
          onClick={() => setTab('direction')}
          className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-mono transition ${
            tab === 'direction'
              ? 'bg-indigo-600 text-white shadow-sm font-semibold'
              : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/40'
          }`}
        >
          <Eye className="w-3.5 h-3.5" />
          Direction
        </button>
        <button
          onClick={() => setTab('continuity')}
          className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-mono transition ${
            tab === 'continuity'
              ? 'bg-indigo-600 text-white shadow-sm font-semibold'
              : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/40'
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5" />
          Continuity
        </button>
        <button
          onClick={() => setTab('assets')}
          className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-mono transition ${
            tab === 'assets'
              ? 'bg-indigo-600 text-white shadow-sm font-semibold'
              : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/40'
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          Assets
        </button>
      </div>

      {/* Scrollable Content Body */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4 text-xs font-mono custom-scrollbar">
        {tab === 'optics' && (
          <>
            {/* Planned Duration & Aspect Ratio Row */}
            <div className="grid grid-cols-2 gap-3 bg-zinc-900/60 p-3 rounded-xl border border-zinc-800/60">
              <div>
                <label className="text-[10px] text-zinc-400 uppercase tracking-wider block mb-1 flex items-center gap-1">
                  <Clock className="w-3 h-3 text-indigo-400" /> Planned Duration
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="0.5"
                    max="60"
                    step="0.5"
                    value={plannedDuration}
                    onChange={(e) => setPlannedDuration(parseFloat(e.target.value) || 1.0)}
                    className="w-20 px-2 py-1 bg-zinc-950 border border-zinc-700 rounded-lg text-xs font-mono text-zinc-100 focus:outline-none focus:border-indigo-400"
                  />
                  <span className="text-zinc-400 text-xs font-mono">seconds</span>
                </div>
              </div>

              <div>
                <label className="text-[10px] text-zinc-400 uppercase tracking-wider block mb-1 flex items-center gap-1">
                  <Film className="w-3 h-3 text-indigo-400" /> Aspect Ratio
                </label>
                <select
                  aria-label="Shot aspect ratio"
                  value={aspectRatio}
                  onChange={(e) => handleUpdateOverride('aspectRatio', e.target.value)}
                  className="w-full px-2 py-1 bg-zinc-950 border border-zinc-700 rounded-lg text-xs font-mono text-zinc-100 focus:outline-none focus:border-indigo-400"
                >
                  <option value="2.39:1">2.39:1 Anamorphic</option>
                  <option value="16:9">16:9 Widescreen</option>
                  <option value="9:16">9:16 Vertical Reel</option>
                  <option value="4:3">4:3 Academy</option>
                  <option value="1:1">1:1 Square</option>
                </select>
              </div>
            </div>

            {/* Camera Motion Trajectory */}
            <div>
              <label className="text-[10px] text-zinc-400 uppercase tracking-wider block mb-1.5 flex items-center justify-between">
                <span className="flex items-center gap-1">
                  <Compass className="w-3 h-3 text-indigo-400" /> Camera Motion Trajectory
                </span>
                <span className="text-[9px] text-indigo-300 font-mono">3D Vector</span>
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {cameraMotions.map((m) => {
                  const Icon = m.icon;
                  const isSelected = cameraMove === m.id;
                  return (
                    <button
                      key={m.id}
                      onClick={() => handleUpdateOverride('cameraMovement', m.id)}
                      className={`flex items-center gap-2 p-2 rounded-lg border text-left transition ${
                        isSelected
                          ? 'bg-indigo-950/80 border-indigo-500 text-indigo-200 font-semibold ring-1 ring-indigo-500/50 shadow-[0_0_12px_rgba(99,102,241,0.2)]'
                          : 'bg-zinc-900/60 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
                      }`}
                    >
                      <Icon
                        className={`w-3.5 h-3.5 shrink-0 ${isSelected ? 'text-indigo-400' : 'text-zinc-500'}`}
                      />
                      <span className="truncate text-xs">{m.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Lens Focal Length Presets */}
            <div>
              <label className="text-[10px] text-zinc-400 uppercase tracking-wider block mb-1.5 flex items-center justify-between">
                <span className="flex items-center gap-1">
                  <Aperture className="w-3 h-3 text-indigo-400" /> Lens Focal Length
                </span>
                <span className="text-[9px] text-indigo-300 font-mono">{lens}</span>
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {lensPresets.map((lp) => {
                  const isSelected = lens === lp.id;
                  return (
                    <button
                      key={lp.id}
                      onClick={() => handleUpdateOverride('lensFocalLength', lp.id)}
                      className={`py-1.5 px-2 rounded-lg border text-center transition ${
                        isSelected
                          ? 'bg-indigo-950/80 border-indigo-500 text-indigo-200 font-semibold ring-1 ring-indigo-500/50'
                          : 'bg-zinc-900/60 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {lp.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Aperture & Depth of Field */}
            <div>
              <label className="text-[10px] text-zinc-400 uppercase tracking-wider block mb-1.5 flex items-center justify-between">
                <span className="flex items-center gap-1">
                  <Sliders className="w-3 h-3 text-indigo-400" /> Aperture & Depth of Field
                </span>
                <span className="text-[9px] text-indigo-300 font-mono">DOF Control</span>
              </label>
              <div className="grid grid-cols-5 gap-1">
                {aperturePresets.map((ap) => {
                  const isSelected = aperture === ap;
                  return (
                    <button
                      key={ap}
                      onClick={() => handleUpdateOverride('aperture', ap)}
                      className={`py-1.5 rounded-lg border text-center transition ${
                        isSelected
                          ? 'bg-indigo-950/80 border-indigo-500 text-indigo-200 font-bold ring-1 ring-indigo-500/50'
                          : 'bg-zinc-900/60 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {ap}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Shutter Angle & Elevation Row */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[10px] text-zinc-400 uppercase tracking-wider block mb-1">
                  Shutter Angle
                </label>
                <select
                  value={shutter}
                  onChange={(e) => handleUpdateOverride('shutterAngle', e.target.value)}
                  className="w-full px-2 py-1.5 bg-zinc-900 border border-zinc-800 rounded-lg text-xs font-mono text-zinc-100 focus:outline-none focus:border-indigo-400"
                >
                  <option value="180° Cinema Standard">180° Standard</option>
                  <option value="90° Action Crisp">90° Action / Crisp</option>
                  <option value="45° Strobe Kinetic">45° Strobe Kinetic</option>
                  <option value="360° Dream Blur">360° Dream Blur</option>
                </select>
              </div>

              <div>
                <label className="text-[10px] text-zinc-400 uppercase tracking-wider block mb-1">
                  Camera Elevation
                </label>
                <select
                  value={elevation}
                  onChange={(e) => handleUpdateOverride('elevation', e.target.value)}
                  className="w-full px-2 py-1.5 bg-zinc-900 border border-zinc-800 rounded-lg text-xs font-mono text-zinc-100 focus:outline-none focus:border-indigo-400"
                >
                  <option value="Eye Level">Eye Level</option>
                  <option value="Low Angle Hero">Low Angle Hero</option>
                  <option value="High Angle Vulnerable">High Angle</option>
                  <option value="Dutch Tilt 15°">Dutch Tilt 15°</option>
                  <option value="Bird's Eye Overhead">Bird's Eye</option>
                  <option value="Worm's Eye Ground">Worm's Eye</option>
                </select>
              </div>
            </div>
            {/* Shot Framing, Atmosphere & Rim Light */}
            <div className="grid grid-cols-2 gap-3 pt-1">
              <div>
                <label className="text-[10px] text-zinc-400 uppercase tracking-wider block mb-1">
                  Shot Size / Framing
                </label>
                <select
                  aria-label="Shot framing"
                  value={shotType}
                  onChange={(e) => handleUpdateOverride('shotType', e.target.value)}
                  className="w-full px-2 py-1.5 bg-zinc-900 border border-zinc-800 rounded-lg text-xs font-mono text-zinc-100 focus:outline-none focus:border-indigo-400"
                >
                  <option value="extreme_wide">Extreme Wide (EWS)</option>
                  <option value="wide">Wide Establishing</option>
                  <option value="medium_wide">Medium Wide (Cowboy)</option>
                  <option value="medium_shot">Medium Shot (MS)</option>
                  <option value="close_up">Close-Up (CU)</option>
                  <option value="extreme_close_up">Extreme Close-Up (ECU)</option>
                  <option value="over_the_shoulder">Over-the-Shoulder (OTS)</option>
                  <option value="pov">POV</option>
                  <option value="insert">Insert / Detail</option>
                </select>
              </div>
              <div>
                <label className="text-[10px] text-zinc-400 uppercase tracking-wider block mb-1">
                  Atmosphere / Haze
                </label>
                <select
                  aria-label="Atmosphere haze"
                  value={hazeAtmosphere}
                  onChange={(e) => handleUpdateOverride('hazeAtmosphere', e.target.value)}
                  className="w-full px-2 py-1.5 bg-zinc-900 border border-zinc-800 rounded-lg text-xs font-mono text-zinc-100 focus:outline-none focus:border-indigo-400"
                >
                  <option value="none">None (Clear crisp air)</option>
                  <option value="subtle">Subtle daylight air</option>
                  <option value="volumetric">Volumetric beam light</option>
                  <option value="heavy">Heavy mist / fog</option>
                </select>
              </div>
            </div>
          </>
        )}

        {tab === 'prompt' && (
          <>
            {/* Target Platform Tabs */}
            <div>
              <label className="text-[10px] text-zinc-400 uppercase tracking-wider block mb-1.5">
                Target Render Platform
              </label>
              <div className="grid grid-cols-5 gap-1 bg-zinc-900/80 p-1 rounded-xl border border-zinc-800">
                {(['runway', 'kling', 'luma', 'comfyui', 'generic'] as const).map((p) => {
                  const isSelected = platform === p;
                  return (
                    <button
                      key={p}
                      onClick={() => setPlatform(p)}
                      className={`py-1 rounded-lg text-center font-mono uppercase text-[10px] transition ${
                        isSelected
                          ? 'bg-indigo-600 text-white font-bold shadow'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {p}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Creative Skills Auto-Injection */}
            <div>
              <label className="text-[10px] text-zinc-400 uppercase tracking-wider block mb-1.5 flex items-center justify-between">
                <span className="flex items-center gap-1">
                  <Zap className="w-3 h-3 text-indigo-400" /> Active Video Skills
                </span>
                <span className="text-[9px] text-indigo-300 font-mono">Auto-Injected</span>
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {[
                  { id: 'video-director', label: '🎬 Video Director' },
                  { id: 'take-one', label: '🎯 Take-One Pin' },
                  { id: 'rossark-motion', label: '🎥 Rossark Flow' },
                  { id: 'huashu-motion', label: '⚡ Huashu Spring' },
                ].map((sk) => {
                  const isActive = activeSkills.includes(sk.id);
                  return (
                    <button
                      key={sk.id}
                      onClick={() =>
                        setActiveSkills((prev) =>
                          isActive ? prev.filter((id) => id !== sk.id) : [...prev, sk.id],
                        )
                      }
                      className={`py-1 px-2 rounded-lg border text-left text-xs transition ${
                        isActive
                          ? 'bg-indigo-950/60 border-indigo-500/80 text-indigo-300 font-semibold'
                          : 'bg-zinc-900/60 border-zinc-800 text-zinc-400 hover:text-zinc-300'
                      }`}
                    >
                      {sk.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <ShotAssetPreflight
              project={project}
              node={node}
              onUpdateProject={onUpdateProject}
            />

            {/* Synthesized Prompt Preview */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-[10px] text-zinc-400 uppercase tracking-wider flex items-center gap-1">
                  <Sparkles className="w-3 h-3 text-indigo-400" /> Synthesized {platform.toUpperCase()} Prompt
                </label>
                <span className="text-[9px] text-zinc-500 font-mono">
                  {verified.references.length ? 'Verified style reference' : 'No verified style reference'} ·{' '}
                  {activePlatformPrompt.parameters?.providerDurationSec &&
                  activePlatformPrompt.parameters.providerDurationSec !== resolvedPlan.plan.durationSec.value
                    ? `req ${resolvedPlan.plan.durationSec.value}s → ${activePlatformPrompt.parameters.providerDurationSec}s provider`
                    : `${resolvedPlan.plan.durationSec.value}s · ${resolvedPlan.plan.fps.value} fps`}
                </span>
              </div>
              <div className="p-3 bg-zinc-950 rounded-xl border border-zinc-800 text-zinc-300 text-xs leading-relaxed font-mono select-text break-words">
                {subject ? richSynthesizedPrompt : 'Add a Shot description or connect a Story / Script visual action before copying a production prompt.'}
              </div>
              {activePlatformPrompt.notes && (
                <div className="mt-1.5 text-[10px] font-mono text-zinc-400">
                  {activePlatformPrompt.notes}
                </div>
              )}
              {resolvedPlan.plan.overriddenDirectives.length > 0 && (
                <div className="mt-1.5 p-2 rounded-lg bg-zinc-900/70 border border-zinc-800 text-[10px] font-mono text-amber-300 space-y-0.5">
                  <div className="uppercase text-[9px] text-zinc-400">Plan Provenance & Guardrails</div>
                  {resolvedPlan.plan.overriddenDirectives.slice(0, 3).map((c: string, idx: number) => (
                    <div key={idx}>• {c}</div>
                  ))}
                </div>
              )}
            </div>

            {/* Prompt Action Buttons */}
            <div className="flex items-center gap-2 pt-1">
              <button
                onClick={handleEnrichPrompt}
                disabled={isEnriching}
                className="flex-1 py-2 px-3 rounded-xl bg-indigo-600/30 border border-indigo-400/50 hover:bg-indigo-600/50 text-indigo-200 font-semibold text-xs flex items-center justify-center gap-1.5 transition"
              >
                {isEnriching ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
                )}
                <span>{isEnriching ? 'Synthesizing…' : 'AI Enrich Prompt'}</span>
              </button>

              <button
                onClick={handleCopyPrompt}
                className="flex-1 py-2 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs flex items-center justify-center gap-1.5 shadow-lg shadow-indigo-600/30 transition"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied!' : `Copy for ${platform.toUpperCase()}`}</span>
              </button>
            </div>
          </>
        )}

        {tab === 'direction' && (
          <>
            {/* Lighting Style */}
            <div>
              <label className="text-[10px] text-zinc-400 uppercase tracking-wider block mb-1">
                Lighting & Color Atmosphere
              </label>
              <select
                value={lightingStyle}
                onChange={(e) => handleUpdateOverride('lightingStyle', e.target.value)}
                className="w-full px-2 py-1.5 bg-zinc-900 border border-zinc-800 rounded-lg text-xs font-mono text-zinc-100 focus:outline-none focus:border-indigo-400"
              >
                <option value="Warm Morning Rim">Warm Morning Rim (Dawn)</option>
                <option value="High Contrast Noir">High Contrast Noir</option>
                <option value="Soft Studio Key">Soft Studio Key & Fill</option>
                <option value="Moody Golden Hour">Moody Golden Hour Sun</option>
                <option value="Neon Cyberpunk Rim">Neon Rim & Low Key</option>
                <option value="Diffused Overcast">Diffused Overcast Cool</option>
              </select>
            </div>

            {/* Mood Override */}
            <div>
              <label className="text-[10px] text-zinc-400 uppercase tracking-wider block mb-1">
                Mood Override
              </label>
              <input
                type="text"
                maxLength={500}
                placeholder="e.g. Tense, contemplative, breathtaking discovery"
                value={direction.mood ?? ''}
                onChange={(e) => handleUpdateDirection('mood', e.target.value)}
                className="w-full px-2 py-1.5 bg-zinc-900 border border-zinc-800 rounded-lg text-xs font-mono text-zinc-100 focus:outline-none focus:border-indigo-400 placeholder:text-zinc-600"
              />
            </div>

            {/* Look Override */}
            <div>
              <label className="text-[10px] text-zinc-400 uppercase tracking-wider block mb-1">
                Visual Look & Palette
              </label>
              <input
                type="text"
                maxLength={500}
                placeholder="e.g. 16mm grain, muted sage green, tungsten interior"
                value={direction.look ?? ''}
                onChange={(e) => handleUpdateDirection('look', e.target.value)}
                className="w-full px-2 py-1.5 bg-zinc-900 border border-zinc-800 rounded-lg text-xs font-mono text-zinc-100 focus:outline-none focus:border-indigo-400 placeholder:text-zinc-600"
              />
            </div>

            {/* Continuity & Director Notes */}
            <div>
              <label className="text-[10px] text-zinc-400 uppercase tracking-wider block mb-1">
                Director Continuity Notes
              </label>
              <textarea
                rows={2}
                maxLength={2000}
                placeholder="Key continuity details, eye-line match, speed ramp or focal rack notes..."
                value={direction.notes ?? ''}
                onChange={(e) => handleUpdateDirection('notes', e.target.value)}
                className="w-full px-2 py-1.5 bg-zinc-900 border border-zinc-800 rounded-lg text-xs font-mono text-zinc-100 focus:outline-none focus:border-indigo-400 placeholder:text-zinc-600 resize-none"
              />
            </div>
          </>
        )}

        {tab === 'continuity' && (
          <div className="space-y-3" aria-label="Continuity ledger">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-zinc-800/80">
              <div>
                <div className="text-[11px] font-semibold text-zinc-200">Script Supervisor Ledger</div>
                <div className="text-[10px] text-zinc-400">
                  {continuitySnapshot.approvedBy
                    ? `Approved by ${continuitySnapshot.approvedBy}`
                    : 'Unapproved — changes sync into shot prompt & readiness'}
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  setContinuitySnapshot((prev) =>
                    prev.approvedBy
                      ? { ...prev, approvedBy: undefined, approvedAt: undefined }
                      : { ...prev, approvedBy: 'Director', approvedAt: new Date().toISOString() },
                  )
                }
                className={`px-2.5 py-1 rounded-lg text-[10px] font-semibold border transition ${
                  continuitySnapshot.approvedBy
                    ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                    : 'bg-zinc-900 border-zinc-700 text-zinc-300 hover:border-indigo-400'
                }`}
              >
                {continuitySnapshot.approvedBy ? 'Approved ✓' : 'Approve Continuity'}
              </button>
            </div>

            {/* Geography & Story Time */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] text-zinc-400 uppercase tracking-wider block mb-1">
                  Screen Direction
                </label>
                <select
                  aria-label="Screen direction"
                  value={continuitySnapshot.screenDirection || 'unspecified'}
                  onChange={(e) =>
                    setContinuitySnapshot((prev) => ({
                      ...prev,
                      screenDirection: (e.target.value || 'unspecified') as ShotContinuitySnapshot['screenDirection'],
                    }))
                  }
                  className="w-full px-2 py-1.5 bg-zinc-900 border border-zinc-800 rounded-lg text-xs font-mono text-zinc-100 focus:outline-none focus:border-indigo-400"
                >
                  <option value="unspecified">Unspecified</option>
                  <option value="left_to_right">Left to Right →</option>
                  <option value="right_to_left">Right to Left ←</option>
                  <option value="towards_camera">Into Camera</option>
                  <option value="away_from_camera">Away from Camera</option>
                  <option value="center_static">Static Blocking</option>
                </select>
              </div>
              <div>
                <label className="text-[10px] text-zinc-400 uppercase tracking-wider block mb-1">
                  Eyeline Target
                </label>
                <input
                  aria-label="Eyeline target"
                  type="text"
                  placeholder="e.g. camera-left"
                  value={continuitySnapshot.eyelineTarget || ''}
                  onChange={(e) => setContinuitySnapshot((prev) => ({ ...prev, eyelineTarget: e.target.value || undefined }))}
                  className="w-full px-2 py-1.5 bg-zinc-900 border border-zinc-800 rounded-lg text-xs font-mono text-zinc-100 focus:outline-none focus:border-indigo-400 placeholder:text-zinc-600"
                />
              </div>
              <div>
                <label className="text-[10px] text-zinc-400 uppercase tracking-wider block mb-1">
                  180° Axis Line
                </label>
                <input
                  aria-label="180-degree axis line"
                  type="text"
                  placeholder="e.g. North-South table line"
                  value={continuitySnapshot.axis180Line || ''}
                  onChange={(e) => setContinuitySnapshot((prev) => ({ ...prev, axis180Line: e.target.value || undefined }))}
                  className="w-full px-2 py-1.5 bg-zinc-900 border border-zinc-800 rounded-lg text-xs font-mono text-zinc-100 focus:outline-none focus:border-indigo-400 placeholder:text-zinc-600"
                />
              </div>
              <div>
                <label className="text-[10px] text-zinc-400 uppercase tracking-wider block mb-1">
                  Camera Side & Story Time
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    aria-label="Camera side"
                    type="text"
                    placeholder="Side A"
                    value={continuitySnapshot.cameraSide || ''}
                    onChange={(e) => setContinuitySnapshot((prev) => ({ ...prev, cameraSide: e.target.value || undefined }))}
                    className="w-full px-2 py-1.5 bg-zinc-900 border border-zinc-800 rounded-lg text-xs font-mono text-zinc-100 focus:outline-none focus:border-indigo-400 placeholder:text-zinc-600"
                  />
                  <input
                    aria-label="Story time"
                    type="text"
                    placeholder="Day 1 · 06:15"
                    value={continuitySnapshot.storyTime || ''}
                    onChange={(e) => setContinuitySnapshot((prev) => ({ ...prev, storyTime: e.target.value || undefined }))}
                    className="w-full px-2 py-1.5 bg-zinc-900 border border-zinc-800 rounded-lg text-xs font-mono text-zinc-100 focus:outline-none focus:border-indigo-400 placeholder:text-zinc-600"
                  />
                </div>
              </div>
            </div>

            {/* Lighting, Weather & Practicals */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] text-zinc-400 uppercase tracking-wider block mb-1">
                  Lighting Continuity
                </label>
                <input
                  aria-label="Lighting continuity"
                  type="text"
                  placeholder="e.g. Cool overcast north window"
                  value={continuitySnapshot.lightingCondition || ''}
                  onChange={(e) => setContinuitySnapshot((prev) => ({ ...prev, lightingCondition: e.target.value || undefined }))}
                  className="w-full px-2 py-1.5 bg-zinc-900 border border-zinc-800 rounded-lg text-xs font-mono text-zinc-100 focus:outline-none focus:border-indigo-400 placeholder:text-zinc-600"
                />
              </div>
              <div>
                <label className="text-[10px] text-zinc-400 uppercase tracking-wider block mb-1">
                  Weather & Time
                </label>
                <input
                  aria-label="Weather and time"
                  type="text"
                  placeholder="e.g. Light drizzle, dawn"
                  value={continuitySnapshot.weatherTime || ''}
                  onChange={(e) => setContinuitySnapshot((prev) => ({ ...prev, weatherTime: e.target.value || undefined }))}
                  className="w-full px-2 py-1.5 bg-zinc-900 border border-zinc-800 rounded-lg text-xs font-mono text-zinc-100 focus:outline-none focus:border-indigo-400 placeholder:text-zinc-600"
                />
              </div>
            </div>

            <div>
              <label className="text-[10px] text-zinc-400 uppercase tracking-wider block mb-1">
                Practicals On (comma-separated)
              </label>
              <input
                aria-label="Practicals on"
                type="text"
                placeholder="e.g. brass desk lamp, hallway sconce"
                value={(continuitySnapshot.practicalsOn ?? []).join(', ')}
                onChange={(e) =>
                  setContinuitySnapshot((prev) => ({
                    ...prev,
                    practicalsOn: e.target.value
                      .split(',')
                      .map((s) => s.trim())
                      .filter(Boolean),
                  }))
                }
                className="w-full px-2 py-1.5 bg-zinc-900 border border-zinc-800 rounded-lg text-xs font-mono text-zinc-100 focus:outline-none focus:border-indigo-400 placeholder:text-zinc-600"
              />
            </div>

            {/* Character States */}
            <div className="space-y-2 pt-2 border-t border-zinc-800/80">
              <div className="flex items-center justify-between">
                <span className="text-[10px] text-zinc-400 uppercase tracking-wider">Character States & Props</span>
                <button
                  type="button"
                  onClick={() =>
                    setContinuitySnapshot((prev) => ({
                      ...prev,
                      characterStates: [
                        ...(prev.characterStates ?? []),
                        { characterName: '', handedness: 'unspecified', propsHeld: [] },
                      ],
                    }))
                  }
                  className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[10px] flex items-center gap-1"
                >
                  <Plus className="w-3 h-3" /> Add Character
                </button>
              </div>
              {(continuitySnapshot.characterStates ?? []).map((ch, idx) => (
                <div key={idx} className="p-2.5 rounded-lg bg-zinc-900/70 border border-zinc-800 space-y-2">
                  <div className="flex items-center gap-2">
                    <input
                      aria-label={`Character ${idx + 1} name`}
                      type="text"
                      placeholder="Character name"
                      value={ch.characterName}
                      onChange={(e) =>
                        setContinuitySnapshot((prev) => {
                          const list = [...(prev.characterStates ?? [])];
                          list[idx] = { ...list[idx], characterName: e.target.value };
                          return { ...prev, characterStates: list };
                        })
                      }
                      className="flex-1 px-2 py-1 bg-zinc-950 border border-zinc-800 rounded text-xs text-zinc-100"
                    />
                    <select
                      aria-label={`Character ${idx + 1} handedness`}
                      value={ch.handedness ?? 'unspecified'}
                      onChange={(e) =>
                        setContinuitySnapshot((prev) => {
                          const list = [...(prev.characterStates ?? [])];
                          list[idx] = { ...list[idx], handedness: e.target.value as CharacterContinuityState['handedness'] };
                          return { ...prev, characterStates: list };
                        })
                      }
                      className="px-2 py-1 bg-zinc-950 border border-zinc-800 rounded text-xs text-zinc-100"
                    >
                      <option value="unspecified">Hand: Any</option>
                      <option value="left">Left hand</option>
                      <option value="right">Right hand</option>
                      <option value="both">Both hands</option>
                    </select>
                    <button
                      type="button"
                      aria-label={`Remove character ${idx + 1}`}
                      onClick={() =>
                        setContinuitySnapshot((prev) => ({
                          ...prev,
                          characterStates: (prev.characterStates ?? []).filter((_, i) => i !== idx),
                        }))
                      }
                      className="p-1 text-zinc-500 hover:text-red-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <input
                      aria-label={`Character ${idx + 1} costume`}
                      type="text"
                      placeholder="Costume / state"
                      value={ch.costumeNote ?? ''}
                      onChange={(e) =>
                        setContinuitySnapshot((prev) => {
                          const list = [...(prev.characterStates ?? [])];
                          list[idx] = { ...list[idx], costumeNote: e.target.value || undefined };
                          return { ...prev, characterStates: list };
                        })
                      }
                      className="px-2 py-1 bg-zinc-950 border border-zinc-800 rounded text-xs text-zinc-100"
                    />
                    <input
                      aria-label={`Character ${idx + 1} props`}
                      type="text"
                      placeholder="Props held (comma-sep)"
                      value={(ch.propsHeld ?? []).join(', ')}
                      onChange={(e) =>
                        setContinuitySnapshot((prev) => {
                          const list = [...(prev.characterStates ?? [])];
                          list[idx] = {
                            ...list[idx],
                            propsHeld: e.target.value
                              .split(',')
                              .map((s) => s.trim())
                              .filter(Boolean),
                          };
                          return { ...prev, characterStates: list };
                        })
                      }
                      className="px-2 py-1 bg-zinc-950 border border-zinc-800 rounded text-xs text-zinc-100"
                    />
                  </div>
                </div>
              ))}
            </div>

            {/* Supervisor Checks */}
            <div className="space-y-1.5 pt-2 border-t border-zinc-800/80">
              <div className="text-[10px] text-zinc-400 uppercase tracking-wider">Supervisor Checks</div>
              <div className="grid grid-cols-2 gap-2">
                {CONTINUITY_CHECK_FIELDS.map((field) => (
                  <div key={field.key}>
                    <label className="text-[10px] text-zinc-400 block mb-0.5">{field.label}</label>
                    <select
                      aria-label={field.label}
                      value={continuitySnapshot.checks?.[field.key] ?? 'unreviewed'}
                      onChange={(e) =>
                        setContinuitySnapshot((prev) => ({
                          ...prev,
                          checks: {
                            ...DEFAULT_CONTINUITY_CHECKS,
                            ...(prev.checks ?? {}),
                            [field.key]: e.target.value as ContinuityCheckStatus,
                          },
                        }))
                      }
                      className="w-full px-2 py-1 bg-zinc-900 border border-zinc-800 rounded text-xs text-zinc-100"
                    >
                      <option value="unreviewed">Unreviewed</option>
                      <option value="verified">Verified</option>
                      <option value="intentional_break">Intentional break</option>
                      <option value="issue">Issue flagged</option>
                    </select>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <label className="text-[10px] text-zinc-400 uppercase tracking-wider block mb-1">
                Intentional Discontinuity Note
              </label>
              <input
                aria-label="Intentional discontinuity note"
                type="text"
                placeholder="Document any deliberate jump or break..."
                value={continuitySnapshot.intentionalDiscontinuity || ''}
                onChange={(e) =>
                  setContinuitySnapshot((prev) => ({ ...prev, intentionalDiscontinuity: e.target.value || undefined }))
                }
                className="w-full px-2 py-1.5 bg-zinc-900 border border-zinc-800 rounded-lg text-xs font-mono text-zinc-100 focus:outline-none focus:border-indigo-400 placeholder:text-zinc-600"
              />
            </div>
          </div>
        )}

        {tab === 'takes' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Video takes</h3>
              <button type="button" onClick={() => void updateTakes('add')} disabled={takeBusy} className="rounded border border-subtle px-2 py-1 text-xs">Add take</button>
            </div>
            <ComfyGenerationPanel node={node} project={project} onUpdateProject={onUpdateProject} />
            {takes.length === 0 && <p className="text-xs text-text-muted">Add a take to generate or import video for this Shot.</p>}
            <div className="flex gap-2 overflow-x-auto">
              {takes.filter(take => showArchived || !take.videoTakeArchived).map(take => (
                <button type="button" key={take.id} aria-pressed={takeId === take.id} onClick={() => { setTakeId(take.id); setConfirmShortening(false); }}
                  className="shrink-0 rounded border border-subtle px-2 py-1 text-left text-xs aria-pressed:bg-surface">
                  {take.title}{take.videoTakeArchived ? ' · Archived' : ''}{node.preferredVideoTakeId === take.id ? ' · Preferred' : ''}
                </button>
              ))}
            </div>
            {takes.some(take => take.videoTakeArchived) && <button type="button" className="text-xs" onClick={() => setShowArchived(value => !value)}>{showArchived ? 'Hide archived' : 'Show archived'}</button>}
            {currentTake && (
              <>
                {currentTake.artifacts.mediaUrl && (
                  <div className="flex flex-wrap gap-2 text-xs">
                    <button type="button" disabled={takeBusy || currentTake.videoTakeArchived || node.preferredVideoTakeId === currentTake.id}
                      onClick={() => void updateTakes('prefer', currentTake.id)} className="rounded border border-subtle px-2 py-1">Prefer take</button>
                    {onApplyTake && placements.length > 1 && <select aria-label="Timeline placement" value={placementId}
                      onChange={event => { setPlacementId(event.target.value); setConfirmShortening(false); }} className="bg-surface">
                      <option value="">Choose placement</option>
                      {placements.map(clip => <option key={clip.id} value={clip.id}>Clip {cut!.sequence.indexOf(clip) + 1}</option>)}
                    </select>}
                    {onApplyTake && <button type="button" disabled={!cut || (placements.length > 0 && (!placement || usableFrames < 1)) || currentTake.videoTakeArchived} onClick={() => {
                      if (needsShortening && !confirmShortening) { setConfirmShortening(true); return; }
                      setConfirmShortening(false);
                      void onApplyTake(currentTake, placement?.id, needsShortening).catch(() => toast.error('Could not place this take.'));
                    }} className="rounded border border-subtle px-2 py-1 disabled:opacity-50">
                      {confirmShortening ? 'Shorten clip and use take' : placements.length === 0 ? 'Add to timeline' : 'Use in timeline'}
                    </button>}
                    {confirmShortening && <button type="button" onClick={() => setConfirmShortening(false)}>Cancel</button>}
                  </div>
                )}
                <button type="button" className="text-xs text-text-muted" disabled={takeBusy}
                  onClick={() => void updateTakes('archive', currentTake.id)}>{currentTake.videoTakeArchived ? 'Restore take' : 'Archive take'}</button>
                <TakeFloatingHud key={currentTake.id} node={currentTake} project={project}
                  onUpdateProject={onUpdateProject} onClose={() => setTakeId(undefined)} onMediaDrop={currentTake.artifacts.mediaUrl ? undefined : onMediaDrop} onOpenAsset={onOpenAsset} />
              </>
            )}
          </div>
        )}

        {tab === 'assets' && (
          <NodeAssetsTab
            node={node}
            project={project}
            onUpdateProject={onUpdateProject}
            onOpenAsset={onOpenAsset}
          />
        )}
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-subtle px-3 py-2 text-xs">
        {latestRehearsal && latestRehearsal.id !== node.sourceRehearsal?.id
          ? <button type="button" disabled={takeBusy || dirty} onClick={() => void updateTakes('pull', latestRehearsal.id)} className="rounded border border-subtle px-2 py-1">Update from approved rehearsal</button>
          : <span>{node.sourceRehearsal ? 'Approved rehearsal linked' : 'Rehearsal unavailable'}</span>}
        <button type="button" onClick={() => setTab('takes')} aria-pressed={tab === 'takes'} className="rounded border border-subtle px-2 py-1">
          Video takes ({takes.length})
        </button>
      </div>
    </div>
  );
}
