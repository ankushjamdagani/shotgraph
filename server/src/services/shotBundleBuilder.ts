import { cameraViewpointSubject, effectivePlan } from '../domain/reframe.js';
import { approvedCameraOf, shotCameraOf } from '../domain/shotCameras.js';
import { previsAt } from '../domain/shotSet.js';
import { treatmentPhrases } from '../domain/treatmentPrompt.js';
import { shotApprovalState } from './frameFreshness.js';
import { resolvePlan } from '../domain/shotPlan.js';
import { viewpointWords } from '../domain/storyboard.js';
import { cameraReport, cameraReportText } from '../domain/cameraReport.js';
// Builds the provider-neutral ShotBundle for a Shot node from the project graph, and stores it by content hash.
import { createHash } from 'node:crypto';
import { styleConflictLookTexts } from './styleConflictInputs.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import { canonicalAspectRatio } from '../domain/aspectRatio.js';
import { treatmentReferences, effectiveTreatment } from '../domain/treatment.js';
import {
  SHOT_BUNDLE_VERSION, shotBundleSchema, stableStringify, stripCoordinates,
  type BundleCameraDirection, type BundleIntensity, type BundleReference, type BundleReferenceRole,
  type BundleSource, type ShotBundle,
} from '../domain/shotBundle.js';
import { approvedKeyframes, shotBundleGaps, shotCutDurationSec } from '../domain/shotBundleReadiness.js';
import { moveDirection } from '../domain/rehearsalIntent.js';
import { defaultApertureForLens, lookMeaning, travelMeaning, shotSpecFromPanel, specAperture, type ShotSpec, type SpecMove, type SpecShotSize } from '../domain/shotSpec.js';
import { atomicWrite, containedPath } from './fileSafety.js';
import { withSpan, recordInput, recordOutput, ATTR } from '../observability/trace.js';
import type { FilmProject } from './projectService.js';
import { rehearsalCameraWords, rehearsalCameraYawDeg, rehearsalMotion, resolveGenerationAssets } from './rehearsalContext.js';
import { describeLightRig } from '../domain/lightingRig.js';
import {
  formatActionMarkPromptLine, planGenerationTiming, resolveGeneratedActionMarks, resolveProjectHandles,
} from '../domain/generationTiming.js';
import { selectedShotPerformance, shotGenerationBrief } from './shotGenerationBrief.js';
import { negativeStyleConflicts } from '../domain/styleConflicts.js';

/** Video models have a floor on clip length (about 3 to 5 s); a bundle asks for at least this much. */
export const MIN_GENERATE_SEC = 3;

export interface BuildShotBundleOptions {
  seed?: number;
  variations?: number;
  /** Cut window within the generated clip; defaults to the whole planned duration from 0. */
  trim?: { inSec: number; outSec: number };
}

export interface ShotBundleBuild {
  /** Absent while a blocker stands in the way (no approved keyframe above all). */
  bundle?: ShotBundle;
  blockers: string[];
  warnings: string[];
}

const SIZE_WORDS: Record<SpecShotSize, string> = {
  EWS: 'extreme wide shot', WS: 'wide shot', MS: 'medium shot', MCU: 'medium close-up', CU: 'close-up',
  ECU: 'extreme close-up', Insert: 'insert shot of a detail',
};

const DEFAULT_INTENSITY: Record<SpecMove, BundleIntensity | undefined> = {
  static: undefined, push_in: 'subtle', pull_out: 'subtle', tracking: 'moderate',
  pan_left: 'moderate', pan_right: 'moderate', tilt_up: 'moderate', tilt_down: 'moderate', crane_up: 'moderate', crane_down: 'moderate',
  handheld: 'moderate', whip_pan: 'strong', crash_zoom: 'strong', chase: 'strong', orbit: 'moderate', dolly_zoom: 'moderate',
};
const SPEED_INTENSITY = { slow_cinematic: 'subtle', normal: 'moderate', high_energy: 'strong', time_lapse: 'strong' } as const;
const STRENGTH: Record<BundleIntensity, number> = { subtle: 0.3, moderate: 0.5, strong: 0.75 };

