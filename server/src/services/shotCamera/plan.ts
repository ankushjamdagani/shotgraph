import { MathUtils, PerspectiveCamera, Vector3 } from 'three';
import { z } from 'zod';
import type { ModelEngine } from '../../skills/core/types.js';
import { planCast } from '../../domain/assets.js';
import type { PlacePlan, PlacePlanInput } from '../../domain/placePlan.js';
import { isFeetInsideSolid, pointInTurnedBox, toLocalBox } from '../../domain/placeGeometry.js';
import { effectiveOptics, pathFrames, plannedDirections, planPrevisCamera, previsHoldsScreenDirection, verticalFov, type CameraPath } from '../../domain/previs/camera.js';
import { previsStanceAtMark, samplePrevisObject } from '../../domain/previs/motion.js';
import { createRehearsalTrajectory } from '../../domain/previs/trajectory.js';
import { inferPerformerBody } from '../../domain/placeStaging.js';
import { effectivePlan } from '../../domain/reframe.js';
import { parseRehearsalMove, rehearsalPanelAspectRatio, seedPrevisShot } from '../../domain/rehearsalIntent.js';
import { cameraInUseOf, shotCameraOf } from '../../domain/shotCameras.js';
import { rehearsalDuration } from '../../domain/shotRehearsal.js';
import { isPerformer, shotLayout } from '../../domain/shotSet.js';
import { shotSpecFromPanel } from '../../domain/shotSpec.js';
import { inCut, shotViewpointSubject } from '../../domain/storyboard.js';
import { filmCameraApproach } from '../../domain/treatment.js';
import { recordDraftLineage } from '../../observability/draftLineage.js';
import { captureLineageSafely } from '../../observability/lineageSnapshot.js';
import { ATTR, currentTraceId, recordEvent, withSpan } from '../../observability/trace.js';
import { runModelJson } from '../../runners/modelRunner.js';
import { resolveOllamaModel } from '../../runners/ollamaRunner.js';
import { effectiveTreatment } from '../directorSequence.js';
import { generationBudget } from '../generationPolicy.js';
import {
  completePrevisCamera, constrainPrevisToSpec, correctCreatureKinds, normalizeGeneratedPrevis, previsContinuityObjects,
  previsLayoutSchema, previsSubjectKey, standInSize, validatePrevisAgainstSpec, type PrevisLayout, type PrevisObject,
} from '../previsLayout.js';
import type { FilmProject, ShotCamera } from '../projectService.js';
import { resolveRehearsalContext } from '../rehearsalContext.js';
import { cameraProblemWords, checkShotCamera, type CameraProblem } from './check.js';
import { needsFromSetSchema, setThingName, shotThings, turnToSet, type MissingThing } from './ownership.js';
import { fitPlanned, plannedCamera } from './planned.js';
import { buildShotCameraPrompt, panelSpecInput, setInput, suggestionInput, type ShotCameraInput } from './prompt.js';

type Vec3 = [number, number, number];
/** Someone of the plan the model left out. `suggest` is a free spot for the feet, near the main person. */
export interface UnplacedPerson { name: string; suggest: Vec3 }

export interface ShotCameraResult {
  layout: PrevisLayout;
  /** The camera the set was tested with, or one led around what is in the way. Without it the camera is worked out from the layout. */
  path?: CameraPath;
  missing: MissingThing[];
  unplaced: UnplacedPerson[];
  problems: CameraProblem[];
  /** The camera has the framing of the sketch it was asked for. */
  sketched?: boolean;
  traceId?: string;
}

const point = z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]);
const sketchedCameraSchema = z.array(z.object({ at: z.number().min(0).max(1), position: point, target: point })).min(1).max(4)
  .refine((keys) => keys.every((entry, index) => !index || entry.at > keys[index - 1].at), 'The keys must be in order of time.');

/** Feet this close to what is under them were meant to stand on it. */
const SNAP = 0.15;

