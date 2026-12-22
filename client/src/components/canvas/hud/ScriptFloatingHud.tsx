import { effectiveBrief, targetRuntimeSec } from '../../../../../server/src/domain/creativeBrief';
import { STORY_STRUCTURE_LABELS } from '../../../../../server/src/domain/story';
import { effectiveTreatment } from '../../../../../server/src/domain/treatment';
import { describeTreatment } from '../../../../../server/src/domain/treatmentPrompt';
import { scriptCharacters } from '../../../utils/scriptCharacters';
import { useScreenplayNavigation } from './ScreenplayNavigation';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  FileText,
  Loader2,
  Plus,
} from 'lucide-react';
import { AiActionButton } from '../../ai/AiActionButton';
import { parseVoiceModelId, textModelEngine, useAiAction } from '../../ai/useAiAction';
import {
  compileScriptNarration,
  type ScreenplayScene,
  type ScriptBeat,
} from '../../../../../server/src/domain/screenplay';
import type { StoryCastMatch } from '../../../../../server/src/domain/assetReferences';
import { apiFetch, apiJson, decisionRequired, projectRevision } from '../../../services/api';
import { SceneRemovalDialog, type SceneRemovalCandidate, type SceneRemovalDecision } from './SceneRemovalDialog';
import { playClip, startAudition } from '../../../services/audioAudition';
import { useProjectEditor } from '../../../services/projectEditing';
import { toast } from '../../../services/toastService.js';
import { useAppliedDrafts, useSkillGeneration } from '../../../services/useSkillGeneration';
import type { FilmProject, VersionNode } from '../../../types.js';
import { Button } from '../../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../../ui/dialog';
import { GenerationFeedback } from '../../ui/generation-feedback';
import { useHudDraft } from '../graph/HudDraftContext';
import { RefineBar } from './RefineBar';
import { ScriptPaperVariant } from './ScriptBodyVariants';
import { TableReadControls } from './TableReadControls';
import { NodeAssetsTab } from '../../assets/NodeAssetsTab';

interface ScriptFloatingHudProps {
  node: VersionNode;
  project: FilmProject;
  onUpdateProject: (updated: FilmProject) => void;
  onAutoAddNextStage?: (nodeId: string, nextStage: string) => void;
  onOpenAsset?: (assetId: string) => void;
}

type ScriptTab = 'script' | 'assets';

const makeId = (prefix: string) => `${prefix}_${Math.random().toString(36).slice(2, 8)}`;

function createEmptyBeat(
  kind: ScriptBeat['kind'],
  defaultSpeaker?: { id: string; name: string },
): ScriptBeat {
  const id = makeId('b');
  switch (kind) {
    case 'action':
      return { id, kind: 'action', description: '' };
    case 'dialogue':
      return {
        id,
        kind: 'dialogue',
        speakerId: defaultSpeaker?.id ?? '',
        speaker: defaultSpeaker?.name ?? '',
        line: '',
        channel: 'on_screen',
      };
    case 'silence':
      return { id, kind: 'silence', beatNote: '' };
    case 'cue':
      return { id, kind: 'cue', cueType: 'sound', description: '' };
  }
}

function createEmptyScene(
  index: number,
  defaultLocation?: { id: string; name: string },
): ScreenplayScene {
  const locName = defaultLocation?.name.trim() || `SCENE ${index + 1}`;
  return {
    id: makeId('sc'),
    setting: 'INT',
    locationId: defaultLocation?.id ?? '',
    timeOfDay: 'DAY',
    slugline: `INT. ${locName.toUpperCase()} - DAY`,
    objective: '',
    elements: [],
  };
}

function normalizeScenes(scenes: ScreenplayScene[]): ScreenplayScene[] {
  return scenes
    .map((scene) => ({
      id: scene.id || makeId('sc'),
      setting: scene.setting ?? 'INT',
      locationId: scene.locationId ?? '',
      timeOfDay: (scene.timeOfDay ?? '').trim(),
      slugline: scene.slugline.trim(),
      objective: scene.objective.trim(),
      elements: (scene.elements ?? [])
        .map((beat): ScriptBeat | null => {
          if (beat.kind === 'action') {
            if (!beat.description.trim()) return null;
            return { id: beat.id || makeId('b'), kind: 'action', description: beat.description.trim() };
          }
          if (beat.kind === 'dialogue') {
            if (!beat.line.trim()) return null;
            return {
              id: beat.id || makeId('b'),
              kind: 'dialogue',
              speakerId: beat.speakerId,
              speaker: beat.speaker.trim() || 'SPEAKER',
              line: beat.line.trim(),
              ...(beat.delivery?.trim() ? { delivery: beat.delivery.trim() } : {}),
              channel: beat.channel || 'on_screen',
            };
          }
          if (beat.kind === 'silence') {
            if (!beat.beatNote.trim()) return null;
            return { id: beat.id || makeId('b'), kind: 'silence', beatNote: beat.beatNote.trim() };
          }
          if (!beat.description.trim()) return null;
          return {
            id: beat.id || makeId('b'),
            kind: 'cue',
            cueType: beat.cueType,
            description: beat.description.trim(),
          };
        })
        .filter((b): b is ScriptBeat => b !== null),
    }))
    .filter((scene) => scene.slugline && scene.elements.length > 0);
}