const MOVE_WORDS: Record<SpecMove, string> = {
  static: 'locked-off, static camera', push_in: 'push in', pull_out: 'pull out', tracking: 'tracking shot',
  pan_left: 'pan left', pan_right: 'pan right', tilt_up: 'tilt up', tilt_down: 'tilt down', crane_up: 'crane up', crane_down: 'crane down',
  handheld: 'handheld camera', whip_pan: 'whip pan', crash_zoom: 'crash zoom', chase: 'chase camera',
  orbit: 'orbit around the subject', dolly_zoom: 'dolly zoom',
};
const INTENSITY_WORDS: Record<BundleIntensity, string> = { subtle: 'slow', moderate: '', strong: 'fast' };
const DIRECTION_WORDS: Record<BundleCameraDirection, string> = {
  left: 'to the left', right: 'to the right', up: 'upward', down: 'downward', in: 'toward the subject', out: 'away from the subject',
  clockwise: 'clockwise', counterclockwise: 'counterclockwise',
};

const categoryRole = (category: string | undefined): BundleReferenceRole =>
  category === 'character' ? 'character' : category === 'environment' ? 'environment' : 'object';
const ROLE_ORDER: Record<BundleReferenceRole, number> = { character: 0, object: 1, environment: 2, style: 3 };

function sentences(text: string): string[] {
  return text.replace(/\bComposition:.*$/gim, '').split(/(?<=[.!?])\s+|\n+/).map(part => part.trim()).filter(Boolean);
}

function cameraDirection(spec: ShotSpec, screenWords: string | undefined): BundleCameraDirection | undefined {
  switch (spec.movement) {
    case 'push_in': case 'crash_zoom': return 'in';
    case 'pull_out': return 'out';
    case 'orbit': return 'clockwise';
    case 'tracking': case 'chase': case 'whip_pan':
      return screenWords?.includes('screen-left') ? 'left' : screenWords?.includes('screen-right') ? 'right' : undefined;
    default: return moveDirection(spec.movement);
  }
}

function cameraSentence(spec: ShotSpec, move: ShotBundle['motion']['camera'], aperture: string, words?: ReturnType<typeof rehearsalCameraWords>, shakes = false): string {
  const stop = Number(aperture.replace('f/', ''));
  // Ultra-wide lenses hold focus at any practical stop; never promise a shallow look there.
  const wide = spec.lensMm !== undefined && spec.lensMm <= 24;
  const depth = wide || stop >= 5.6 ? 'deep focus' : stop <= 2.8 ? 'shallow depth of field' : undefined;
  const moveText = move.move === 'path' ? words?.cameraMoveWords : move.locked
    ? MOVE_WORDS.static
    : [INTENSITY_WORDS[move.intensity ?? 'moderate'], MOVE_WORDS[move.move], move.direction && !moveDirection(move.move) ? DIRECTION_WORDS[move.direction] : '']
      .filter(Boolean).join(' ');
  const base = [
    viewpointWords({ seenFrom: spec.viewpoint === 'ots' ? 'shoulder' : spec.viewpoint === 'pov' ? 'eyes' : undefined }, spec.viewpointSubject),
    spec.projection === 'fisheye' ? 'fisheye lens, strong barrel distortion' : undefined,
    words?.cameraElevation.toLowerCase(),
    spec.shotSize ? SIZE_WORDS[spec.shotSize] : undefined,
    spec.lensMm ? `${spec.lensMm}mm lens` : undefined,
    depth,
    moveText,
    shakes && move.move !== 'handheld' ? 'handheld' : undefined,
    spec.travel ? `travel: ${travelMeaning(spec.travel)}` : undefined,
    spec.lookTarget ? `look target: ${spec.lookTarget}` : undefined,
    spec.look ? `look: ${lookMeaning(spec.look)}` : undefined,
  ].filter(Boolean).join(', ') + '.';
  return base;
}