/** Puts people exactly on the ground or on the set's thing under them, when the answer is a little off. */
function settlePeople(layout: PrevisLayout, set: PlacePlan): PrevisLayout {
  const settle = (object: PrevisObject, position: Vec3): Vec3 => {
    const half = object.size[1] / 2, feet = position[1] - half;
    if (feet < 0) return [position[0], half, position[2]];
    const tops = set.objects.filter(({ solid }) => solid).flatMap((thing) => {
      const [x, , z] = toLocalBox(position, thing);
      return Math.abs(x) <= thing.size[0] / 2 && Math.abs(z) <= thing.size[2] / 2 ? [thing.center[1] + thing.size[1] / 2] : [];
    });
    const [top] = [0, ...tops].sort((a, b) => Math.abs(a - feet) - Math.abs(b - feet));
    return Math.abs(top - feet) <= SNAP ? [position[0], top + half, position[2]] : position;
  };
  return {
    ...layout,
    objects: layout.objects.map((object) => object.kind !== 'actor' || object.attachedTo ? object : {
      ...object, position: settle(object, object.position),
      ...(object.endPosition ? { endPosition: settle(object, object.endPosition) } : {}),
      ...(object.motion ? { motion: object.motion.map((mark) => ({ ...mark, position: settle(object, mark.position) })) } : {}),
    }),
  };
}

/** A person as tall as the film says, standing where they stood. */
function withHeight(object: PrevisObject, height: number | undefined, body: PrevisObject['body']): PrevisObject {
  const sized = { ...object, ...(body ? { body } : {}) };
  if (!height || Math.abs(height - object.size[1]) < 0.01) return sized;
  const raise = (position: Vec3): Vec3 => [position[0], position[1] + (height - object.size[1]) / 2, position[2]];
  return {
    ...sized, size: standInSize(body, height), position: raise(object.position),
    ...(object.endPosition ? { endPosition: raise(object.endPosition) } : {}),
    ...(object.motion ? { motion: object.motion.map((mark) => ({ ...mark, position: raise(mark.position) })) } : {}),
  };
}

/** A place to stand beside the main person: clear of the set and of everybody else. */
export function freeSpot(layout: PrevisLayout, set: PlacePlan, taken: Vec3[]): Vec3 {
  const people = layout.objects.filter(({ kind }) => kind === 'actor');
  const lead = people.find(({ name }) => layout.camera?.subjects.includes(name)) ?? people[0];
  const middle = lead?.position ?? layout.camera?.targets?.[0]?.position
    ?? [(set.area.min[0] + set.area.max[0]) / 2, 0, (set.area.min[1] + set.area.max[1]) / 2];
  const floor = lead ? Math.max(0, lead.position[1] - lead.size[1] / 2) : 0;
  const others = [...layout.objects.map(({ position }) => position), ...taken];
  for (const reach of [1.2, 1.8, 2.6, 3.6, 5]) {
    for (let turn = 0; turn < 12; turn += 1) {
      const angle = ((lead?.facingDeg ?? 0) + 90 + turn * 30) * Math.PI / 180;
      const spot: Vec3 = [middle[0] + Math.sin(angle) * reach, floor, middle[2] + Math.cos(angle) * reach].map((value) => Number(value.toFixed(2))) as Vec3;
      const inside = spot[0] >= set.area.min[0] && spot[0] <= set.area.max[0] && spot[2] >= set.area.min[1] && spot[2] <= set.area.max[1];
      const chest: Vec3 = [spot[0], spot[1] + 1, spot[2]];
      const blocked = set.objects.some((thing) => thing.solid && (isFeetInsideSolid(spot, thing) || pointInTurnedBox(chest, thing, 0.2)));
      if (inside && !blocked && others.every((other) => Math.hypot(other[0] - spot[0], other[2] - spot[2]) >= 0.8)) return spot;
    }
  }
  return [middle[0], floor, middle[2]];
}

