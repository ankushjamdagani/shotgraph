import { resolvePlan } from '../domain/shotPlan.js';
import { currentGenerationRehearsal, resolveGenerationAssets } from './rehearsalContext.js';
import { effectiveTreatment } from './directorSequence.js';
import type { FilmProject } from './projectService.js';

export function shotGenerationBrief(project: FilmProject, shotId: string) {
  const shot = project.nodes[shotId];
  if (shot?.stage !== 'shot') return undefined;
  const { previs, plan: panel, scene } = resolvePlan(project, shot.id) ?? {};
  const script = project.nodes[scene?.parentId ?? ''];
  const story = project.nodes[script?.parentId ?? ''];
  const screenplay = script?.artifacts.scenes?.find(item => item.id === scene?.artifacts.scriptSceneId);
  const approved = shot.sourceRehearsal?.context;
  const assets = resolveGenerationAssets(project, shot).map(asset => ({
    id: asset.id, name: asset.name, variantId: asset.variantId, variant: asset.variantLabel,
    reference: asset.mediaUrl, viaNodeId: asset.viaNodeId,
  }));
  const planBeatIds = new Set(panel?.beatIds ?? []);
  const rawPerformance = (screenplay?.elements ?? []).flatMap(beat => {
    const inShot = planBeatIds.has(beat.id);
    switch (beat.kind) {
      case 'action': return [{ id: beat.id, kind: beat.kind as string, text: beat.description, detail: undefined, inShot }];
      case 'dialogue': return [{ id: beat.id, kind: beat.kind as string, text: `${beat.speaker} · ${beat.line}`, detail: [beat.voice?.deliveryNote, beat.delivery].filter(Boolean).join(' · ') || undefined, inShot }];
      case 'silence': return [{ id: beat.id, kind: beat.kind as string, text: beat.beatNote, detail: undefined, inShot }];
      case 'cue': return [{ id: beat.id, kind: beat.cueType as string, text: beat.description, detail: undefined, inShot }];
      default: return [];
    }
  });
  const selectedBeatIds = shot.shotPerformanceBeatIds ?? rawPerformance.filter(beat => beat.inShot && beat.kind === 'dialogue').map(beat => beat.id);
  const selectedSet = new Set(selectedBeatIds);
  const performance = rawPerformance.map(beat => ({ ...beat, on: selectedSet.has(beat.id) }));
  return {
    selectedBeatIds,
    action: approved?.panel.action || panel?.action || '',
    extraDirection: shot.extraDirection ?? '',
    story: story && { id: story.id, title: story.title, payoff: story.artifacts.payoff },
    scene: approved ? { id: scene?.id, title: approved.scene.title, objective: approved.scene.objective } : scene && { id: scene.id, title: screenplay?.slugline ?? scene.title, objective: screenplay?.objective },
    plan: panel && { id: panel.id, label: panel.label, reference: shot.sourceRehearsal?.referenceUrl },
    rehearsal: shot.sourceRehearsal && { id: shot.sourceRehearsal.id, current: shot.sourceRehearsal.id === currentGenerationRehearsal(project, previs, panel?.id)?.id, blockingCount: shot.sourceRehearsal.blocking?.objects.length ?? 0 },
    camera: shot.sourceRehearsal?.camera ?? shot.shotContextOverrides,
    direction: effectiveTreatment(project, shot),
    durationSec: shot.sourceRehearsal?.durationSec ?? shot.plannedDurationSec,
    assets,
    performance,
  };
}

export type ShotGenerationBrief = NonNullable<ReturnType<typeof shotGenerationBrief>>;

export function selectedShotPerformance(brief: ShotGenerationBrief | undefined) {
  return (brief?.performance ?? []).filter(beat => beat.on);
}