export function buildShotBundle(project: FilmProject, shotId: string, options: BuildShotBundleOptions = {}): ShotBundleBuild {
  const shot = project.nodes[shotId];
  if (shot?.stage !== 'shot') return { blockers: ['Shot not found.'], warnings: [] };
  const blockers: string[] = [];
  const warnings: string[] = [];

  const found = resolvePlan(project, shot.id);
  for (const gap of shotBundleGaps(project, shot, shotApprovalState(project, shot).status)) {
    if (gap.code === 'keyframe_not_current' || gap.code === 'no_panel' || gap.code === 'no_keyframe' || gap.code === 'keyframe_missing_image') blockers.push(gap.message);
    else warnings.push(gap.message);
  }
  if (!found) return { blockers, warnings };
  const { planOwner: board, plan: panel } = found;
  const keyframes = approvedKeyframes(shot);
  if (!keyframes?.start.mediaUrl || blockers.length) return { blockers, warnings };

  const rehearsal = shot.sourceRehearsal;
  const previs = found.previs;
  const counting = shotCameraOf(project, previs, panel.id);
  const approvedRehearsalId = approvedCameraOf(project, previs, panel.id)?.approvedRehearsal?.id;
  const words = rehearsal && rehearsalCameraWords(rehearsal);
  const effective = effectivePlan(panel, rehearsal?.camera, rehearsal?.durationSec);
  const spec = shotSpecFromPanel(effective, {
    lens: rehearsal?.camera.lensFocalLength, aperture: rehearsal?.camera.aperture,
    viewpointSubject: cameraViewpointSubject(project.assets, effective, rehearsal?.blocking) });
  const aperture = rehearsal?.camera.aperture ?? specAperture(spec) ?? defaultApertureForLens(spec.lensMm);
  const scene = board;
  const sceneId = shot.sceneId ?? scene?.sceneId;
  const brief = shotGenerationBrief(project, shotId);
  const performance = selectedShotPerformance(brief);
  const direction = effectiveTreatment(project, shot);
  const panelSource = (field: string): BundleSource => ({ nodeId: board.id, stage: 'scene', path: `shotList[${panel.id}].${field}` });

  const frameSource = (path: string): BundleSource => ({ nodeId: shot.id, stage: 'shot', path });
  const frameImage = (frame: NonNullable<typeof keyframes>['start']) => ({ url: frame.mediaUrl, frameId: frame.id, planId: panel.id, nodeId: shot.id });
  const provenance: ShotBundle['provenance'] = {
    'images.startFrame': frameSource(`keyframes.takes[${keyframes.start.id}]`),
  };
  if (keyframes.end) provenance['images.endFrame'] = frameSource(`keyframes.takes[${keyframes.end.id}]`);
  for (const frame of [keyframes.start, keyframes.end]) {
    if (!frame) continue;
    const composition = frame.compositionSource;
    const label = frame === keyframes.start ? 'start' : 'end';
    if (!composition) warnings.push(`The approved ${label} keyframe was not drawn over a previs render, so its composition is not tied to the rehearsal.`);
    else if (approvedRehearsalId && composition.rehearsalId !== approvedRehearsalId)
      warnings.push(`The approved ${label} keyframe was drawn over an older rehearsal than the one now approved.`);
  }

  // References: every asset variant in the shot that has an image, characters first, then the Treatment's reference images in order.
  const assetReferences: BundleReference[] = resolveGenerationAssets(project, shot)
    .flatMap(asset => asset.mediaUrl ? [{
      source: 'asset' as const,
      assetId: asset.id, variantId: asset.variantId, name: asset.name, url: asset.mediaUrl,
      role: categoryRole(project.assets?.[asset.id]?.category),
      via: asset.viaNodeId,
    }] : [])
    .sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role])
    .map(({ via, ...reference }, index) => {
      provenance[`images.references[${index}]`] = { nodeId: via, stage: 'asset', path: `assets[${reference.assetId}].variants[${reference.variantId}]` };
      return reference;
    });

  const styleResult = treatmentReferences(project, shot);
  const styleReferences: BundleReference[] = styleResult.treatmentNodeId
    ? styleResult.images.map((frame, i) => {
        const index = assetReferences.length + i;
        provenance[`images.references[${index}]`] = {
          nodeId: styleResult.treatmentNodeId!,
          stage: 'treatment',
          path: `images[${frame.id}]`,
        };
        return {
          source: 'treatmentImage' as const,
          treatmentNodeId: styleResult.treatmentNodeId!,
          imageId: frame.id,
          name: `Look image ${i + 1}`,
          url: frame.path,
          role: 'style' as const,
        };
      })
    : [];

  const references: BundleReference[] = [...assetReferences, ...styleReferences];

  // Motion.
  const duration = shotCutDurationSec(project, shot, panel) ?? 4;
  const fps = rehearsal?.fps ?? project.fps;
  const requestedHandles = resolveProjectHandles(project.handles);
  const cut = options.trim ? options.trim.outSec - options.trim.inSec : duration;
  if (!(cut > 0)) {
    blockers.push('The trim window has no length.');
    return { blockers, warnings };
  }
  const planned = planGenerationTiming({
    cutSec: cut,
    handles: requestedHandles,
    rule: { kind: 'range', min: MIN_GENERATE_SEC, max: 300, step: 0.001 },
    fps,
  });
  if (!planned.ok) {
    blockers.push(planned.error);
    return { blockers, warnings };
  }
  warnings.push(...planned.warnings);
  const trim = options.trim ?? planned.trim;
  const effectiveHeadSec = options.trim ? options.trim.inSec : planned.headSec;
  const rawActionMarks = rehearsal?.actionMarks ?? counting?.actionMarks;
  const actionMarks = resolveGeneratedActionMarks(rawActionMarks, effectiveHeadSec);
  const lead = rehearsalMotion(rehearsal);
  const leadWords = lead[0]?.words;
  const cameraShake = rehearsal ? (rehearsal.blocking?.camera?.shake ?? 0) : (spec.movement === 'handheld' ? 0.3 : 0);
  const shakes = cameraShake > 0;
  const bundleMove: SpecMove = spec.movement === 'handheld' && !shakes ? 'static'
    : spec.movement === 'static' && shakes ? 'handheld'
    : spec.movement;
  const speed = shot.shotContextOverrides?.motionSpeed;
  const intensity: BundleIntensity | undefined = words?.cameraMoveWords || bundleMove === 'static' ? undefined
    : speed && speed !== 'normal' ? SPEED_INTENSITY[speed] : DEFAULT_INTENSITY[bundleMove];
  const camera: ShotBundle['motion']['camera'] = words?.cameraMoveWords ? { move: 'path', locked: false } : {
    move: bundleMove,
    ...(cameraDirection(spec, leadWords) ? { direction: cameraDirection(spec, leadWords) } : {}),
    ...(intensity ? { intensity } : {}),
    locked: bundleMove === 'static',
  };
  provenance['motion.camera'] = words?.cameraMoveWords
    ? { nodeId: shot.id, stage: 'shot', path: 'sourceRehearsal.camera.path' }
    : panelSource('movement,look');
  const approvedBeat = rehearsal?.context?.panel.action ?? panel.action;
  const beatSentences = sentences(approvedBeat || shot.prompt || '');
  const performedActions = performance.filter(beat => beat.kind === 'action').map(beat => beat.text);
  const motionWords = lead.map(({ name, words }) => `${name} moves ${words}`);
  const [main = shot.title, ...rest] = beatSentences.length ? beatSentences : performedActions;
  // The beat's own sentences can be simultaneous, so they stay prose; only actions beyond the beat are "then".
  const extraActions = (beatSentences.length ? performedActions : []).filter(text => !beatSentences.includes(text));
  const then = [...new Set([...rest, ...extraActions, ...motionWords])].map(stripCoordinates).filter(Boolean);
  provenance['motion.action'] = rehearsal?.context ? panelSource('action') : { nodeId: shot.id, stage: 'shot', path: 'prompt' };
  provenance['motion.cutDurationSec'] = { nodeId: shot.id, stage: 'shot', path: rehearsal ? 'sourceRehearsal.durationSec' : 'plannedDurationSec' };
  provenance['motion.trim'] = { nodeId: shot.id, stage: 'shot', path: options.trim ? 'request.trim' : 'handles + cutDurationSec' };
  provenance['motion.handles'] = { stage: 'project', path: 'handles' };
  if (actionMarks.length) provenance['motion.actionMarks'] = { nodeId: previs?.id, stage: 'previs', path: `previsShots.${panel.id}.actionMarks` };
  const clips = rehearsal?.clips;
  if (rehearsal && clips) {
    provenance['motion.reference'] = { nodeId: shot.id, stage: 'shot', path: 'sourceRehearsal.clips' };
  } else if (rehearsal) {
    warnings.push('This shot has no move clip yet. Capture it in Previs so a video model can follow the move.');
  }
  const aspectRatio = canonicalAspectRatio(rehearsal?.aspectRatio) ?? canonicalAspectRatio(panel.aspectRatio)
    ?? canonicalAspectRatio(project.aspectRatio) ?? '16:9';
  provenance['motion.aspectRatio'] = { nodeId: shot.id, stage: 'shot', path: 'sourceRehearsal.aspectRatio' };

  // Text.
  const assets = resolveGenerationAssets(project, shot).slice(0, 6);
  const characters = assets.filter(asset => project.assets?.[asset.id]?.category === 'character');
  const isEnvironment = (asset: { id: string }) => project.assets?.[asset.id]?.category === 'environment';
  const subjectAssets = [...characters, ...assets.filter(asset => !characters.includes(asset) && !isEnvironment(asset))];
  const environmentAssets = assets.filter(isEnvironment);
