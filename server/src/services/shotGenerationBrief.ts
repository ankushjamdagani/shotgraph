import { resolvePlan } from '../domain/shotPlan.js';
import { currentGenerationRehearsal, resolveGenerationAssets } from './rehearsalContext.js';
import { effectiveDirection } from './directorSequence.js';
import { resolveLineVoiceSettings } from '../domain/voiceContracts.js';
import type { FilmProject } from './projectService.js';

export function shotGenerationBrief(project: FilmProject, shotId: string) {
  const shot = project.nodes[shotId];
  if (shot?.stage !== 'shot') return undefined;
  const previs = project.nodes[shot.parentId ?? ''];
  const resolved = previs?.stage === 'previs' ? resolvePlan(project.nodes, previs.id) : undefined;
  const board = resolved?.planOwner ?? project.nodes[previs?.parentId ?? ''];
  const panel = resolved?.plan;
  const scene = project.nodes[board?.parentId ?? ''];
  const script = project.nodes[scene?.parentId ?? ''];
  const story = project.nodes[script?.parentId ?? ''];
  const screenplay = script?.artifacts.scenes?.find(item => item.id === scene?.artifacts.scriptSceneId);
  const voice = Object.values(project.nodes).find(node => {
    const source = node.voiceController?.source;
    return source?.mode === 'linked-scene' && source.sceneNodeId === scene?.id;
  });
  const approved = shot.sourceRehearsal?.context;
  const assets = resolveGenerationAssets(project, shot).map(asset => ({
    id: asset.id, name: asset.name, variantId: asset.variantId, variant: asset.variantLabel,
    reference: asset.mediaUrl, viaNodeId: asset.viaNodeId,
  }));
  const selectedBeatIds = shot.shotPerformanceBeatIds ?? [];
  return {
    selectedBeatIds,
    action: shot.prompt || panel?.beat || '',
    story: story && { id: story.id, title: story.title, payoff: story.artifacts.payoff },
    scene: approved ? { id: scene?.id, title: approved.scene.title, objective: approved.scene.objective } : screenplay && { id: scene.id, title: screenplay.slugline, objective: screenplay.objective },
    storyboard: panel && { id: panel.id, label: panel.label, dialogueCue: approved ? approved.panel.dialogueCue : panel.dialogueCue, reference: shot.sourceRehearsal?.referenceUrl },
    rehearsal: shot.sourceRehearsal && { id: shot.sourceRehearsal.id, current: shot.sourceRehearsal.id === currentGenerationRehearsal(project, previs)?.id, blockingCount: shot.sourceRehearsal.blocking?.objects.length ?? 0 },
    camera: shot.sourceRehearsal?.camera,
    direction: effectiveDirection(project, shot),
    durationSec: shot.sourceRehearsal?.durationSec,
    assets,
    performance: (screenplay?.elements ?? []).flatMap(beat => {
      const line = voice?.voiceController?.lines?.find(entry => entry.elementId === beat.id);
      switch (beat.kind) {
        case 'action': return [{ id: beat.id, kind: beat.kind as string, text: beat.description, detail: undefined }];
        case 'dialogue': return [{ id: beat.id, kind: beat.kind as string, text: `${beat.speaker} · ${beat.line}`, detail: [line && voice?.voiceController ? resolveLineVoiceSettings(voice.voiceController.settings, line, project.assets).directionText : undefined, line?.parenthetical || beat.delivery].filter(Boolean).join(' · ') || undefined }];
        case 'silence': return [{ id: beat.id, kind: beat.kind as string, text: beat.beatNote, detail: line?.pauseSec === undefined ? undefined : `${line.pauseSec}s` }];
        case 'cue': return [{ id: beat.id, kind: beat.cueType as string, text: beat.description, detail: undefined }];
        default: return [];
      }
    }),
  };
}

export type ShotGenerationBrief = NonNullable<ReturnType<typeof shotGenerationBrief>>;

export function selectedShotPerformance(brief: ShotGenerationBrief | undefined) {
  const selection = new Set(brief?.selectedBeatIds ?? []);
  return (brief?.performance ?? []).filter(beat => selection.has(beat.id));
}
