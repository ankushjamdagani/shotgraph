import { stableStringify } from './shotBundle.js';
import { shotCameraOf, type CameraOwner, type CameraProject } from './shotCameras.js';
import {
  filmable,
  previsSubjectKey,
  resolveLookAt,
  type PrevisLayout,
  type PrevisObject,
} from '../services/previsLayout.js';
import { samplePrevisObject } from './previs/motion.js';
import type { LightRig } from './scene.js';
import { inCut, type ShotPlan } from './storyboard.js';

type OtherKeys = Exclude<
  keyof PrevisObject,
  'id' | 'position' | 'endPosition' | 'motion' | 'facingDeg' | 'lookAt'
>;
export interface ShotItemChange {
  place?: Pick<PrevisObject, 'position' | 'endPosition' | 'motion'>;
  gaze?: Pick<PrevisObject, 'facingDeg' | 'lookAt'>;
  fields?: { [K in OtherKeys]?: PrevisObject[K] | null };
}
export interface ShotSetChanges {
  items?: Record<string, ShotItemChange>;
  added?: PrevisObject[];
  hidden?: string[];
  axis?: PrevisLayout['axis'] | null;
  camera?: PrevisLayout['camera'];
}

export function isPerformer(item: PrevisObject) {
  return item.kind === 'actor' || item.kind === 'bird' || item.kind === 'vehicle';
}

export function withItemIds(layout: PrevisLayout, inherited?: PrevisLayout): PrevisLayout {
  const used = new Set(layout.objects.map((o) => o.id).filter(Boolean));
  const previous = inherited && withItemIds(inherited).objects;
  return {
    ...layout,
    objects: layout.objects.map((o) => {
      if (o.id) return o;
      const key = previsSubjectKey(o.name) || 'item';
      const match = previous?.find(
        (p) => !used.has(p.id) && previsSubjectKey(p.name) === previsSubjectKey(o.name),
      );
      let id = match?.id ?? key;
      for (let i = 2; used.has(id) || (!match && previous?.some((p) => p.id === id)); i++) id = key + '-' + i;
      used.add(id);
      return { ...o, id };
    }),
  };
}

export function itemId(object: PrevisObject, layout: PrevisLayout) {
  return object.id ?? withItemIds(layout).objects[layout.objects.indexOf(object)].id!;
}

function parts({ position, endPosition, motion, lookAt, facingDeg, id, ...fields }: PrevisObject) {
  // The direction of a step that looks at somebody follows from it, so it is no change of its own.
  const steps = motion?.map((mark) => { const { facingDeg: _follows, ...rest } = mark; return mark.lookAt ? rest : mark; });
  return { id, place: { position, endPosition, motion: steps }, gaze: lookAt ? { lookAt } : { facingDeg }, fields };
}
const same = (a: unknown, b: unknown) => stableStringify(a) === stableStringify(b);

export function shotChanges(inherited: PrevisLayout | undefined, next: PrevisLayout): ShotSetChanges | undefined {
  const base = inherited && withItemIds(inherited);
  const { objects, axis, camera } = withItemIds(next, base);
  const changes: ShotSetChanges = {};
  for (const obj of objects) {
    const prev = base?.objects.find((o) => o.id === obj.id);
    if (!prev) {
      const added = { ...obj };
      if (added.lookAt) delete added.facingDeg;
      (changes.added ??= []).push(added);
      continue;
    }
    const a = parts(prev),
      b = parts(obj);
    const edit: ShotItemChange = {};
    if (!same(a.place, b.place)) edit.place = b.place;
    if (!same(a.gaze, b.gaze)) edit.gaze = b.gaze;
    for (const key of new Set([...Object.keys(a.fields), ...Object.keys(b.fields)] as OtherKeys[])) {
      if (!same(a.fields[key], b.fields[key]))
        Object.assign((edit.fields ??= {}), { [key]: b.fields[key] ?? null });
    }
    if (Object.keys(edit).length) (changes.items ??= Object.create(null))[obj.id!] = edit;
  }
  for (const o of base?.objects ?? [])
    if (!objects.some((n) => n.id === o.id)) (changes.hidden ??= []).push(o.id!);
  if (!same(axis, base?.axis)) changes.axis = axis ?? null;
  if (camera && !same(camera, base?.camera)) changes.camera = camera;
  return Object.keys(changes).length ? changes : undefined;
}