const treatment = (project.styleTokens?.imageTreatment as { renderStyle?: string } | undefined)?.renderStyle;
  for (const conflict of negativeStyleConflicts(project.styleTokens?.negativeConstraints as string[] | undefined, styleConflictLookTexts(project, shot.id).lookTexts)) {
    warnings.push(`The style's negative constraints include "${conflict.negative}", which describes the look this film asks for (${conflict.shared.join(', ')}). Every prompt tells the model to avoid it; move it out of the negatives in Project Style.`);
  }
  if (!subjectAssets.length) warnings.push('No character or object assets are linked to this shot, so the subject is described only by the keyframe and the beat. Faces and wardrobe may drift between shots.');
  const normalized = (text: string | undefined) => (text ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const sentenceJoin = (parts: Array<string | undefined>) =>
    parts.map(part => part?.trim().replace(/[.;\s]+$/, '')).filter(Boolean).join('. ');
  const environment = rehearsal?.context?.scene.environment;
  // A shot drawn straight from its keyframe has no rehearsal: describe the live scene's rig, scene-relative. A camera nobody approved has no say.
  const lightRig = rehearsal?.context ? environment?.lightRig : previs && previsAt(previs, panel.locationId).lightRig;
  const extraDirection = shot.extraDirection?.trim() || undefined;
  const sections: ShotBundle['text']['sections'] = {
    subject: stripCoordinates(subjectAssets.map(asset => [asset.name, [asset.coreDescription, asset.variantDescription].filter(Boolean).join(', ')].filter(Boolean).join(': ')).join('; ')),
    action: stripCoordinates(sentenceJoin([
      main,
      ...rest.map(text => beatSentences.length ? text : `Then ${text.charAt(0).toLowerCase()}${text.slice(1)}`),
      extraDirection,
      ...extraActions.map(text => `Then ${text.charAt(0).toLowerCase()}${text.slice(1)}`),
      motionWords.length ? `Screen direction: ${motionWords.join('; ')}` : undefined,
      ...actionMarks.map(mark => formatActionMarkPromptLine(mark)),
    ]).replace(/\s+/g, ' ') + '.'),
    camera: cameraSentence(spec, camera, aperture, words, shakes),
    environment: stripCoordinates(sentenceJoin([
      ...(environment?.location ? [] : environmentAssets.map(asset => [asset.name, asset.coreDescription].filter(Boolean).join(': '))),
      environment?.location, environment?.timeAndWeather, environment?.practicals && `Practical lights in the set: ${environment.practicals}`,
      lightRig && `Light rig: ${describeLightRig(lightRig, rehearsal ? rehearsalCameraYawDeg(rehearsal) : undefined)}`,
    ])),
    style: stripCoordinates([
      ...treatmentPhrases(direction).filter(({ field }) => field !== 'pace' && field !== 'avoid').map(({ text }) => text),
      treatment && !normalized(direction.lookWords).includes(normalized(treatment)) && `${treatment.replace(/_/g, ' ')} rendering`,
    ].filter(Boolean).join('; ')),
  };
  provenance['text.sections.subject'] = { stage: 'asset', path: 'resolveGenerationAssets(shot)', note: assets.map(asset => asset.id).join(',') };
  provenance['text.sections.action'] = extraDirection
    ? { ...provenance['motion.action']!, note: 'Includes shot extraDirection' }
    : provenance['motion.action']!;
  provenance['text.sections.camera'] = words?.cameraMoveWords ? provenance['motion.camera'] : panelSource('shotSize,lens,movement,look,lookTarget,travel');
  provenance['text.sections.environment'] = { nodeId: scene?.id, stage: 'scene', path: 'artifacts.environment', note: lightRig ? `light rig from Previs ${previs?.id ?? ''}`.trim() : undefined };
  provenance['text.sections.style'] = { stage: 'treatment', path: 'effectiveTreatment(shot)' };
  const negative = [...new Set(['text, watermark, subtitles, logo', ...(direction.avoid ?? []),
    ...assets.map(asset => project.assets?.[asset.id]?.negativeGuards ?? '')].filter(Boolean))].join(', ');
  provenance['text.negative'] = { stage: 'treatment', path: 'effectiveTreatment(shot).avoid + asset.negativeGuards' };

  // Audio: the first selected dialogue line, with the speaker's voice sample when the asset has one.
  const dialogue = performance.find(beat => beat.kind === 'dialogue');
  let audio: ShotBundle['audio'];
  if (dialogue) {
    const [speaker, ...line] = dialogue.text.split(' · ');
    const speakerAsset = Object.values(project.assets ?? {}).find(asset => asset.name.toLowerCase() === speaker?.trim().toLowerCase());
    audio = {
      dialogue: line.join(' · ').trim(), ...(speaker?.trim() ? { speaker: speaker.trim() } : {}),
      ...(speakerAsset ? { voiceRef: { assetId: speakerAsset.id, ...(speakerAsset.voiceProfile?.sampleAudioUrl ? { sampleAudioUrl: speakerAsset.voiceProfile.sampleAudioUrl } : {}) } } : {}),
    };
    provenance.audio = { nodeId: shot.id, stage: 'shot', path: `shotPerformanceBeatIds[${dialogue.id}]` };
  }

  if (blockers.length) return { blockers, warnings };
  const report = cameraReport(rehearsal);
  const cameraNotes = report ? cameraReportText(report) : undefined;
  const body: Omit<ShotBundle, 'hash'> = {
    version: SHOT_BUNDLE_VERSION,
    shotId,
    ...(sceneId ? { sceneId } : {}),
    images: {
      startFrame: frameImage(keyframes.start),
      ...(keyframes.end?.mediaUrl ? { endFrame: frameImage(keyframes.end) } : {}),
      references,
    },
    motion: {
      action: { main: stripCoordinates(main), then },
      camera,
      cutDurationSec: Number(cut.toFixed(3)),
      generateDurationSec: planned.generateSec,
      trim: { inSec: Number(trim.inSec.toFixed(3)), outSec: Number(trim.outSec.toFixed(3)) },
      handles: {
        requested: requestedHandles,
        effective: { headSec: planned.headSec, tailSec: planned.tailSec },
      },
      ...(actionMarks.length ? { actionMarks } : {}),
      // For the crew and the edit (DP notes, Blender handoff); kept out of model prompts, which cannot use metres.
      ...(cameraNotes ? { cameraReport: cameraNotes } : {}),
      ...(rehearsal && clips ? {
        reference: {
          standInsUrl: clips.standInsUrl,
          cleanUrl: clips.cleanUrl,
          rehearsalId: rehearsal.id,
          durationSec: clips.durationSec,
          fps: clips.fps,
        },
      } : {}),
      fps,
      aspectRatio,
    },
    text: { sections, negative },
    controls: {
      ...(options.seed !== undefined ? { seed: options.seed } : {}),
      ...(intensity && !camera.locked ? { motionStrength: STRENGTH[intensity] } : {}),
      variations: options.variations ?? 1,
    },
    ...(audio ? { audio } : {}),
    provenance,
  };
  const hash = createHash('sha256').update(stableStringify(body)).digest('hex').slice(0, 16);
  const bundle = shotBundleSchema.parse({ ...body, hash });
  return { bundle, blockers, warnings };
}

