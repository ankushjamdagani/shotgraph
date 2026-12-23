import { nanoid } from 'nanoid';
import { rehearsalPanelAspectRatio } from '../domain/rehearsalIntent.js';
import { formatSlugline } from '../domain/assetReferences.js';
import { resolveNodeAssets, sceneLocationId } from '../domain/assets.js';
import type { ScreenplayScene } from '../domain/screenplay.js';
import { shotCastSignature, shotFingerprint } from '../domain/shotBundleReadiness.js';
import { scenePrevis } from '../domain/shotPlan.js';
import { keepCamera, rehearsalChange } from '../domain/shotRehearsal.js';
import { previsAt } from '../domain/shotSet.js';
import {
  angleOptions, inCut, isFrameStale, shotPlanSignature, type ShotPlan, type StoryboardFrame,
} from '../domain/storyboard.js';
import { syncDownstreamAssetStaleness } from './assetStaleness.js';
import { moveFilmPanels } from './filmTimeline.js';
import { shotApprovalState } from './frameFreshness.js';
import type { FilmProject, VersionNode } from './projectService.js';
import { bindMissing, syncScriptScenes } from './scriptSceneSync.js';
import { bindPlanChild } from './shotCreation.js';

const refuse = (message: string): never => {
  throw Object.assign(new Error(message), { statusCode: 409 });
};

/** Script lines for shots that cover none: what each shot shows. */
function linesFrom(plans: ShotPlan[]) {
  return plans.filter(inCut).map(plan => ({
    plan, line: { id: `beat_${nanoid(8)}`, kind: 'action' as const, description: plan.action.trim() || plan.label || 'Shot' },
  }));
}

const seconds = (plans: ShotPlan[]) => plans.filter(inCut).reduce((sum, plan) => sum + (plan.duration ?? 0), 0);

/**
 * Turns a scene's shots at another place into a scene of their own at that place, beside the scene they came from.
 * Their script lines, cameras, set, light, Shots, takes and timeline clips move with them. Nothing in the picture
 * changes, so approvals that held before still hold.
 */