export const ScriptFloatingHud: React.FC<ScriptFloatingHudProps> = ({
  node,
  project,
  onUpdateProject,
  onOpenAsset,
}) => {
  const editor = useProjectEditor();
  const navigation = useScreenplayNavigation();
  const target = navigation?.target;
  const scrollRef = useRef<HTMLDivElement>(null);
  const [activeTab, setActiveTab] = useState<ScriptTab>('script');

  const initialScenes = useMemo<ScreenplayScene[]>(
    () => (Array.isArray(node.artifacts?.scenes) ? node.artifacts.scenes : []),
    [node.artifacts?.scenes],
  );

  const [scenes, setScenes] = useState<ScreenplayScene[]>(initialScenes);
  const [refinePrompt, setRefinePrompt] = useState('');
  const [sceneIdx, setSceneIdx] = useState(() => Math.max(0, initialScenes.findIndex((scene) => scene.id === target?.sceneId)));
  const [editingBeatId, setEditingBeatId] = useState<string | null>(() =>
    target?.edit && initialScenes[sceneIdx]?.elements.some((beat) => beat.id === target.beatId)
      ? target.beatId ?? null : null,
  );
  const [copied, setCopied] = useState(false);
  const [justApplied, setJustApplied] = useState(false);
  const [pendingAssetCreates, setPendingAssetCreates] = useState(0);
  const [generatingVoiceBeatId, setGeneratingVoiceBeatId] = useState<string | null>(null);
  const [playingVoiceTakeId, setPlayingVoiceTakeId] = useState<string | null>(null);
  const [activeReadBeatId, setActiveReadBeatId] = useState<string | undefined>(undefined);
  const voiceAuditionRef = useRef<AbortController | undefined>(undefined);
  const [pendingCastResolve, setPendingCastResolve] = useState<{
    storyId: string;
    matches: StoryCastMatch[];
    scenes: ScreenplayScene[];
    draftId?: string;
  } | null>(null);
  const [castChoices, setCastChoices] = useState<Record<string, string>>({});
  const [resolvingCast, setResolvingCast] = useState(false);
  const [removalCandidates, setRemovalCandidates] = useState<SceneRemovalCandidate[] | null>(null);
  const [savingRemoval, setSavingRemoval] = useState(false);

  useEffect(() => () => voiceAuditionRef.current?.abort(), []);

  const previousSource = useRef({ nodeId: node.id, scenes: JSON.stringify(initialScenes) });
  useEffect(() => {
    const previous = previousSource.current;
    const incoming = { nodeId: node.id, scenes: JSON.stringify(initialScenes) };
    previousSource.current = incoming;
    if (previous.nodeId !== node.id) {
      setActiveTab('script');
      setRefinePrompt('');
      setSceneIdx(0);
      setEditingBeatId(null);
      setScenes(initialScenes);
      return;
    }
    if (incoming.scenes !== previous.scenes) {
      setScenes((draft) => JSON.stringify(draft) === previous.scenes ? initialScenes : draft);
    }
  }, [node.id, initialScenes]);

  useEffect(() => {
    const assets = project.assets ?? {};
    setScenes((draft) => {
      let changed = false;
      const next = draft.map((scene) => {
        const locName = assets[scene.locationId]?.name?.trim();
        const nextSlugline = locName
          ? `${scene.setting ?? 'INT'}. ${locName.toUpperCase()}${scene.timeOfDay?.trim() ? ` - ${scene.timeOfDay.trim().toUpperCase()}` : ''}`
          : scene.slugline;
        let beatsChanged = false;
        const nextElements = scene.elements.map((beat) => {
          if (beat.kind !== 'dialogue') return beat;
          const charName = assets[beat.speakerId]?.name;
          if (!charName || charName === beat.speaker) return beat;
          beatsChanged = true;
          return { ...beat, speaker: charName };
        });
        if (nextSlugline === scene.slugline && !beatsChanged) return scene;
        changed = true;
        return {
          ...scene,
          slugline: nextSlugline,
          ...(beatsChanged ? { elements: nextElements } : {}),
        };
      });
      return changed ? next : draft;
    });
  }, [project.assets]);

  const safeSceneIdx = Math.min(sceneIdx, Math.max(0, scenes.length - 1));
  // A new navigation target (timeline clip, Scene link) moves the open Script to that scene.
  useEffect(() => {
    if (!target?.sceneId) return;
    const idx = scenes.findIndex((scene) => scene.id === target.sceneId);
    if (idx >= 0) setSceneIdx(idx);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only react to a new target, not to scene edits
  }, [target]);

  const focusedBeatId = scenes[safeSceneIdx]?.id === target?.sceneId ? target?.beatId : undefined;
  useLayoutEffect(() => {
    if (!target?.beatId || focusedBeatId !== target.beatId) return;
    const row = scrollRef.current?.querySelector(`[data-screenplay-beat="${CSS.escape(target.beatId)}"]`);
    row?.scrollIntoView({ block: 'nearest' });
    if (!target.edit && row instanceof HTMLElement) row.focus({ preventScroll: true });
  }, [target]);

  const writeAction = useAiAction(project, 'script.write', onUpdateProject);
  const refineAction = useAiAction(project, 'script.refine', onUpdateProject);
  const voiceAction = useAiAction(project, 'voice.generate', onUpdateProject);
  const writeEngine = textModelEngine(writeAction.model?.id);
  const refineEngine = textModelEngine(refineAction.model?.id);
  const generation = useSkillGeneration(writeEngine ?? refineEngine ?? 'antigravity-cli', 'script');
  const drafts = useAppliedDrafts();
  const generating = generation.running;

  const narrationPreview = useMemo(() => compileScriptNarration(scenes), [scenes]);

  const isDirty = useMemo(
    () => JSON.stringify(scenes) !== JSON.stringify(initialScenes),
    [scenes, initialScenes],
  );

  // The project revision the removal decisions were made against: a confirm re-sends it, so a project that
  // changed since the dialog opened is rejected instead of applying decisions to scenes the user did not see.
  const decisionRevision = useRef<number | undefined>(undefined);
  const handleSave = async (removedScenes?: Record<string, SceneRemovalDecision>): Promise<boolean> => {
    if (pendingAssetCreates > 0) return false;
    for (let idx = 0; idx < scenes.length; idx += 1) {
      const scene = scenes[idx];
      const sceneLabel = `Scene ${idx + 1}`;
      if (!scene.locationId) {
        toast.warning(`Select or create a location for ${sceneLabel}.`);
        return false;
      }
      const nonEmptyBeats = (scene.elements ?? []).filter((beat) => {
        if (beat.kind === 'action') return Boolean(beat.description.trim());
        if (beat.kind === 'dialogue') return Boolean(beat.line.trim());
        if (beat.kind === 'silence') return Boolean(beat.beatNote.trim());
        return Boolean(beat.description.trim());
      });
      if (nonEmptyBeats.length === 0) {
        toast.warning(`${sceneLabel} has no lines yet. Add one or delete the scene.`);
        return false;
      }
      const missingSpeaker = nonEmptyBeats.some((b) => b.kind === 'dialogue' && !b.speakerId);
      if (missingSpeaker) {
        toast.warning(`Select or create a character for every dialogue line in ${sceneLabel}.`);
        return false;
      }
    }
    const cleanedScenes = normalizeScenes(scenes);

    try {
      const appliedDrafts = drafts.list();
      const res = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(removedScenes && decisionRevision.current !== undefined ? { 'x-project-revision': String(decisionRevision.current) } : {}),
        },
        body: JSON.stringify({
          artifacts: {
            ...node.artifacts,
            scenes: cleanedScenes,
          },
          ...(appliedDrafts.length ? { appliedDrafts } : {}),
          ...(removedScenes ? { removedScenes } : {}),
        }),
        errorToast: false,
      });
      const data = await res.json();
      if (data.success && data.node) {
        drafts.clear();
        onUpdateProject(data.project);
        setScenes(data.node.artifacts?.scenes ?? cleanedScenes);
        setJustApplied(true);
        setTimeout(() => setJustApplied(false), 1800);
        return true;
      }
      toast.error(data.error || 'Failed to save script');
    } catch (err: any) {
      // Removing scenes that already have shots or previs needs a per-scene decision first.
      const needsDecision = decisionRequired<SceneRemovalCandidate>(err);
      if (needsDecision) {
        decisionRevision.current = projectRevision(project.id) || project.revision || 0;
        setRemovalCandidates(needsDecision);
        return false;
      }
      console.error('Failed to update script:', err);
      toast.error(err instanceof Error && err.message ? err.message : 'Failed to save script');
    }
    return false;
  };

  const handleConfirmRemoval = async (removedScenes: Record<string, SceneRemovalDecision>) => {
    setSavingRemoval(true);
    try {
      if (await handleSave(removedScenes)) setRemovalCandidates(null);
    } finally {
      setSavingRemoval(false);
    }
  };

  useHudDraft(isDirty, () => handleSave());

  const handleCancel = () => {
    drafts.clear();
    setScenes(initialScenes);
  };

  const resolveStoryParent = () => {
    const incomingEdge = Object.values(project.edges ?? {}).find((e) => e.targetNodeId === node.id);
    return (
      project.nodes[node.parentId ?? ''] ??
      (incomingEdge ? project.nodes[incomingEdge.sourceNodeId] : undefined)
    );
  };

  const handleDraftFromStory = async () => {
    if (!writeAction.ready || !writeEngine) {
      toast.error(writeAction.unavailableReason || 'Choose a model first.');
      return;
    }
    const parentNode = resolveStoryParent();
    const premise = parentNode?.prompt?.trim() || '';
    const synopsis = (parentNode?.artifacts?.synopsis ?? parentNode?.artifacts?.textContent ?? '').trim();
    if (!synopsis) {
      toast.warning('Connect a Story node with a synopsis before drafting.');
      return;
    }

    if (editor && !(await editor.save(async () => {}))) return;

    const ideaNode =
      (parentNode?.parentId ? project.nodes[parentNode.parentId] : undefined) ??
      Object.values(project.nodes).find((n) => n.stage === 'ideation');
    const storyCharacters = scriptCharacters(
      undefined,
      parentNode?.artifacts?.characters ?? [],
      [...(parentNode?.assetBindings ?? []), ...(node.assetBindings ?? [])]
        .map((b) => project.assets?.[b.assetId])
        .filter((a): a is NonNullable<typeof a> => Boolean(a && a.category === 'character')),
    );
    const storyContext = [
      'Structure: ' + STORY_STRUCTURE_LABELS[parentNode?.artifacts?.structure ?? 'three_act'],
      parentNode?.artifacts?.angle ? `Creative angle: ${parentNode.artifacts.angle}` : '',
      parentNode?.artifacts?.payoff ? `Intended ending payoff: ${parentNode.artifacts.payoff}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const brief = effectiveBrief(project, node);
    const targetSec = targetRuntimeSec(project, node);
    const result = await generation.run<{
      result: { scenes: ScreenplayScene[] };
      project?: FilmProject;
      cached?: boolean;
      draftId?: string;
      castMatches?: StoryCastMatch[];
      storyId?: string;
    }>({
      skillId: 'skill-screenplay-writer',
      projectId: project.id,
      targetNodeId: node.id,
      autoAttach: false,
      modelEngine: writeEngine,
      modelName: writeAction.model?.modelName,
      input: {
        creativeBrief: brief,
        direction: describeTreatment(effectiveTreatment(project, node)),
        premise: (premise || synopsis).slice(0, 4000),
        synopsis,
        storyContext,
        ...(storyCharacters.length ? { characters: storyCharacters } : {}),
        title: project.name,
        mode: brief.mode ?? 'narrative_film',
        genre: brief.genre || '',
        language: brief.language || 'en',
        targetDurationSec: targetSec,
      },
      // Trace-only: which node/field each input came from.
      contextSources: {
        direction: { stage: 'treatment', nodeId: node.id, path: 'effectiveTreatment(script)' },
        creativeBrief: { stage: 'story', nodeId: parentNode?.id, path: 'effectiveBrief(node)' },
        premise: premise ? { stage: 'story', nodeId: parentNode?.id, path: 'prompt' } : { stage: 'story', nodeId: parentNode?.id, path: 'artifacts.synopsis' },
        synopsis: { stage: 'story', nodeId: parentNode?.id, path: 'artifacts.synopsis' },
        characters: { stage: 'mixed', path: 'idea.artifacts.protagonist + story.artifacts.characters + character assets', nodeId: ideaNode?.id, assetIds: storyCharacters.flatMap((c) => ('id' in c && c.id ? [c.id] : [])) },
        title: { stage: 'project', path: 'project.name' },
        mode: { stage: 'story', nodeId: parentNode?.id, path: 'effectiveBrief(node).mode' },
        genre: { stage: 'story', nodeId: parentNode?.id, path: 'effectiveBrief(node).genre' },
        language: { stage: 'story', nodeId: parentNode?.id, path: 'effectiveBrief(node).language' },
        targetDurationSec: { stage: 'story', nodeId: parentNode?.id, path: 'effectiveBrief(node).durationSec' },
      },
    });
    if (result?.result?.scenes) {
      if (result.project) onUpdateProject(result.project);
      if (result.castMatches?.length && result.storyId) {
        setCastChoices({});
        setPendingCastResolve({
          storyId: result.storyId,
          matches: result.castMatches,
          scenes: result.result.scenes,
          draftId: result.draftId,
        });
        return;
      }
      drafts.set(result.draftId);
      setScenes(result.result.scenes);
      toast.success(result.cached ? 'Reused saved screenplay' : 'Screenplay drafted');
    }
  };

  const handleResolveCast = async () => {
    if (!pendingCastResolve || resolvingCast) return;
    setResolvingCast(true);
    try {
      const choices = pendingCastResolve.matches.map((match) => ({
        proposalName: match.proposalName,
        assetId: castChoices[match.proposalName] || 'new',
      }));
      const res = await apiJson<{
        project: FilmProject;
        boundScenes?: ScreenplayScene[];
      }>(`/api/projects/${project.id}/stories/${pendingCastResolve.storyId}/cast/resolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          revision: projectRevision(project.id) || project.revision || 0,
          choices,
          scriptId: node.id,
          scenes: pendingCastResolve.scenes,
        }),
      });
      onUpdateProject(res.project);
      drafts.set(pendingCastResolve.draftId);
      setScenes(res.boundScenes ?? pendingCastResolve.scenes);
      setPendingCastResolve(null);
      toast.success('Screenplay drafted');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to resolve cast');
    } finally {
      setResolvingCast(false);
    }
  };

  const handleGenerateVoice = async (elementId: string, isRegenerate = false) => {
    if (generatingVoiceBeatId) return;
    if (isDirty) {
      const saved = await handleSave();
      if (!saved) return;
    }
    setGeneratingVoiceBeatId(elementId);
    try {
      const voiceModel = parseVoiceModelId(voiceAction.model?.id);
      const started = await apiJson<{ job: { id: string } }>(
        `/api/projects/${project.id}/scripts/${node.id}/lines/${elementId}/voice`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            revision: projectRevision(project.id) || project.revision || 0,
            ...(isRegenerate ? { fresh: true } : {}),
            ...(voiceModel ?? {}),
          }),
        },
      );
      let attempts = 0;
      while (attempts < 120) {
        attempts += 1;
        const status = await apiJson<{
          job: { status: string; error?: { message?: string } };
          project: FilmProject;
        }>(`/api/projects/${project.id}/scripts/${node.id}/voice-jobs/${started.job.id}`);
        if (status.job.status === 'complete') {
          onUpdateProject(status.project);
          toast.success('Generated voice take');
          return;
        }
        if (status.job.status === 'failed' || status.job.status === 'conflict' || status.job.status === 'cancelled' || status.job.status === 'interrupted') {
          toast.error(status.job.error?.message || 'Voice generation failed');
          return;
        }
        await new Promise((r) => setTimeout(r, 250));
      }
      toast.error('Voice generation timed out.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Voice generation failed');
    } finally {
      setGeneratingVoiceBeatId(null);
    }
  };

  const handlePlayVoiceTake = async (takeId: string, audioUrl: string) => {
    const run = startAudition();
    voiceAuditionRef.current = run;
    setPlayingVoiceTakeId(takeId);
    try {
      await playClip(
        `/api/projects/${project.id}/media/${audioUrl.split('/').map(encodeURIComponent).join('/')}`,
        run.signal,
      );
    } catch {
      if (!run.signal.aborted) toast.error('Could not play voice take.');
    } finally {
      if (voiceAuditionRef.current === run) setPlayingVoiceTakeId(null);
    }
  };

  const handleStopVoicePlayback = () => {
    voiceAuditionRef.current?.abort();
    setPlayingVoiceTakeId(null);
  };

  const handlePreferVoiceTake = async (elementId: string, preferredTakeId: string) => {
    try {
      const res = await apiJson<{ project: FilmProject }>(
        `/api/projects/${project.id}/scripts/${node.id}/lines/${elementId}/voice`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            revision: projectRevision(project.id) || project.revision || 0,
            preferredTakeId,
          }),
        },
      );
      onUpdateProject(res.project);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to prefer take');
    }
  };

  const handleDeliveryNoteCommit = async (elementId: string, deliveryNote: string) => {
    try {
      const res = await apiJson<{ project: FilmProject }>(
        `/api/projects/${project.id}/scripts/${node.id}/lines/${elementId}/voice`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            revision: projectRevision(project.id) || project.revision || 0,
            deliveryNote: deliveryNote || null,
          }),
        },
      );
      onUpdateProject(res.project);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to save delivery note');
    }
  };

  const handleDeleteVoiceTake = async (elementId: string, takeId: string) => {
    try {
      const res = await apiJson<{ project: FilmProject }>(
        `/api/projects/${project.id}/scripts/${node.id}/lines/${elementId}/voice/takes/${takeId}`,
        {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            revision: projectRevision(project.id) || project.revision || 0,
          }),
        },
      );
      onUpdateProject(res.project);
      toast.success('Deleted voice take');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to delete take');
    }
  };

  const handleRefineScript = async (customInstruction?: string): Promise<boolean> => {
    if (!refineAction.ready || !refineEngine) {
      toast.error(refineAction.unavailableReason || 'Choose a model first.');
      return false;
    }
    const instruction = (customInstruction ?? refinePrompt).trim();
    if (!instruction) return false;

    const parentNode = resolveStoryParent();
    const storyContext = [
      'Structure: ' + STORY_STRUCTURE_LABELS[parentNode?.artifacts?.structure ?? 'three_act'],parentNode?.prompt, parentNode?.artifacts?.synopsis || parentNode?.artifacts?.textContent].filter(Boolean).join('\n\n');
    const brief = effectiveBrief(project, node);
    const targetSec = targetRuntimeSec(project, node);

    const result = await generation.run<{
      result: { scenes: ScreenplayScene[] };
      project?: FilmProject;
      draftId?: string;
    }>({
      skillId: 'skill-script-refine',
      projectId: project.id,
      targetNodeId: node.id,
      autoAttach: false,
      modelEngine: refineEngine,
      modelName: refineAction.model?.modelName,
      input: {
        direction: describeTreatment(effectiveTreatment(project, node)),
        instruction,
        scenes,
        ...(targetSec ? { targetDurationSec: targetSec } : {}),
        ...(storyContext ? { storyContext: storyContext.slice(0, 4000) } : {}),
        language: brief.language || 'en',
      },
      contextSources: {
        direction: { stage: 'treatment', nodeId: node.id, path: 'effectiveTreatment(script)' },
        instruction: { stage: 'user', path: 'refine instruction' },
        scenes: { stage: 'script', nodeId: node.id, path: 'draft.scenes' },
        targetDurationSec: { stage: 'story', nodeId: parentNode?.id, path: 'effectiveBrief(node).durationSec' },
        storyContext: { stage: 'story', nodeId: parentNode?.id, path: 'artifacts.synopsis' },
        language: { stage: 'story', nodeId: parentNode?.id, path: 'effectiveBrief(node).language' },
      },
    });
    if (result?.result?.scenes) {
      drafts.set(result.draftId);
      if (result.project) onUpdateProject(result.project);
      setScenes(result.result.scenes);
      if (!customInstruction) setRefinePrompt('');
      toast.success('Screenplay refined');
      return true;
    }
    return false;
  };

  const handleCopy = () => {
    if (!narrationPreview.trim()) return;
    navigator.clipboard.writeText(narrationPreview);
    setCopied(true);
    toast.success('Script read-through copied');
    setTimeout(() => setCopied(false), 1800);
  };

  // Scene & beat mutators
  const updateScene = (sceneIdx: number, patch: Partial<ScreenplayScene>) => {
    setScenes((prev) => prev.map((s, idx) => (idx === sceneIdx ? { ...s, ...patch } : s)));
  };

  const updateSceneById = (sceneId: string, updater: (scene: ScreenplayScene) => ScreenplayScene) => {
    setScenes((prev) => prev.map((s) => (s.id === sceneId ? updater(s) : s)));
  };

  const updateBeatById = (sceneId: string, beatId: string, updater: (b: ScriptBeat) => ScriptBeat) => {
    setScenes((prev) =>
      prev.map((s) => {
        if (s.id !== sceneId) return s;
        return {
          ...s,
          elements: (s.elements ?? []).map((b) => (b.id === beatId ? updater(b) : b)),
        };
      }),
    );
  };

  const removeScene = (sceneIdx: number) => {
    setScenes((prev) => prev.filter((_, idx) => idx !== sceneIdx));
  };

  const updateBeat = (sceneIdx: number, beatIdx: number, updater: (b: ScriptBeat) => ScriptBeat) => {
    setScenes((prev) =>
      prev.map((s, sIdx) => {
        if (sIdx !== sceneIdx) return s;
        const els = s.elements ?? [];
        return { ...s, elements: els.map((b, bIdx) => (bIdx === beatIdx ? updater(b) : b)) };
      }),
    );
  };

  const addBeat = (sceneIdx: number, kind: ScriptBeat['kind']): string => {
    const defaultSpeaker = Object.values(project.assets ?? {}).find((a) => a.category === 'character');
    const fresh = createEmptyBeat(kind, defaultSpeaker);
    setScenes((prev) =>
      prev.map((s, sIdx) => (sIdx === sceneIdx ? { ...s, elements: [...(s.elements ?? []), fresh] } : s)),
    );
    return fresh.id;
  };

  const reorderBeat = (sceneIdx: number, fromIdx: number, toIdx: number) => {
    setScenes((prev) =>
      prev.map((s, sIdx) => {
        if (sIdx !== sceneIdx) return s;
        const els = s.elements ?? [];
        if (fromIdx < 0 || toIdx < 0 || fromIdx >= els.length || toIdx >= els.length) return s;
        const next = [...els];
        const [moved] = next.splice(fromIdx, 1);
        next.splice(toIdx, 0, moved);
        return { ...s, elements: next };
      }),
    );
  };

  const removeBeat = (sceneIdx: number, beatIdx: number) => {
    setScenes((prev) =>
      prev.map((s, sIdx) =>
        sIdx === sceneIdx ? { ...s, elements: (s.elements ?? []).filter((_, bIdx) => bIdx !== beatIdx) } : s,
      ),
    );
  };

  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-surface text-text-primary select-none">
      {/* Sticky HUD Header & Tabs */}
      <div className="shrink-0 bg-surface border-b border-subtle">
        <div className="flex items-center justify-between px-4 pt-3.5 pb-2.5 border-b border-subtle">
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex size-6 shrink-0 items-center justify-center rounded-md bg-card border border-subtle text-text-primary">
              <FileText className="size-3.5" />
            </div>
            <span className="text-xs font-semibold text-text-primary truncate">Script</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {scenes.length > 0 && (
              <TableReadControls
                project={project}
                scriptId={node.id}
                sceneId={scenes[safeSceneIdx]?.id}
                scenesCount={scenes.length}
                disabled={isDirty || generating || !!generatingVoiceBeatId}
                voiceAction={voiceAction}
                onUpdateProject={onUpdateProject}
                onActiveLineChange={setActiveReadBeatId}
              />
            )}
            <button
              type="button"
              onClick={handleCopy}
              disabled={!narrationPreview.trim()}
              className="p-1 rounded-md text-text-muted hover:text-text-primary hover:bg-card transition disabled:opacity-40"
              title="Copy script read-through"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        {navigation?.back && (
          <button type="button" onClick={navigation.back.go}
            className="px-4 py-2 text-xs font-medium text-text-primary hover:underline">
            {navigation.back.label}
          </button>
        )}

        {/* Clean Underline Tabs */}
        <div className="grid grid-cols-2">
          {(['script', 'assets'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveTab(tab)}
              className={`py-2 text-xs font-medium border-b-2 -mb-px transition ${
                activeTab === tab
                  ? 'border-text-primary text-text-primary'
                  : 'border-transparent text-text-muted hover:text-text-primary'
              }`}
            >
              {tab === 'script' ? 'Script' : 'Assets'}
            </button>
          ))}
        </div>
      </div>

      {/* Scrollable Body */}
      <div ref={scrollRef} className={`flex-1 overflow-y-auto py-3 space-y-3 ${activeTab === 'script' && scenes.length > 0 ? 'pt-0' : 'px-4'}`}>
        {scenes.length > 0 && <GenerationFeedback {...generation} onStop={generation.stop} />}

        {activeTab === 'script' ? (
          <>
            {target && !scenes.some((scene) => scene.id === target.sceneId) && (
              <p role="status" className="px-4 py-2 text-xs text-text-muted">The linked screenplay scene is unavailable.</p>
            )}
            {/* Scenes & Beats */}
            {scenes.length === 0 ? (
              <div className="rounded-xl border border-dashed border-subtle bg-canvas/40 px-4 py-6 text-center space-y-2.5">
                <div className="mx-auto flex size-8 items-center justify-center rounded-lg bg-card border border-subtle text-text-muted">
                  {generating ? (
                    <Loader2 className="size-4 animate-spin text-text-primary" />
                  ) : (
                    <FileText className="size-4" />
                  )}
                </div>
                {generating ? (
                  <>
                    <div role="status" className="space-y-0.5">
                      <p className="text-xs font-medium text-text-primary">Drafting screenplay…</p>
                      <p className="text-[11px] font-mono text-text-muted">
                        {generation.elapsedSec}s elapsed
                        {generation.timeoutMs ? ` · ${Math.round(generation.timeoutMs / 1000)}s budget` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={generation.stop}
                      className="h-7 px-3 rounded-lg bg-card hover:bg-surface border border-subtle text-[11px] font-mono text-text-muted hover:text-text-primary inline-flex items-center transition"
                    >
                      Stop waiting
                    </button>
                  </>
                ) : (
                  <>
                    <div className="space-y-0.5">
                      <p className="text-xs font-medium text-text-primary">No screenplay scenes yet</p>
                      <p className="text-[11px] text-text-muted">
                        Generate a screenplay draft from your Story node.
                      </p>
                      <GenerationFeedback {...generation} onStop={generation.stop} />
                    </div>
                    <AiActionButton
                      action={writeAction}
                      label={generation.error ? 'Retry Draft from Story' : 'Draft from Story'}
                      busy={generating}
                      size="sm"
                      onClick={() => void handleDraftFromStory()}
                    />
                  </>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (generating) generation.stop();
                    const defaultLocation = Object.values(project.assets ?? {}).find((a) => a.category === 'environment');
                    setScenes([createEmptyScene(0, defaultLocation)]);
                    setSceneIdx(0);
                  }}
                  className="h-7 rounded-lg border border-subtle px-3 text-xs"
                >
                  Write first scene
                </button>
              </div>
            ) : (
              <ScriptPaperVariant
                scenes={scenes}
                sceneIdx={safeSceneIdx}
                projectId={project.id}
                assets={Object.values(project.assets ?? {})}
                preferStoryId={resolveStoryParent()?.id}
                storyFolder={resolveStoryParent()?.title}
                onAssetCreated={(_asset, updatedProject) => {
                  if (updatedProject) onUpdateProject(updatedProject);
                }}
                onAssetCreatePendingChange={(delta) =>
                  setPendingAssetCreates((prev) => Math.max(0, prev + delta))
                }
                onSceneIdxChange={setSceneIdx}
                editingBeatId={editingBeatId}
                focusedBeatId={focusedBeatId}
                onEditingBeatIdChange={setEditingBeatId}
                onUpdateScene={updateScene}
                onUpdateSceneById={updateSceneById}
                onRemoveScene={removeScene}
                onUpdateBeat={updateBeat}
                onUpdateBeatById={updateBeatById}
                onReorderBeat={reorderBeat}
                onRemoveBeat={removeBeat}
                onRefineInstruction={handleRefineScript}
                refining={generating}
                voiceAction={voiceAction}
                generatingVoiceBeatId={generatingVoiceBeatId}
                playingVoiceTakeId={playingVoiceTakeId}
                activeReadBeatId={activeReadBeatId}
                onGenerateVoice={(id, isRegenerate) => handleGenerateVoice(id, isRegenerate)}
                onPlayVoiceTake={(takeId, audioUrl) => void handlePlayVoiceTake(takeId, audioUrl)}
                onStopVoicePlayback={handleStopVoicePlayback}
                onPreferVoiceTake={(elementId, takeId) => void handlePreferVoiceTake(elementId, takeId)}
                onDeleteVoiceTake={(elementId, takeId) => void handleDeleteVoiceTake(elementId, takeId)}
                onDeliveryNoteCommit={(elementId, note) => handleDeliveryNoteCommit(elementId, note)}
              />
            )}
          </>
        ) : null}

        {activeTab === 'assets' && (
          <NodeAssetsTab
            node={node}
            project={project}
            onUpdateProject={onUpdateProject}
            onOpenAsset={onOpenAsset}
          />
        )}
      </div>

      {/* Sticky Body Actions Footer (Script tab when scenes exist) */}
      {activeTab === 'script' && scenes.length > 0 && (
        <div className="shrink-0 px-4 py-1.5 border-t border-subtle bg-surface flex items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1">
            {(['action', 'dialogue', 'silence', 'cue'] as const).map((kind) => (
              <button
                key={kind}
                type="button"
                onClick={() => {
                  const newId = addBeat(safeSceneIdx, kind);
                  setEditingBeatId(newId);
                }}
                className="px-1.5 py-0.5 rounded hover:bg-canvas text-[10px] font-mono text-text-muted hover:text-text-primary inline-flex items-center gap-0.5 transition"
              >
                <Plus className="size-2.5" />
                <span className="capitalize">{kind}</span>
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              const nextIdx = scenes.length;
              const defaultLocation = Object.values(project.assets ?? {}).find((a) => a.category === 'environment');
              setScenes((prev) => [...prev, createEmptyScene(prev.length, defaultLocation)]);
              setEditingBeatId(null);
              setSceneIdx(nextIdx);
            }}
            className="shrink-0 px-2 py-0.5 rounded bg-canvas hover:bg-card border border-subtle text-[10px] font-mono text-text-muted hover:text-text-primary inline-flex items-center gap-1 transition"
          >
            <Plus className="size-2.5" />
            <span>Scene</span>
          </button>
        </div>
      )}

      {/* Refine Bar (Script tab when scenes exist) */}
      {activeTab === 'script' && scenes.length > 0 && (
        <div className="shrink-0 px-4 py-2 border-t border-subtle bg-surface">
          <RefineBar
            mode="refine"
            prompt={refinePrompt}
            onPromptChange={setRefinePrompt}
            placeholder="Steer whole script (e.g. tighten dialogue, add scene)..."
            onSubmit={() => void handleRefineScript()}
            running={generating}
            disabled={!refinePrompt.trim()}
            submitLabel="Refine"
            runningLabel="Refining…"
            aiAction={refineAction}
          />
        </div>
      )}

      {/* Sticky Footer */}
      <div className="shrink-0 flex items-center justify-end gap-2 bg-surface px-4 py-2.5 border-t border-subtle">
        <div className="flex items-center gap-1.5">
          {isDirty ? (
            <>
              <button
                type="button"
                onClick={handleCancel}
                className="h-7 px-2.5 rounded-lg bg-card hover:bg-surface border border-subtle text-[11px] font-mono text-text-muted hover:text-text-primary transition"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={pendingAssetCreates > 0}
                onClick={() => void handleSave()}
                className="h-7 px-2.5 rounded-lg bg-text-primary hover:opacity-90 disabled:opacity-50 text-surface text-[11px] font-mono font-medium inline-flex items-center gap-1 transition"
              >
                <Check className="size-3" />
                <span>Apply</span>
              </button>
            </>
          ) : (
            <span className="text-[11px] font-mono text-text-muted">
              {justApplied ? '✓ Applied' : 'Up to date'}
            </span>
          )}
        </div>
      </div>

      <Dialog
        open={Boolean(pendingCastResolve)}
        onOpenChange={(open) => {
          if (!open && !resolvingCast) setPendingCastResolve(null);
        }}
      >
        <DialogContent>
          <DialogTitle>Match Story Cast to Assets</DialogTitle>
          <DialogDescription>
            Some cast proposals match existing character Assets. Choose whether to reuse an existing character or create a new one.
          </DialogDescription>
          {pendingCastResolve && (
            <div className="space-y-3 py-2">
              {pendingCastResolve.matches.map((match) => {
                const chosen = castChoices[match.proposalName];
                return (
                  <div key={match.proposalName} className="rounded-lg border border-subtle bg-card p-3 space-y-2">
                    <div className="text-xs font-medium text-text-primary">
                      {match.proposalName}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {match.candidates.map((cand) => (
                        <Button
                          key={cand.assetId}
                          type="button"
                          size="sm"
                          variant={chosen === cand.assetId ? 'primary' : 'secondary'}
                          disabled={resolvingCast}
                          onClick={() =>
                            setCastChoices((prev) => ({ ...prev, [match.proposalName]: cand.assetId }))
                          }
                        >
                          Use {cand.name}
                        </Button>
                      ))}
                      <Button
                        type="button"
                        size="sm"
                        variant={chosen === 'new' ? 'primary' : 'secondary'}
                        disabled={resolvingCast}
                        onClick={() =>
                          setCastChoices((prev) => ({ ...prev, [match.proposalName]: 'new' }))
                        }
                      >
                        Create new
                      </Button>
                    </div>
                  </div>
                );
              })}
              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={resolvingCast}
                  onClick={() => setPendingCastResolve(null)}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  disabled={
                    resolvingCast ||
                    pendingCastResolve.matches.some((m) => !castChoices[m.proposalName])
                  }
                  onClick={() => void handleResolveCast()}
                >
                  {resolvingCast ? 'Resolving…' : 'Confirm & bind'}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
      <SceneRemovalDialog
        candidates={removalCandidates}
        busy={savingRemoval}
        onCancel={() => setRemovalCandidates(null)}
        onConfirm={(removedScenes) => void handleConfirmRemoval(removedScenes)}
      />
    </div>
  );
};