// ---- Storage ---------------------------------------------------------------------------------------------------

const segment = (value: string) => value.replace(/[^a-zA-Z0-9_-]/g, '_');
export const bundleRelativePath = (shotId: string, hash: string) => path.posix.join('.studio', 'bundles', segment(shotId), `${segment(hash)}.json`);

/** Writes the bundle once, by hash: the same content is the same file. Returns the project-relative path. */
export async function storeShotBundle(project: Pick<FilmProject, 'projectRoot'>, bundle: ShotBundle): Promise<string> {
  const relative = bundleRelativePath(bundle.shotId, bundle.hash);
  const absolute = containedPath(project.projectRoot, relative);
  await fs.mkdir(path.dirname(absolute), { recursive: true });
  const exists = await fs.access(absolute).then(() => true, () => false);
  if (!exists) await atomicWrite(absolute, JSON.stringify(bundle, null, 2));
  return relative;
}

export async function loadShotBundle(project: Pick<FilmProject, 'projectRoot'>, shotId: string, hash: string): Promise<ShotBundle | undefined> {
  try {
    const raw = await fs.readFile(containedPath(project.projectRoot, bundleRelativePath(shotId, hash)), 'utf8');
    const parsed = shotBundleSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

/** The most recent earlier bundle recorded on one of the shot's Takes, for the "what changed" diff. */
export async function previousTakeBundle(project: FilmProject, shotId: string, exceptHash: string) {
  const takes = Object.values(project.nodes)
    .filter(node => node.stage === 'footage' && (node.shotId === shotId || node.parentId === shotId) && typeof node.artifacts.metadata?.bundleHash === 'string'
      && node.artifacts.metadata.bundleHash !== exceptHash)
    .sort((a, b) => (b.metadata.createdAt ?? '').localeCompare(a.metadata.createdAt ?? ''));
  for (const take of takes) {
    const bundle = await loadShotBundle(project, shotId, take.artifacts.metadata!.bundleHash as string);
    if (bundle) return { takeId: take.id, bundle };
  }
  return undefined;
}

/**
 * Builds, stores and traces a bundle. The `video.bundle` span carries the bundle with its images as content-hashed
 * path references (never inline pixels), so Langfuse and the local trace show exactly what would be sent.
 */
export async function buildAndStoreShotBundle(project: FilmProject, shotId: string, options: BuildShotBundleOptions = {}) {
  return withSpan('video.bundle', 'stage', { [ATTR.nodeId]: shotId }, async span => {
    const build = buildShotBundle(project, shotId, options);
    if (!build.bundle) {
      recordOutput({ blockers: build.blockers, warnings: build.warnings }, span);
      return { ...build, path: undefined as string | undefined };
    }
    const images = [
      { role: 'startFrame', path: build.bundle.images.startFrame.url },
      ...(build.bundle.images.endFrame ? [{ role: 'endFrame', path: build.bundle.images.endFrame.url }] : []),
      ...build.bundle.images.references.map(reference => ({ role: `reference:${reference.role}`, path: reference.url })),
      ...(build.bundle.motion.reference ? [
        { role: 'motionReference:standIns', path: build.bundle.motion.reference.standInsUrl },
        { role: 'motionReference:clean', path: build.bundle.motion.reference.cleanUrl },
      ] : []),
    ];
    const blobRefs = await Promise.all(images.map(async image => {
      try {
        const bytes = await fs.readFile(containedPath(project.projectRoot, image.path));
        return { ...image, sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length };
      } catch {
        return { ...image, missing: true };
      }
    }));
    recordInput({ shotId, options }, span);
    recordOutput({ bundle: build.bundle, images: blobRefs, warnings: build.warnings }, span);
    const stored = await storeShotBundle(project, build.bundle);
    return { ...build, path: stored as string | undefined };
  });
}