export function applyChanges(base?: PrevisLayout, changes: ShotSetChanges = {}): PrevisLayout | undefined {
  if (!base && !Object.keys(changes).length) return;
  const objects = [
    ...(base?.objects ?? []).map((o) => {
      const own = changes.added?.find((a) => a.id === o.id);
      if (own) return { ...own };
      const change = changes.items?.[o.id!];
      const { place, gaze, fields, id } = parts(o);
      const result = { id, ...fields, ...(change?.place ?? place), ...(change?.gaze ?? gaze) };
      for (const [key, value] of Object.entries(change?.fields ?? {})) {
        if (value === null) Reflect.deleteProperty(result, key);
        else Object.assign(result, { [key]: value });
      }
      return result as PrevisObject;
    }),
    ...(changes.added ?? []).filter((o) => !base?.objects.some((b) => b.id === o.id)).map((o) => ({ ...o })),
  ].filter((o) => !changes.hidden?.includes(o.id!));
  function subject(name: string) {
    const matches = objects.filter((o) => o.name === name);
    return matches.length === 1 ? matches[0] : undefined;
  }
  for (const o of objects)
    if (o.lookAt) {
      delete o.facingDeg;
      if (!subject(o.lookAt) || o.lookAt === o.name) delete o.lookAt;
    }
  for (const o of objects)
    if (o.motion?.some((mark) => mark.lookAt)) o.motion = o.motion.map((mark) => {
      const { lookAt, ...rest } = mark;
      return lookAt && (!subject(lookAt) || lookAt === o.name) ? rest : mark;
    });
  const layout: PrevisLayout = { objects };
  const axis = changes.axis === undefined ? base?.axis : changes.axis;
  if (axis) {
    const a = subject(axis.a)?.position,
      b = subject(axis.b)?.position;
    if (a && b && Math.hypot(a[0] - b[0], a[2] - b[2]) >= 0.5) layout.axis = axis;
  }
  const camera = changes.camera ?? base?.camera;
  if (camera) {
    const exists = (name: string) =>
      filmable({ objects, camera }).some((o) => [o.name, o.subjectId].some((n) => n && previsSubjectKey(n) === previsSubjectKey(name)));
    let subjects = camera.subjects.filter(exists);
    if (!subjects.length)
      subjects = objects
        .filter(isPerformer)
        .slice(0, 4)
        .map((o) => o.name);
    if (subjects.length) {
      layout.camera = { ...camera, subjects };
      if (camera.reveal && !exists(camera.reveal.subject)) delete layout.camera.reveal;
    }
  }
  return resolveLookAt(layout);
}

/** The set and light of one place in a scene's Previs. */
export interface PrevisPlace {
  previsBlocking?: PrevisLayout;
  lightRig?: LightRig;
}
type Places = PrevisPlace & { places?: Record<string, PrevisPlace> };

/**
 * The Previs as seen from one place: its set and light rig stand where the scene's own do. A place nobody has set
 * up yet starts with the scene's people and none of its set pieces.
 */
export function previsAt<T extends Places>(previs: T, locationId: string | undefined): T {
  if (!locationId) return previs;
  const place = previs.places?.[locationId];
  const people = previs.previsBlocking?.objects.filter(isPerformer) ?? [];
  return {
    ...previs,
    previsBlocking: place?.previsBlocking ?? (people.length ? applyChanges({ objects: people }) : undefined),
    lightRig: place?.lightRig,
  };
}