export function splitIntoOwnScene(project: FilmProject, sceneNodeId: string, locationId: string): VersionNode {
  const scene = project.nodes[sceneNodeId];
  const script = project.nodes[scene?.parentId ?? ''];
  const scenes: ScreenplayScene[] = script?.artifacts.scenes ?? [];
  const at = scenes.findIndex(item => item.id === scene?.artifacts.scriptSceneId);
  if (scene?.stage !== 'scene' || at < 0) refuse('This scene is not in the Script.');
  if (project.assets?.[locationId]?.category !== 'environment') refuse('Choose a place in this project.');
  const source = scenes[at];
  const siblings = Object.values(project.nodes);
  if (siblings.some(node => node.stage === 'scene' && node.id !== scene.id && !node.orphaned &&
      node.parentId === script.id && node.artifacts.scriptSceneId === source.id) ||
      siblings.filter(node => node.stage === 'previs' && node.parentId === scene.id).length > 1) {
    refuse('This scene has more than one version. Keep one before making a new scene from it.');
  }

  const own = sceneLocationId(project, scene);
  const cast = resolveNodeAssets(project, scene.id).map(entry => entry.asset.id);
  const plans = scene.shotList ?? [];
  // Alternate angles go with the angle that is in the cut.
  const lead = (plan: ShotPlan) => angleOptions(plans, plan.id).find(inCut) ?? plan;
  const moving = plans.filter(plan => lead(plan).locationId === locationId);
  const staying = plans.filter(plan => !moving.includes(plan));
  if (!moving.length) refuse('No shot happens at this place.');
  if (!staying.length) refuse('Every shot happens there. Change the place of the scene in the Script instead.');

  const oldPrevis = scenePrevis(project.nodes, scene.id);
  const shots = plans.map(plan => project.nodes[plan.linkedShotId ?? '']).filter(node => node?.stage === 'shot');
  const holding = {
    cameras: oldPrevis ? plans.filter(plan => rehearsalChange(project, oldPrevis, plan.id) === 'current') : [],
    frames: shots.filter(shot => shotApprovalState(project, shot).status === 'approved'),
  };

  // The lines only these shots cover move; a line both scenes use stays where it was.
  const covered = (list: ShotPlan[]) => new Set(list.flatMap(plan => plan.beatIds ?? []));
  const stayingLines = covered(staying), movingLines = covered(moving);
  let elements = source.elements.filter(line => movingLines.has(line.id) && !stayingLines.has(line.id));
  let remaining = source.elements.filter(line => !elements.includes(line));
  const movedIds = elements.map(line => line.id);
  const writtenFor = new Map<string, string>();
  const write = (list: ShotPlan[]) => linesFrom(list).map(({ plan, line }) => {
    writtenFor.set(plan.id, line.id);
    return line;
  });
  if (!elements.length) elements = write(moving);
  if (!remaining.length) remaining = write(staying);
  const withLines = (plan: ShotPlan, lines: ScreenplayScene['elements']): ShotPlan => {
    const beatIds = (plan.beatIds ?? []).filter(id => lines.some(line => line.id === id));
    const written = writtenFor.get(plan.id);
    return { ...plan, beatIds: written ? [...beatIds, written] : plan.beatIds && beatIds };
  };

  const added: ScreenplayScene = {
    ...source,
    id: `sc_${nanoid(8)}`,
    setting: scenes.find(item => item.locationId === locationId)?.setting ?? source.setting,
    locationId,
    objective: '',
    elements,
  };
  added.slugline = formatSlugline(added, project.assets ?? {});
  const before = lead(plans.find(inCut) ?? plans[0]).locationId === locationId;
  script.artifacts.scenes = scenes.flatMap(item => item.id !== source.id ? [item]
    : before ? [added, { ...item, elements: remaining }] : [{ ...item, elements: remaining }, added]);
  syncScriptScenes(project, script.id);

  const node = Object.values(project.nodes).find(item =>
    item.stage === 'scene' && item.parentId === script.id && item.artifacts.scriptSceneId === added.id)!;
  const previs = scenePrevis(project.nodes, node.id)!;

  const ratio = (plan: ShotPlan) => rehearsalPanelAspectRatio(plan, scene.artifacts.metadata?.aspectRatio, project.aspectRatio);
  /** The place is now the scene's, not the shot's: a sketch or frame drawn there still matches its plan. */
  const resign = <F extends StoryboardFrame | Omit<StoryboardFrame, 'which' | 'kind' | 'compositionSource'>>(frame: F, old: ShotPlan, plan: ShotPlan): F =>
    frame.panelSignature && !isFrameStale(old, frame as StoryboardFrame, { aspectRatio: ratio(old), styleHash: frame.styleHash })
      ? { ...frame, panelSignature: shotPlanSignature(plan, { aspectRatio: ratio(old), style: frame.style, styleHash: frame.styleHash }) }
      : frame;
  node.shotList = moving.map(old => {
    const plan = { ...withLines(old, elements), locationId: old.locationId === locationId ? undefined : old.locationId ?? own };
    const shot = project.nodes[plan.linkedShotId ?? ''];
    if (shot?.keyframes) shot.keyframes.takes = shot.keyframes.takes.map(frame => resign(frame, old, plan));
    return {
      ...plan,
      ...(plan.frame ? { frame: resign(plan.frame, old, plan) } : {}),
      ...(plan.frameTakes ? { frameTakes: plan.frameTakes.map(frame => resign(frame, old, plan)) } : {}),
    };
  });
  scene.shotList = staying.map(plan => withLines(plan, remaining));

  const movingIds = new Set(moving.map(plan => plan.id));
  const sketches = Object.entries(scene.sketchSelections ?? {});
  node.sketchSelections = Object.fromEntries(sketches.filter(([id]) => movingIds.has(id)));
  scene.sketchSelections = Object.fromEntries(sketches.filter(([id]) => !movingIds.has(id)));
  node.modelEngine = scene.modelEngine;
  node.modelName = scene.modelName;
  node.lookShift = structuredClone(scene.lookShift);
  const weather = scene.artifacts.environment?.weather;
  node.artifacts = {
    ...node.artifacts,
    ...(weather ? { environment: { weather, practicals: [] } } : {}),
    ...(scene.artifacts.metadata?.aspectRatio ? { metadata: { aspectRatio: scene.artifacts.metadata.aspectRatio } } : {}),
  };
  const bound = new Set(node.assetBindings?.map(binding => binding.assetId));
  node.assetBindings = [...node.assetBindings ?? [],
    ...(scene.assetBindings ?? []).filter(binding => binding.assetId !== own && !bound.has(binding.assetId))];
  node.excludedAssetIds = scene.excludedAssetIds?.filter(id => id !== locationId);
  // Each half has only some of the lines that named these people.
  bindMissing(project, node, cast.filter(id => id !== own));
  bindMissing(project, scene, cast);

  const lines = new Set(movedIds);
  const sounds = scene.soundItems ?? [];
  const goes = (item: typeof sounds[number]) => item.cue?.scriptSceneId === source.id && lines.has(item.cue.elementId);
  if (sounds.some(goes)) {
    node.soundItems = sounds.filter(goes).map(item => ({ ...item, cue: { ...item.cue!, scriptSceneId: added.id } }));
    scene.soundItems = sounds.filter(item => !goes(item));
  }

  // Both scenes together last as long as the one did.
  const production = (target: VersionNode) => project.scenes.find(item => item.id === target.sceneId);
  const whole = scene.plannedDurationSec ?? production(scene)?.targetDurationSec ?? 0;
  const total = seconds(plans);
  const share = whole * (total > 0 ? seconds(moving) / total : moving.length / plans.length);
  for (const [target, value] of [[node, share], [scene, whole - share]] as const) {
    if (!(value > 0)) continue;
    target.plannedDurationSec = value;
    const entry = production(target);
    if (entry) entry.targetDurationSec = value;
  }

  if (oldPrevis) {
    const { previsBlocking, lightRig } = previsAt(oldPrevis, locationId);
    const elsewhere = new Set(node.shotList.flatMap(plan => plan.locationId ?? []));
    const places = Object.fromEntries([...elsewhere].map(id => {
      const place = previsAt(oldPrevis, id === own ? undefined : id);
      return [id, structuredClone({ previsBlocking: place.previsBlocking, lightRig: place.lightRig })];
    }));
    Object.assign(previs, {
      prompt: oldPrevis.prompt, modelEngine: oldPrevis.modelEngine, modelName: oldPrevis.modelName,
      previsDetailLevel: oldPrevis.previsDetailLevel,
      previsBlocking: structuredClone(previsBlocking), lightRig: structuredClone(lightRig),
      ...(elsewhere.size ? { places } : {}),
      assetBindings: structuredClone(oldPrevis.assetBindings),
      excludedAssetIds: oldPrevis.excludedAssetIds && [...oldPrevis.excludedAssetIds],
    });
    previs.previsShots = {};
    for (const id of movingIds) {
      const record = oldPrevis.previsShots?.[id];
      if (!record) continue;
      delete record.elsewhere;
      previs.previsShots[id] = record;
      delete oldPrevis.previsShots![id];
    }
    if (oldPrevis.places && !scene.shotList.some(plan => plan.locationId === locationId)) delete oldPrevis.places[locationId];
  }

  const movedShots = new Set(moving.flatMap(plan => plan.linkedShotId ?? []));
  for (const id of movedShots) {
    const shot = project.nodes[id];
    if (!shot) continue;
    const owner = shot.parentId === oldPrevis?.id ? previs : node;
    shot.parentId = owner.id;
    bindPlanChild(project, id, owner.id);
  }
  for (const item of Object.values(project.nodes)) {
    const seen = new Set<string>();
    for (let up: VersionNode | undefined = item; up && !seen.has(up.id); up = project.nodes[up.parentId ?? '']) {
      seen.add(up.id);
      if (!movedShots.has(up.id) && !movedShots.has(up.shotId ?? '')) continue;
      item.sceneId = node.sceneId;
      break;
    }
  }
  moveFilmPanels(project, { scriptId: script.id, from: scene, to: node, plans: moving, elementIds: movedIds });

  for (const plan of holding.cameras) {
    const home = movingIds.has(plan.id) ? previs : oldPrevis!;
    if (rehearsalChange(project, home, plan.id) !== 'current') keepCamera(project, home, plan.id);
  }
  for (const shot of holding.frames) {
    const approval = shot.keyframes!.approval!;
    approval.castSignature = shotCastSignature(project, shot);
    if (shotApprovalState(project, shot).status !== 'approved') approval.keptFor = shotFingerprint(project, shot.id);
  }
  syncDownstreamAssetStaleness(project);
  return node;
}
