import { resolvePlan } from '../domain/shotPlan.js';
import { currentGenerationRehearsal, resolveGenerationAssets } from './rehearsalContext.js';
import { effectiveTreatment } from './directorSequence.js';
import type { FilmProject } from './projectService.js';

export function shotGenerationBrief(project: FilmProject, shotId: string) {
  const shot = project.nodes[shotId];
  if (shot?.stage !== 'shot') return undefined;
  const { previs, plan: panel, scene } = resolvePlan(project.nodes, shot.id) ?? {};
  const script = project.nodes[scene?.parentId ?? ''];
  const story = project.nodes[script?.parentId ?? ''];
  const screenplay = script?.artifacts.scenes?.find(item => item.id === scene?.artifacts.scriptSceneId);
  const approved = shot.sourceRehearsal?.context;
  const assets = resolveGenerationAssets(project, shot).map(asset => ({
    id: asset.id, name: asset.name, variantId: asset.variantId, variant: asset.variantLabel,
    reference: asset.mediaUrl, viaNodeId: asset.viaNodeId,
  }));
  const selectedBeatIds = shot.shotPerformanceBeatIds ?? [];
  return {
    selectedBeatIds,
    action: shot.prompt || panel?.action || '',
    /** `plan` while the Shot follows its shot plan's action; `edited` once someone rewrote it for this Shot. */
    actionSource: shot.prompt && shot.prompt !== panel?.action ? 'edited' as const : 'plan' as const,
    planAction: panel?.action ?? '',
    story: story && { id: story.id, title: story.title, payoff: story.artifacts.payoff },
    scene: approved ? { id: scene?.id, title: approved.scene.title, objective: approved.scene.objective } : scene && { id: scene.id, title: screenplay?.slugline ?? scene.title, objective: screenplay?.objective },
    plan: panel && { id: panel.id, label: panel.label, reference: shot.sourceRehearsal?.referenceUrl },
    rehearsal: shot.sourceRehearsal && { id: shot.sourceRehearsal.id, current: shot.sourceRehearsal.id === currentGenerationRehearsal(project, previs, panel?.id)?.id, blockingCount: shot.sourceRehearsal.blocking?.objects.length ?? 0 },
    camera: shot.sourceRehearsal?.camera ?? shot.shotContextOverrides,
    direction: effectiveTreatment(project, shot),
    durationSec: shot.sourceRehearsal?.durationSec ?? shot.plannedDurationSec,
    assets,
    performance: (screenplay?.elements ?? []).flatMap(beat => {
      switch (beat.kind) {
        case 'action': return [{ id: beat.id, kind: beat.kind as string, text: beat.description, detail: undefined }];
        case 'dialogue': return [{ id: beat.id, kind: beat.kind as string, text: `${beat.speaker} · ${beat.line}`, detail: [beat.voice?.deliveryNote, beat.delivery].filter(Boolean).join(' · ') || undefined }];
        case 'silence': return [{ id: beat.id, kind: beat.kind as string, text: beat.beatNote, detail: undefined }];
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