/** Asks for the people, the things they use and a camera of one shot in a set, and holds the answer against the set. */
export function planShotCamera(options: {
  project: FilmProject; projectRoot: string; previsId: string; planId: string;
  /** The camera to make, when not the one in use. Its size, lens and move are the ones to film. */
  cameraId?: string;
  set: PlacePlan; placeId: string;
  /** What the set was planned from. With it, the camera it was tested with can be used. */
  input?: PlacePlanInput;
  /** The side and height the camera has to keep, from one that was set up without the set. */
  keep?: Pick<NonNullable<PrevisLayout['camera']>, 'side' | 'angle'>;
  /** A sketch, relative to the project, whose framing the camera should have, and the model that looks at it. */
  framing?: { path: string; engine: ModelEngine; model?: string };
  signal?: AbortSignal; callModel?: typeof runModelJson;
}): Promise<ShotCameraResult> {
  const { project, projectRoot, previsId, planId, set } = options;
  return withSpan('previs.shot_camera', 'stage', { [ATTR.nodeId]: previsId, [ATTR.planId]: planId }, async () => {
    const previs = project.nodes[previsId];
    const scene = project.nodes[previs?.parentId ?? ''];
    const plans = scene?.shotList ?? [];
    const plan = plans.find(({ id }) => id === planId);
    if (previs?.stage !== 'previs' || !scene || !plan) throw Object.assign(new Error('Shot plan not found in this Previs.'), { statusCode: 404 });
    const engine = z.enum(['antigravity-cli', 'codex-cli', 'claude-cli', 'ollama']).safeParse(options.framing?.engine ?? previs.modelEngine);
    if (!engine.success) throw Object.assign(new Error('Choose a model on the Previs card.'), { statusCode: 400 });
    const model = engine.data === 'ollama' ? await resolveOllamaModel(previs.modelName) : options.framing ? options.framing.model : previs.modelName;

    const camera = options.cameraId ? shotCameraOf(project, previs, planId, options.cameraId) : cameraInUseOf(project, previs, planId);
    const settings: NonNullable<ShotCamera['camera']> = camera?.camera ?? seedPrevisShot(plan, scene.artifacts.metadata?.aspectRatio, project.aspectRatio).camera;
    const durationSec = rehearsalDuration(plan, camera) || 4;
    const filmed = effectivePlan(plan, settings, durationSec);
    const spec = shotSpecFromPanel(filmed, {
      aperture: settings.aperture, viewpointSubject: shotViewpointSubject(project.assets, filmed),
    });
    const aspectRatio = rehearsalPanelAspectRatio(plan, settings.aspectRatio ?? scene.artifacts.metadata?.aspectRatio, project.aspectRatio);
    const [width, height] = aspectRatio.split(':').map(Number);
    const aspect = width && height ? width / height : 16 / 9;
    const move = parseRehearsalMove(settings.cameraMovement);
    const context = resolveRehearsalContext(project, scene, plan, aspectRatio, previs, camera?.id);

    // Only shots that were staged in this set speak its coordinates.
    const before = plans.slice(0, plans.indexOf(plan)).filter((item) => inCut(item) && item.locationId === plan.locationId
      && !(plan.coverageGroupId && item.coverageGroupId === plan.coverageGroupId)
      && shotCameraOf(project, previs, item.id)?.stagedIn?.placeId === options.placeId);
    const earlier = previsContinuityObjects([...before].reverse().map((item) => shotLayout(project, previs, plans, item.id)));
    const cast = planCast(project, scene, plan, previs);
    const heightOf = (name: string) => set.performers.find((person) => previsSubjectKey(person.name) === previsSubjectKey(name))?.height
      ?? earlier.find((object) => object.kind === 'actor' && previsSubjectKey(object.name) === previsSubjectKey(name))?.size[1];

    const input: ShotCameraInput = {
      panelSpec: panelSpecInput(spec, context.projection),
      shot: { action: plan.action, composition: plan.notes, movement: filmed.movement, durationSec },
      scene: { title: context.scene.title, objective: context.scene.objective, continuity: context.scene.continuity },
      direction: effectiveTreatment(project, previs),
      filmCameraApproach: filmCameraApproach(project, previs),
      cast: cast.filter(({ asset }) => asset.category !== 'environment').map(({ asset, variant }) => ({
        name: asset.name, description: asset.coreDescription, look: variant.promptDelta, heightM: heightOf(asset.name),
      })),
      endedAt: earlier.filter(isPerformer).map((object) => {
        const end = samplePrevisObject(object, 1);
        return {
          name: object.name, kind: object.kind, position: end.position.toArray().map((value) => Number(value.toFixed(2))),
          facingDeg: Math.round(end.yaw * 180 / Math.PI), stance: previsStanceAtMark(object),
        };
      }),
      earlierThings: earlier.filter((object) => !isPerformer(object)).slice(0, 20).map((object) => {
        const { name, kind, size, color } = object;
        const [from, to] = [0, 1].map((at) => samplePrevisObject(object, at).position.toArray().map((value) => Number(value.toFixed(2))));
        return { name, kind, size, color, ...(Math.hypot(...to.map((value, axis) => value - from[axis])) > 1 ? { moved: { from, to } } : {}) };
      }),
      set: setInput(set),
      suggestion: suggestionInput(set, planId),
    };
    // The tested camera would argue against the sketch.
    if (options.framing && input.suggestion) input.suggestion.camera = [];

    const story = project.nodes[project.activeStoryId ?? ''];
    const said = [
      ...(story?.artifacts?.characters ?? []).map((person: { name: string; role?: string }) => `${person.name}: ${person.role ?? ''}`),
      ...cast.map(({ asset }) => `${asset.name}: ${asset.coreDescription ?? ''}`), ...plans.filter(inCut).map(({ action }) => action),
    ];
    // Without a list of its own a plan shows the whole scene's cast, so then only people its words name are missed.
    const words = ` ${previsSubjectKey(`${plan.action} ${plan.notes ?? ''}`)} `;
    const wanted = cast.filter(({ asset }) => asset.category === 'character' && (plan.subjectAssetIds?.includes(asset.id)
      || [asset.name, ...(asset.aliases ?? [])].some((name) => previsSubjectKey(name) && words.includes(` ${previsSubjectKey(name)} `))));

    const optics = effectiveOptics(project.camera, settings.cameraBody, aspect, settings.lensFocalLength);
    const trajectoryOf = (layout: PrevisLayout, path?: CameraPath) => createRehearsalTrajectory(
      move, durationSec, settings.lensFocalLength, undefined, undefined, settings.shotType, layout, aspect, optics, path);

    const tested = options.keep || options.framing ? undefined : plannedCamera({ set, input: options.input, plan: filmed, film: project, aspectRatio });
    if (options.framing) {
      const vertical = verticalFov(parseFloat(settings.lensFocalLength ?? '') || 35, optics);
      const horizontal = MathUtils.radToDeg(2 * Math.atan(Math.tan(MathUtils.degToRad(vertical) / 2) * aspect));
      input.lensSees = { horizontalDeg: Math.round(horizontal), verticalDeg: Math.round(vertical) };
    }
    /** How many reasons approval would have against the camera. */
    const refusals = (layout: PrevisLayout, path?: CameraPath) => {
      const frames = path ? pathFrames(path, durationSec)
        : planPrevisCamera(layout, move, durationSec, settings.lensFocalLength, aspect, settings.shotType, undefined, undefined, optics);
      return validatePrevisAgainstSpec(layout, spec, { lensFocalLength: settings.lensFocalLength, aperture: settings.aperture }, {
        holdsDirection: Boolean(path) || previsHoldsScreenDirection(layout, move, settings.shotType), ...plannedDirections(layout, frames),
      }).filter(({ severity }) => severity === 'block').length;
    };

    const read = (raw: unknown): ShotCameraResult => {
      const { needsFromSet, sketchedCamera, ...drawn } = z.object({
        needsFromSet: needsFromSetSchema, sketchedCamera: options.framing ? sketchedCameraSchema : z.unknown(),
      }).passthrough().parse(raw);
      const answer = correctCreatureKinds(normalizeGeneratedPrevis({ ...drawn, objects: turnToSet(drawn.objects, set) }, earlier), said);
      const { layout: own, missing } = shotThings({ layout: answer, needsFromSet }, set);
      const known = settlePeople({
        ...own,
        objects: own.objects.map((object) => {
          if (object.kind !== 'actor') return object;
          const asset = cast.find((entry) => [entry.asset.name, ...(entry.asset.aliases ?? [])]
            .some((name) => previsSubjectKey(name) === previsSubjectKey(object.name)))?.asset;
          const name = asset?.name ?? object.name;
          const performer = set.performers.find((person) => previsSubjectKey(person.name) === previsSubjectKey(name));
          const body = performer?.body ?? object.body ?? (inferPerformerBody(name) === 'four_legs' ? 'four_legs' : undefined);
          const color = earlier.find((other) => other.kind === 'actor' && previsSubjectKey(other.name) === previsSubjectKey(object.name))?.color;
          return { ...withHeight(object, heightOf(name), body), ...(asset ? { subjectId: asset.id } : {}), ...(color ? { color } : {}) };
        }),
      }, set);
      const layout = previsLayoutSchema.parse(constrainPrevisToSpec(
        completePrevisCamera(known, [plan.notes, plan.movement, spec.viewpoint === 'pov' && 'POV'].filter(Boolean).join('. '), move, plan.action), spec));
      if (!layout.camera) throw new z.ZodError([{ code: 'custom', path: ['camera'], message: 'Name what the camera films: someone in objects, or the id of a thing in set.objects.' }]);
      if (options.keep && !layout.camera.mount) Object.assign(layout.camera, options.keep);

      const taken: Vec3[] = [];
      const unplaced = wanted.filter(({ asset }) => !layout.objects.some(({ name, subjectId }) => subjectId === asset.id || previsSubjectKey(name) === previsSubjectKey(asset.name)))
        .map(({ asset }) => {
          const suggest = freeSpot(layout, set, taken);
          taken.push(suggest);
          return { name: asset.name, suggest };
        });
      const check = (path?: CameraPath, staged = layout) => checkShotCamera({
        layout: staged, aspect, set, plan: filmed, durationSec, trajectory: trajectoryOf(staged, path), unplaced: unplaced.map(({ name }) => name),
      });
      const problems = check();
      // A vehicle that drives the wrong way takes the camera on it along, and nothing else would show it.
      if (tested && layout.camera.mount && turnedAway(tested.keys[0], trajectoryOf(layout))) {
        problems.push({ severity: 'warn', code: 'camera.turned', who: layout.camera.subjects[0] ?? 'The vehicle' });
      }
      const result = { layout, missing, unplaced, problems };
      // The set was built around a camera that was tested in it. As long as it films these people as well, it is the one.
      if (tested && !layout.camera.mount) {
        for (const aim of [false, true]) {
          const fit = fitPlanned(layout, tested, aim);
          const found = check(fit.path, fit.layout);
          if (!found.some(({ code }) => code.startsWith('lead.')) && !worse(found, problems) && refusals(fit.layout, fit.path) <= refusals(layout)) {
            return { ...result, ...fit, problems: found };
          }
        }
      }
      if (options.framing && !layout.camera.mount) {
        const fov = verticalFov(parseFloat(settings.lensFocalLength ?? '') || 35, optics);
        const wanted: CameraPath = { easing: 'smooth', keys: (sketchedCamera as z.infer<typeof sketchedCameraSchema>).map((entry) => ({ ...entry, fov })) };
        const fit = fitPlanned(layout, wanted);
        // Its problems are told to the model, so that the next answer still follows the sketch.
        if (refusals(fit.layout, fit.path) <= refusals(layout)) return { ...result, ...fit, problems: check(fit.path, fit.layout), sketched: true };
      }
      if (!problems.some(({ code }) => code === 'camera.in_solid' || code === 'lead.hidden')) return result;

      // The move is worked out without the set. Work it out again around the set's boxes, and keep that one if it is better.
      const filmedParts = new Set(layout.camera.targets?.map(({ name }) => previsSubjectKey(name)));
      const solids = set.objects.filter((thing) => thing.solid && !filmedParts.has(previsSubjectKey(setThingName(thing))))
        .map((thing): PrevisObject => ({ name: `set ${thing.id}`, kind: 'building', shape: 'box', color: '#888888', position: thing.center, size: thing.size, facingDeg: thing.turn }));
      const frames = planPrevisCamera({ ...layout, objects: [...layout.objects, ...solids] }, move, durationSec, settings.lensFocalLength, aspect,
        settings.shotType, undefined, undefined, optics);
      if (!frames?.length) return result;
      const path: CameraPath = { easing: 'linear', keys: frames.map(({ timeSec, ...pose }) => ({ ...pose, at: Math.min(1, timeSec / durationSec) })) };
      const around = check(path);
      return worse(problems, around)
        ? { ...result, path, problems: around } : result;
    };

    const ask = async (problems: string[]) => {
      options.signal?.throwIfAborted();
      const answer = await (options.callModel ?? runModelJson)(buildShotCameraPrompt(input, problems), engine.data, {
        cwd: projectRoot, model: model || undefined, timeoutMs: generationBudget('previs', engine.data), signal: options.signal,
        ...(options.framing ? { images: [options.framing.path] } : {}),
      });
      options.signal?.throwIfAborted();
      return answer;
    };

    let first: ShotCameraResult | undefined;
    let complaints: string[];
    try {
      first = read(await ask([]));
      complaints = first.problems.map(cameraProblemWords);
      if (options.framing && !first.sketched) {
        complaints.push('sketchedCamera could not be used. Return no camera mount, and a sketchedCamera that has the composition of the sketch and still keeps to panelSpec.');
      }
    } catch (error) {
      if (!(error instanceof z.ZodError)) throw error;
      complaints = error.issues.map((issue) => `${issue.path.join('.')} ${issue.message}`);
    }
    let result = first;
    if (complaints.length) {
      recordEvent('previs.shot_camera.retry', { problems: complaints.join('\n') });
      try {
        const second = read(await ask(complaints));
        // A camera that follows the sketch comes before one with fewer problems that does not.
        const follows = Number(Boolean(second.sketched)) - Number(Boolean(first?.sketched));
        if (!first || follows > 0 || (follows === 0 && !worse(second.problems, first.problems))) result = second;
      } catch (error) {
        // The first answer can be used, with its problems shown, unless the user stopped.
        if (!first || options.signal?.aborted) {
          throw error instanceof z.ZodError ? new Error('The model did not return a usable camera. Try again.', { cause: error }) : error;
        }
        recordEvent('previs.shot_camera.retry_failed', { error: error instanceof Error ? error.message : String(error) });
      }
    }
    const traceId = currentTraceId();
    if (traceId) {
      const lineage = await captureLineageSafely(projectRoot, project, previsId, planId);
      if (lineage) await recordDraftLineage(projectRoot, traceId, lineage);
    }
    return { ...result!, ...(traceId ? { traceId } : {}) };
  });
}

/** Whether a camera starts out looking the opposite way, seen from above. */
function turnedAway(tested: CameraPath['keys'][number], trajectory: ReturnType<typeof createRehearsalTrajectory>): boolean {
  const lens = new PerspectiveCamera();
  trajectory.evaluate(0, lens);
  const gaze = lens.getWorldDirection(new Vector3()).setY(0);
  const planned = new Vector3(...tested.target).sub(new Vector3(...tested.position)).setY(0);
  return gaze.length() > 0.1 && planned.length() > 0.1 && gaze.angleTo(planned) > Math.PI * 0.6;
}

const blocking = (problems: CameraProblem[]) => problems.filter(({ severity }) => severity === 'block').length;
/** Whether these problems weigh more than those. */
const worse = (these: CameraProblem[], those: CameraProblem[]) => blocking(these) !== blocking(those)
  ? blocking(these) > blocking(those) : these.length > those.length;