/** What lights a shot: its camera's own light, else that of every shot at its place. */
export function shotLight(previs: Places, locationId: string | undefined, camera: { lightRig?: LightRig } | undefined): LightRig | undefined {
  return camera?.lightRig ?? previsAt(previs, locationId).lightRig;
}

/** The Previs with one place's set or light rig replaced. Without `locationId` that is the scene's own place. */
export function withPlace<T extends Places>(previs: T, locationId: string | undefined, patch: PrevisPlace): T {
  if (!locationId) return { ...previs, ...patch };
  return {
    ...previs,
    places: { ...previs.places, [locationId]: { ...previs.places?.[locationId], ...patch } },
  };
}

type Source = Places & CameraOwner;
/**
 * What a shot starts from: its place's stage, with people where the previous shot at that place left them. A camera in
 * a 3D set takes only the people over, since the set has the scenery. Only shots in the same set, or on the same stage,
 * measure from the same point, so only those pass positions on.
 */
export function inheritedLayout(project: CameraProject, previs: Source, plans: ShotPlan[] = [], planId: string, cameraId?: string) {
  const target = plans.find((p) => p.id === planId);
  const setOf = (id: string, camera?: string) => shotCameraOf(project, previs, id, camera)?.stagedIn?.placeId;
  const set = setOf(planId, cameraId);
  const stage = previsAt(previs, target?.locationId).previsBlocking;
  if (!stage) return;
  const whole = withItemIds(stage);
  const base = set ? applyChanges({ ...whole, objects: whole.objects.filter(isPerformer) })! : whole;
  for (const plan of plans) {
    if (plan.id === planId) break;
    if (plan.locationId !== target?.locationId || !inCut(plan) || (target?.coverageGroupId && plan.coverageGroupId === target.coverageGroupId)) continue;
    if (setOf(plan.id) !== set) continue;
    const previous = applyChanges(base, shotCameraOf(project, previs, plan.id)?.changes)!;
    for (const o of previous.objects.filter(isPerformer)) {
      const index = base.objects.findIndex((p) => p.id === o.id);
      if (index < 0) continue;
      const end = samplePrevisObject(o, 1);
      const item = { ...base.objects[index], position: end.position.toArray() as PrevisObject['position'] };
      delete item.motion;
      delete item.endPosition;
      if (!item.lookAt && !o.lookAt && (o.facingDeg !== undefined || o.motion || o.endPosition))
        item.facingDeg = (end.yaw * 180) / Math.PI;
      base.objects[index] = item;
    }
  }
  return applyChanges(base);
}

/**
 * What a camera keeps of a layout. In a 3D set a person who was given a place is kept whole: their place there has
 * nothing to do with the scene's stage, so it must outlive their stand-in on that stage.
 */
export function cameraChanges(project: CameraProject, previs: Source, plans: ShotPlan[] | undefined, planId: string,
  camera: { id: string; stagedIn?: unknown }, layout: PrevisLayout): ShotSetChanges | undefined {
  const inherited = inheritedLayout(project, previs, plans, planId, camera.id);
  const changes = shotChanges(inherited, layout);
  if (!camera.stagedIn || !changes?.items) return changes;
  const { items, ...rest } = changes;
  const own = new Set(rest.added?.map(({ id }) => id));
  const whole = withItemIds(layout, inherited).objects.filter(({ id }) => items[id!]?.place || own.has(id)).map((object) => {
    const kept = { ...object };
    if (kept.lookAt) delete kept.facingDeg;
    return kept;
  });
  const left = Object.entries(items).filter(([, change]) => !change.place);
  return {
    ...rest,
    ...(left.length ? { items: Object.fromEntries(left) } : {}),
    ...(whole.length ? { added: whole } : {}),
  };
}

/** A shot's people and things through the camera that counts, or through the given one. */
export function shotLayout(project: CameraProject, previs: Source, plans: ShotPlan[] | undefined, planId: string, cameraId?: string) {
  return applyChanges(inheritedLayout(project, previs, plans, planId, cameraId), shotCameraOf(project, previs, planId, cameraId)?.changes);
}
