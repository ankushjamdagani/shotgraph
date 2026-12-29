import { parseRehearsalMove } from '../../domain/rehearsalIntent.js';
import { interpolateVec3Keys, smoothstep } from '../../../places-runtime/shot.js';
import type {
  PlacePlanInput,
  PlacePlanInputShot,
  PlacePlanObject,
  PlacePlanProblem,
  PlacePlanProblemRule,
} from '../../domain/placePlan.js';

const ID_RE = /^[a-z][a-z0-9.-]{0,40}$/;

const TOP_KEYS = new Set(['name', 'period', 'summary', 'area', 'objects', 'small', 'light', 'performers', 'shots']);
const AREA_KEYS = new Set(['min', 'max']);
const OBJ_KEYS = new Set(['id', 'what', 'center', 'size', 'turn', 'solid', 'part']);
const PERF_KEYS = new Set(['name', 'height', 'body']);
const SHOT_KEYS = new Set(['id', 'why', 'camera', 'marks']);
const CAM_KEY_KEYS = new Set(['t', 'position', 'target', 'mm']);
const MARK_KEYS = new Set(['name', 'main', 'keys', 'visible']);
const MARK_KEY_KEYS = new Set(['t', 'position', 'stance']);
const VALID_BODIES = new Set(['person', 'four_legs']);
const VALID_STANCES = new Set(['stand', 'crouch', 'kneel', 'sit', 'lie']);

const SIZE_LIMITS: Record<string, [number, number]> = {
  ECU: [0, 0.4],
  CU: [0.15, 0.8],
  MCU: [0.4, 1.1],
  MS: [0.6, 1.6],
  MWS: [1.0, 2.2],
  WS: [1.2, 6],
  EWS: [3, Infinity],
};

type Vec3 = [number, number, number];

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isVec(v: unknown, len: number): v is number[] {
  return Array.isArray(v) && v.length === len && v.every(isFiniteNum);
}

type AddProblem = (
  shot: string | null,
  object: string | null,
  rule: PlacePlanProblemRule,
  message: string,
) => void;

function checkUnknownKeys(
  obj: Record<string, unknown>,
  allowed: Set<string>,
  ctx: { shot?: string | null; object?: string | null; label: string },
  add: AddProblem,
): void {
  for (const k of Object.keys(obj)) {
    if (!allowed.has(k)) {
      add(ctx.shot ?? null, ctx.object ?? null, 'format', `${ctx.label}: unknown key "${k}"`);
    }
  }
}

export function parseAspectRatio(aspectRatio: unknown): number {
  if (typeof aspectRatio !== 'string') return 16 / 9;
  const m = aspectRatio.trim().match(/^(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)$/);
  if (!m) return 16 / 9;
  const w = Number(m[1]);
  const h = Number(m[2]);
  return w > 0 && h > 0 ? w / h : 16 / 9;
}

function parseLensMm(lens: unknown): number | null {
  if (typeof lens === 'number' && Number.isFinite(lens) && lens > 0) return lens;
  if (typeof lens !== 'string') return null;
  const m = lens.match(/(\d+(?:\.\d+)?)/);
  if (!m) return null;
  const v = Number(m[1]);
  return Number.isFinite(v) && v > 0 ? v : null;
}

function sub3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function add3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function dot3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function len3(v: Vec3): number {
  return Math.hypot(v[0], v[1], v[2]);
}

function norm3(v: Vec3): Vec3 {
  const l = len3(v);
  return l > 1e-12 ? [v[0] / l, v[1] / l, v[2] / l] : [0, 0, 1];
}

function cameraBasis(pos: Vec3, target: Vec3): { forward: Vec3; right: Vec3; up: Vec3 } {
  const forward = norm3(sub3(target, pos));
  let right = cross3(forward, [0, 1, 0]);
  if (len3(right) < 1e-6) {
    right = cross3(forward, [0, 0, 1]);
  }
  right = norm3(right);
  const up = norm3(cross3(right, forward));
  return { forward, right, up };
}

interface CamKey {
  t: number;
  position: Vec3;
  target: Vec3;
  mm: number;
}

function sampleCamera(keys: CamKey[], t: number): { position: Vec3; target: Vec3; mm: number } {
  const position = interpolateVec3Keys(keys, t);
  const target = interpolateVec3Keys(keys.map((k) => ({ t: k.t, position: k.target })), t);
  let mm = keys[0].mm;
  if (t >= keys[keys.length - 1].t) {
    mm = keys[keys.length - 1].mm;
  } else if (t > keys[0].t) {
    let idx = 0;
    while (idx + 1 < keys.length && keys[idx + 1].t < t) idx += 1;
    const a = keys[idx];
    const b = keys[idx + 1];
    const s = smoothstep((t - a.t) / (b.t - a.t));
    mm = a.mm + (b.mm - a.mm) * s;
  }
  return { position, target, mm };
}

function toLocalBox(p: Vec3, obj: PlacePlanObject): Vec3 {
  const dx = p[0] - obj.center[0];
  const dy = p[1] - obj.center[1];
  const dz = p[2] - obj.center[2];
  const rad = (obj.turn * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return [
    dx * c - dz * s,
    dy,
    dx * s + dz * c,
  ];
}

function pointInTurnedBox(p: Vec3, obj: PlacePlanObject, pad = 0): boolean {
  const [lx, ly, lz] = toLocalBox(p, obj);
  const hx = obj.size[0] / 2 + pad;
  const hy = obj.size[1] / 2 + pad;
  const hz = obj.size[2] / 2 + pad;
  return Math.abs(lx) <= hx && Math.abs(ly) <= hy && Math.abs(lz) <= hz;
}

function segmentIntersectsTurnedBox(a: Vec3, b: Vec3, obj: PlacePlanObject): boolean {
  const la = toLocalBox(a, obj);
  const lb = toLocalBox(b, obj);
  const half = [obj.size[0] / 2, obj.size[1] / 2, obj.size[2] / 2];
  let tMin = 0;
  let tMax = 1;
  for (let i = 0; i < 3; i += 1) {
    const dir = lb[i] - la[i];
    if (Math.abs(dir) < 1e-12) {
      if (la[i] < -half[i] || la[i] > half[i]) return false;
    } else {
      let t1 = (-half[i] - la[i]) / dir;
      let t2 = (half[i] - la[i]) / dir;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) return false;
    }
  }
  return tMax >= tMin;
}

function isStandingOn(p: Vec3, obj: PlacePlanObject): boolean {
  const [lx, ly, lz] = toLocalBox(p, obj);
  const hx = obj.size[0] / 2;
  const hy = obj.size[1] / 2;
  const hz = obj.size[2] / 2;
  return Math.abs(lx) <= hx && Math.abs(lz) <= hz && Math.abs(ly - hy) <= 0.03;
}

function isFeetInsideSolid(p: Vec3, obj: PlacePlanObject): boolean {
  if (!obj.solid) return false;
  if (isStandingOn(p, obj)) return false;
  const [lx, ly, lz] = toLocalBox(p, obj);
  const hx = obj.size[0] / 2;
  const hy = obj.size[1] / 2;
  const hz = obj.size[2] / 2;
  return Math.abs(lx) < hx && Math.abs(lz) < hz && ly > -hy - 0.03 && ly < hy - 0.03;
}

interface ValidMark {
  name: string;
  main: boolean;
  keys: Array<{ t: number; position: Vec3 }>;
  visible: [number, number];
  height: number;
}

export function checkPlan(input: PlacePlanInput | undefined, plan: unknown): PlacePlanProblem[] {
  const problems: PlacePlanProblem[] = [];
  const add: AddProblem = (shot, object, rule, message) => {
    problems.push({ shot, object, rule, message });
  };

  if (!isPlainObject(plan)) {
    add(null, null, 'format', 'plan.json must be an object');
    return problems;
  }

  checkUnknownKeys(plan, TOP_KEYS, { label: 'plan' }, add);

  for (const field of ['name', 'period', 'summary', 'light']) {
    const val = plan[field];
    if (typeof val !== 'string' || !val.trim()) {
      add(null, null, 'format', `plan.${field} must be a non-empty string`);
    }
  }

  // Area
  let areaValid = false;
  let areaMin: [number, number] = [0, 0];
  let areaMax: [number, number] = [0, 0];
  if (!isPlainObject(plan.area)) {
    add(null, null, 'format', 'plan.area must be an object');
  } else {
    checkUnknownKeys(plan.area, AREA_KEYS, { label: 'plan.area' }, add);
    if (!isVec(plan.area.min, 2) || !isVec(plan.area.max, 2)) {
      add(null, null, 'format', 'plan.area.min and max must be [x, z] finite numbers');
    } else if (plan.area.min[0] >= plan.area.max[0] || plan.area.min[1] >= plan.area.max[1]) {
      add(null, null, 'format', 'plan.area.min must be strictly less than plan.area.max');
    } else {
      areaValid = true;
      areaMin = [plan.area.min[0], plan.area.min[1]];
      areaMax = [plan.area.max[0], plan.area.max[1]];
    }
  }

  // Objects
  const validObjects: PlacePlanObject[] = [];
  const seenObjIds = new Set<string>();
  if (!Array.isArray(plan.objects)) {
    add(null, null, 'format', 'plan.objects must be an array');
  } else {
    if (plan.objects.length < 18 || plan.objects.length > 40) {
      add(null, null, 'format', `plan.objects has ${plan.objects.length} items (must be 18 to 40)`);
    }
    for (let i = 0; i < plan.objects.length; i += 1) {
      const obj = plan.objects[i];
      const label = `plan.objects[${i}]`;
      if (!isPlainObject(obj)) {
        add(null, null, 'format', `${label} must be an object`);
        continue;
      }
      const oid = typeof obj.id === 'string' ? obj.id : null;
      checkUnknownKeys(obj, OBJ_KEYS, { object: oid, label }, add);
      if (typeof obj.id !== 'string' || !ID_RE.test(obj.id)) {
        add(null, oid, 'format', `${label}.id "${obj.id}" must match ^[a-z][a-z0-9.-]{0,40}$`);
      } else if (seenObjIds.has(obj.id)) {
        add(null, obj.id, 'format', `Duplicate object id "${obj.id}"`);
      } else {
        seenObjIds.add(obj.id);
      }
      if (typeof obj.what !== 'string' || !obj.what.trim()) {
        add(null, oid, 'format', `${label}.what must be a non-empty string`);
      }
      if (typeof obj.part !== 'string' || !obj.part.trim()) {
        add(null, oid, 'format', `${label}.part must be a non-empty string`);
      }
      if (typeof obj.solid !== 'boolean') {
        add(null, oid, 'format', `${label}.solid must be a boolean`);
      }
      if (!isFiniteNum(obj.turn)) {
        add(null, oid, 'format', `${label}.turn must be a finite number`);
      }
      if (!isVec(obj.center, 3)) {
        add(null, oid, 'format', `${label}.center must be [x, y, z] finite numbers`);
      }
      if (!isVec(obj.size, 3) || obj.size.some((s) => s <= 0)) {
        add(null, oid, 'format', `${label}.size must be [w, h, d] > 0`);
      }
      if (areaValid && isVec(obj.center, 3)) {
        const [cx, , cz] = obj.center;
        if (
          cx < areaMin[0] - 20 || cx > areaMax[0] + 20 ||
          cz < areaMin[1] - 20 || cz > areaMax[1] + 20
        ) {
          add(null, oid, 'format', `Object "${oid}" center [${cx}, ${cz}] is outside area + 20 m margin`);
        }
      }
      if (
        oid && isVec(obj.center, 3) && isVec(obj.size, 3) &&
        obj.size.every((s) => s > 0) && isFiniteNum(obj.turn) && typeof obj.solid === 'boolean'
      ) {
        validObjects.push({
          id: oid,
          what: typeof obj.what === 'string' ? obj.what : '',
          part: typeof obj.part === 'string' ? obj.part : '',
          center: obj.center as Vec3,
          size: obj.size as Vec3,
          turn: obj.turn,
          solid: obj.solid,
        });
      }
    }
  }

  // Small
  if (!Array.isArray(plan.small) || plan.small.some((s) => typeof s !== 'string' || !s.trim())) {
    add(null, null, 'format', 'plan.small must be an array of non-empty strings');
  }

  // Performers
  const performerMap = new Map<string, number>();
  if (!Array.isArray(plan.performers)) {
    add(null, null, 'format', 'plan.performers must be an array');
  } else {
    for (let i = 0; i < plan.performers.length; i += 1) {
      const p = plan.performers[i];
      const label = `plan.performers[${i}]`;
      if (!isPlainObject(p)) {
        add(null, null, 'format', `${label} must be an object`);
        continue;
      }
      checkUnknownKeys(p, PERF_KEYS, { label }, add);
      if (typeof p.name !== 'string' || !p.name.trim()) {
        add(null, null, 'format', `${label}.name must be a non-empty string`);
      } else if (performerMap.has(p.name)) {
        add(null, p.name, 'format', `Duplicate performer "${p.name}"`);
      } else if (!isFiniteNum(p.height) || p.height <= 0) {
        add(null, p.name, 'format', `${label}.height must be > 0`);
      } else {
        performerMap.set(p.name, p.height);
      }
      if (p.body !== undefined && (typeof p.body !== 'string' || !VALID_BODIES.has(p.body))) {
        add(null, typeof p.name === 'string' ? p.name : null, 'format', `${label}.body must be "person" or "four_legs"`);
      }
    }
  }

  // Input shots lookup
  const inputShots: PlacePlanInputShot[] = [];
  const inputShotMap = new Map<string, PlacePlanInputShot>();
  const sceneShotLists: string[][] = [];
  for (const sc of input?.scenes ?? []) {
    const ids: string[] = [];
    for (const sh of sc.shots ?? []) {
      inputShots.push(sh);
      inputShotMap.set(sh.id, sh);
      ids.push(sh.id);
    }
    sceneShotLists.push(ids);
  }

  const aspect = parseAspectRatio(input?.aspectRatio);
  const planShotMap = new Map<string, { id: string; validMarks: ValidMark[]; mainMark: ValidMark | null }>();

  if (!Array.isArray(plan.shots)) {
    add(null, null, 'format', 'plan.shots must be an array');
    return problems;
  }

  const seenShotIds = new Set<string>();
  for (let i = 0; i < plan.shots.length; i += 1) {
    const shot = plan.shots[i];
    const label = `plan.shots[${i}]`;
    if (!isPlainObject(shot)) {
      add(null, null, 'format', `${label} must be an object`);
      continue;
    }
    const sid = typeof shot.id === 'string' ? shot.id : null;
    checkUnknownKeys(shot, SHOT_KEYS, { shot: sid, label }, add);
    if (!sid || !shot.id || typeof shot.id !== 'string' || !shot.id.trim()) {
      add(null, null, 'format', `${label}.id must be a non-empty string`);
      continue;
    }
    if (seenShotIds.has(sid)) {
      add(sid, null, 'format', `Duplicate shot "${sid}" in plan.shots`);
      continue;
    }
    seenShotIds.add(sid);
    if (!inputShotMap.has(sid)) {
      add(sid, null, 'format', `Unknown shot "${sid}" (not in input.json)`);
    }
    if (typeof shot.why !== 'string' || !shot.why.trim()) {
      add(sid, null, 'format', `Shot "${sid}": why must be a non-empty string`);
    }

    const inputShot = inputShotMap.get(sid);
    const maxDur = isFiniteNum(inputShot?.duration) ? inputShot.duration : null;

    // Validate camera keys
    let camValid = Array.isArray(shot.camera) && shot.camera.length > 0;
    const camKeys: CamKey[] = [];
    if (!camValid) {
      add(sid, null, 'format', `Shot "${sid}": camera must be a non-empty array`);
    } else {
      const rawCam = shot.camera as unknown[];
      for (let j = 0; j < rawCam.length; j += 1) {
        const k = rawCam[j];
        const kLabel = `${sid}.camera[${j}]`;
        if (!isPlainObject(k)) {
          add(sid, null, 'format', `${kLabel} must be an object`);
          camValid = false;
          continue;
        }
        checkUnknownKeys(k, CAM_KEY_KEYS, { shot: sid, label: kLabel }, add);
        if (!isFiniteNum(k.t) || !isVec(k.position, 3) || !isVec(k.target, 3) || !isFiniteNum(k.mm) || k.mm <= 0) {
          add(sid, null, 'format', `${kLabel} has invalid t, position, target or mm`);
          camValid = false;
        } else {
          camKeys.push({
            t: k.t,
            position: k.position as Vec3,
            target: k.target as Vec3,
            mm: k.mm,
          });
        }
      }
    }

    if (camValid) {
      // Rule 2: Time for camera
      if (camKeys[0].t !== 0) {
        add(sid, null, 'time', `${sid}: camera starts at ${camKeys[0].t} s (must start at 0)`);
        camValid = false;
      }
      for (let j = 1; j < camKeys.length; j += 1) {
        if (camKeys[j].t <= camKeys[j - 1].t) {
          add(sid, null, 'time', `${sid}: camera key ${j} at ${camKeys[j].t} s must be > ${camKeys[j - 1].t} s`);
          camValid = false;
        }
      }
      const lastCamT = camKeys[camKeys.length - 1].t;
      if (maxDur !== null && lastCamT > maxDur + 1e-9) {
        add(sid, null, 'time', `${sid}: last camera key at ${lastCamT} s exceeds duration ${maxDur} s`);
      }

      // Rule 3: Lens
      const expectedMm = parseLensMm(inputShot?.lens);
      if (expectedMm !== null) {
        for (let j = 0; j < camKeys.length; j += 1) {
          const mm = camKeys[j].mm;
          if (Math.abs(mm - expectedMm) > expectedMm * 0.1 + 1e-6) {
            add(sid, null, 'lens', `${sid}: camera key ${j} lens is ${mm} mm (must be within 10% of ${expectedMm} mm)`);
          }
        }
      }
    }

    // Validate marks
    const validMarks: ValidMark[] = [];
    let mainMark: ValidMark | null = null;
    if (!Array.isArray(shot.marks)) {
      add(sid, null, 'format', `Shot "${sid}": marks must be an array`);
    } else {
      let mainCount = 0;
      for (let j = 0; j < shot.marks.length; j += 1) {
        const m = shot.marks[j];
        const mLabel = `${sid}.marks[${j}]`;
        if (!isPlainObject(m)) {
          add(sid, null, 'format', `${mLabel} must be an object`);
          continue;
        }
        const mName = typeof m.name === 'string' ? m.name : null;
        checkUnknownKeys(m, MARK_KEYS, { shot: sid, object: mName, label: mLabel }, add);
        if (!mName || !performerMap.has(mName)) {
          add(sid, mName, 'format', `${sid}: unknown performer "${mName ?? ''}" in mark`);
        }
        if (m.main !== undefined && typeof m.main !== 'boolean') {
          add(sid, mName, 'format', `${mLabel}.main must be a boolean`);
        }
        if (m.main === true) mainCount += 1;

        let keysValid = Array.isArray(m.keys) && m.keys.length > 0;
        const markKeys: Array<{ t: number; position: Vec3 }> = [];
        if (!keysValid) {
          add(sid, mName, 'format', `${mLabel}.keys must be a non-empty array`);
        } else {
          const rawKeys = m.keys as unknown[];
          for (let kIdx = 0; kIdx < rawKeys.length; kIdx += 1) {
            const k = rawKeys[kIdx];
            const kLabel = `${mLabel}.keys[${kIdx}]`;
            if (!isPlainObject(k)) {
              add(sid, mName, 'format', `${kLabel} must be an object`);
              keysValid = false;
              continue;
            }
            checkUnknownKeys(k, MARK_KEY_KEYS, { shot: sid, object: mName, label: kLabel }, add);
            if (!isFiniteNum(k.t) || !isVec(k.position, 3)) {
              add(sid, mName, 'format', `${kLabel} must have finite t and [x, y, z] position`);
              keysValid = false;
            } else {
              if (k.stance !== undefined && (typeof k.stance !== 'string' || !VALID_STANCES.has(k.stance))) {
                add(sid, mName, 'format', `${kLabel}.stance must be stand, crouch, kneel, sit, or lie`);
              }
              if (areaValid) {
                const [px, , pz] = k.position;
                if (px < areaMin[0] || px > areaMax[0] || pz < areaMin[1] || pz > areaMax[1]) {
                  add(sid, mName, 'format', `${sid}: mark "${mName}" at [${px}, ${pz}] is outside area`);
                }
              }
              markKeys.push({ t: k.t, position: k.position as Vec3 });
            }
          }
        }

        if (keysValid) {
          if (markKeys[0].t !== 0) {
            add(sid, mName, 'time', `${sid}: mark "${mName}" starts at ${markKeys[0].t} s (must start at 0)`);
            keysValid = false;
          }
          for (let kIdx = 1; kIdx < markKeys.length; kIdx += 1) {
            if (markKeys[kIdx].t <= markKeys[kIdx - 1].t) {
              add(sid, mName, 'time', `${sid}: mark "${mName}" key ${kIdx} at ${markKeys[kIdx].t} s must be > ${markKeys[kIdx - 1].t} s`);
              keysValid = false;
            }
          }
          const lastMarkT = markKeys[markKeys.length - 1].t;
          if (maxDur !== null && lastMarkT > maxDur + 1e-9) {
            add(sid, mName, 'time', `${sid}: mark "${mName}" last key at ${lastMarkT} s exceeds duration ${maxDur} s`);
          }
        }

        let visible: [number, number] = [0, maxDur ?? (camValid ? camKeys[camKeys.length - 1].t : 0)];
        if (m.visible !== undefined) {
          if (!isVec(m.visible, 2) || m.visible[0] < 0 || m.visible[0] > m.visible[1] || (maxDur !== null && m.visible[1] > maxDur + 1e-9)) {
            add(sid, mName, 'format', `${mLabel}.visible must be [t0, t1] within [0, duration]`);
          } else {
            visible = [m.visible[0], m.visible[1]];
          }
        }

        // Rule 9: Marks on objects / not inside solid
        if (keysValid) {
          for (let kIdx = 0; kIdx < markKeys.length; kIdx += 1) {
            const pos = markKeys[kIdx].position;
            for (const obj of validObjects) {
              if (isFeetInsideSolid(pos, obj)) {
                add(sid, mName, 'marks', `${sid}: "${mName}" feet at [${pos.map((n) => n.toFixed(2)).join(', ')}] are inside solid "${obj.id}"`);
              }
            }
            if (pos[1] > 0.05) {
              const onAny = validObjects.some((obj) => isStandingOn(pos, obj));
              if (!onAny) {
                add(sid, mName, 'marks', `${sid}: "${mName}" at y=${pos[1].toFixed(2)} m (> 0.05 m) must stand on an object`);
              }
            }
          }
        }

        if (keysValid) {
          const last = markKeys[markKeys.length - 1].t;
          const walls = new Map<string, number>();
          for (let step = 1; step < 48; step += 1) {
            const t = (step / 48) * last;
            const pos = interpolateVec3Keys(markKeys, t);
            const wall = validObjects.find((obj) => isFeetInsideSolid(pos, obj));
            if (wall && !walls.has(wall.id)) walls.set(wall.id, t);
          }
          for (const [id, t] of walls) {
            add(sid, mName, 'marks', `${sid} at ${t.toFixed(2)} s: "${mName}" walks through solid "${id}"`);
          }
        }

        if (keysValid && mName && performerMap.has(mName)) {
          const entry: ValidMark = {
            name: mName,
            main: Boolean(m.main),
            keys: markKeys,
            visible,
            height: performerMap.get(mName)!,
          };
          validMarks.push(entry);
          if (entry.main && !mainMark) mainMark = entry;
        }
      }

      if (shot.marks.length > 0 && mainCount !== 1) {
        add(sid, null, 'format', `Shot "${sid}" must have exactly 1 main mark (got ${mainCount})`);
      }
      const named = shot.marks.length ? [] : [...performerMap.keys()].filter((n) => inputShot?.action?.includes(n));
      if (named.length) {
        add(sid, named[0], 'format', `${sid}: has no marks, but its action names ${named.join(' and ')}`);
      }
      if (mainMark && maxDur !== null && mainMark.visible[1] - mainMark.visible[0] < maxDur / 2) {
        add(sid, mainMark.name, 'in-frame', `${sid}: ${mainMark.name} is the main performer but visible for less than half of ${maxDur} s`);
      }
    }

    planShotMap.set(sid, { id: sid, validMarks, mainMark });

    if (!camValid) continue;

    const lastCamT = camKeys[camKeys.length - 1].t;
    const shotDuration = maxDur ?? lastCamT;

    // Rule 4: In frame (9 even times inside visible)
    for (const m of validMarks) {
      const [v0, v1] = m.visible;
      const limit = m.main ? 0.95 : 1.1;
      for (let step = 0; step < 9; step += 1) {
        const t = v0 + (step / 8) * (v1 - v0);
        const cam = sampleCamera(camKeys, t);
        const { forward, right, up } = cameraBasis(cam.position, cam.target);
        const foot = interpolateVec3Keys(m.keys, t);
        const mid: Vec3 = [foot[0], foot[1] + m.height * 0.5, foot[2]];
        const d = sub3(mid, cam.position);
        const zCam = dot3(d, forward);
        if (zCam <= 0) {
          add(sid, m.name, 'in-frame', `${sid} at ${t.toFixed(2)} s: ${m.name} is behind the camera (z=${zCam.toFixed(2)} m)`);
          continue;
        }
        const tanHalfX = 18 / cam.mm;
        const tanHalfY = 18 / (aspect * cam.mm);
        const xNdc = dot3(d, right) / (zCam * tanHalfX);
        const yNdc = dot3(d, up) / (zCam * tanHalfY);
        if (Math.abs(xNdc) > limit) {
          add(sid, m.name, 'in-frame', `${sid} at ${t.toFixed(2)} s: ${m.name} is at x ${xNdc.toFixed(2)} of the frame edge (must be within ${limit})`);
        }
        if (Math.abs(yNdc) > limit) {
          add(sid, m.name, 'in-frame', `${sid} at ${t.toFixed(2)} s: ${m.name} is at y ${yNdc.toFixed(2)} of the frame edge (must be within ${limit})`);
        }
      }
    }

    // Rule 5: Size at last camera key
    if (mainMark && inputShot?.shotType && SIZE_LIMITS[inputShot.shotType]) {
      const [minR, baseMaxR] = SIZE_LIMITS[inputShot.shotType];
      const maxR = mainMark.height < 0.5 && Number.isFinite(baseMaxR) ? baseMaxR * 4 : baseMaxR;
      const cam = sampleCamera(camKeys, lastCamT);
      const { forward } = cameraBasis(cam.position, cam.target);
      const foot = interpolateVec3Keys(mainMark.keys, lastCamT);
      const mid: Vec3 = [foot[0], foot[1] + mainMark.height * 0.5, foot[2]];
      const zCam = dot3(sub3(mid, cam.position), forward);
      if (zCam > 0) {
        const frameH = (zCam * 36) / (aspect * cam.mm);
        const r = frameH / mainMark.height;
        if (r < minR || r > maxR) {
          const rangeStr = Number.isFinite(maxR) ? `${minR} to ${maxR}` : `at least ${minR}`;
          add(sid, mainMark.name, 'size', `${sid}: ${inputShot.shotType} size ratio r=${r.toFixed(2)} (must be ${rangeStr})`);
        }
      }
    }

    // Rule 6: Direction
    if (mainMark && typeof inputShot?.travel === 'string') {
      const tr = inputShot.travel.trim().toLowerCase();
      const endT = mainMark.keys[mainMark.keys.length - 1].t;
      const delta = sub3(interpolateVec3Keys(mainMark.keys, endT), mainMark.keys[0].position);
      if (tr === 'l->r' || tr === 'l→r' || tr === 'r->l' || tr === 'r→l') {
        let sumRight: Vec3 = [0, 0, 0];
        for (let step = 0; step < 9; step += 1) {
          const t = (step / 8) * shotDuration;
          const cam = sampleCamera(camKeys, t);
          sumRight = add3(sumRight, cameraBasis(cam.position, cam.target).right);
        }
        const avgRight = norm3(sumRight);
        const proj = dot3(delta, avgRight);
        if (tr.startsWith('l') && proj < 0.3) {
          add(sid, mainMark.name, 'direction', `${sid}: ${mainMark.name} travel L->R projected ${proj.toFixed(2)} m on camera right (must be >= 0.3 m)`);
        } else if (tr.startsWith('r') && proj > -0.3) {
          add(sid, mainMark.name, 'direction', `${sid}: ${mainMark.name} travel R->L projected ${proj.toFixed(2)} m on camera right (must be <= -0.3 m)`);
        }
      } else if (tr === 'still') {
        const dist = len3(delta);
        if (dist >= 1) {
          add(sid, mainMark.name, 'direction', `${sid}: ${mainMark.name} travel is still, moved ${dist.toFixed(2)} m (must be < 1 m)`);
        }
      }
    }

    // Rule 7: Movement
    if (typeof inputShot?.movement === 'string') {
      const mv = parseRehearsalMove(inputShot.movement);
      const firstCam = camKeys[0];
      const lastCam = camKeys[camKeys.length - 1];
      let pathLen = 0;
      for (let j = 1; j < camKeys.length; j += 1) {
        pathLen += len3(sub3(camKeys[j].position, camKeys[j - 1].position));
      }
      if (inputShot.movement.trim().toLowerCase() === 'static' && pathLen >= 0.05) {
        add(sid, null, 'movement', `${sid}: Static camera moved ${pathLen.toFixed(2)} m (must be < 0.05 m)`);
      } else if (mv === 'pan_left' || mv === 'pan_right' || mv === 'tilt_up' || mv === 'tilt_down') {
        const start = norm3(sub3(firstCam.target, firstCam.position));
        const end = norm3(sub3(lastCam.target, lastCam.position));
        const turn = mv === 'pan_left' || mv === 'pan_right' ? cross3(start, end)[1] : end[1] - start[1];
        if (pathLen >= 0.05 || turn * (mv === 'pan_left' || mv === 'tilt_up' ? 1 : -1) <= 0) {
          add(sid, null, 'movement', `${sid}: ${inputShot.movement} must turn in the requested direction from a fixed position`);
        }
      } else if (mv === 'crane_up' || mv === 'crane_down') {
        const rise = lastCam.position[1] - firstCam.position[1];
        if (mv === 'crane_up' ? rise <= 0 : rise >= 0) {
          add(sid, null, 'movement', `${sid}: ${inputShot.movement} must change camera height in the requested direction`);
        }
      } else if (mv === 'push_in') {
        const dStart = len3(sub3(firstCam.position, firstCam.target));
        const dEnd = len3(sub3(lastCam.position, lastCam.target));
        if (dEnd > dStart * 0.9 + 1e-6) {
          add(sid, null, 'movement', `${sid}: Push-In ends at ${dEnd.toFixed(2)} m from target (started at ${dStart.toFixed(2)} m; must be <= ${(dStart * 0.9).toFixed(2)} m)`);
        }
      } else if ((mv === 'tracking' || mv === 'chase') && pathLen < 1) {
        add(sid, null, 'movement', `${sid}: ${inputShot.movement} camera traveled ${pathLen.toFixed(2)} m (must be >= 1 m)`);
      }
    }

    // Rule 8: Clear camera (25 even times)
    let blockedCount = 0;
    for (let step = 0; step < 25; step += 1) {
      const t = (step / 24) * shotDuration;
      const cam = sampleCamera(camKeys, t);
      if (cam.position[1] < 0.03) {
        add(sid, null, 'clear-camera', `${sid} at ${t.toFixed(2)} s: camera y=${cam.position[1].toFixed(2)} m (must be >= 0.03 m)`);
      }
      for (const obj of validObjects) {
        if (obj.solid && pointInTurnedBox(cam.position, obj, 0.1)) {
          add(sid, obj.id, 'clear-camera', `${sid} at ${t.toFixed(2)} s: camera is inside solid "${obj.id}" (+0.1 m margin)`);
        }
      }
      if (mainMark) {
        const foot = interpolateVec3Keys(mainMark.keys, t);
        const upper: Vec3 = [foot[0], foot[1] + mainMark.height * 0.75, foot[2]];
        if (validObjects.some((obj) => obj.solid && segmentIntersectsTurnedBox(cam.position, upper, obj))) {
          blockedCount += 1;
        }
      }
    }
    if (mainMark && blockedCount > 25 / 3) {
      add(sid, mainMark.name, 'clear-camera', `${sid}: line from camera to ${mainMark.name} is blocked in ${blockedCount}/25 samples (max 8)`);
    }
  }

  // Missing shots from input.json
  for (const sh of inputShots) {
    if (!seenShotIds.has(sh.id)) {
      add(sh.id, null, 'format', `Missing shot "${sh.id}" from input.json`);
    }
  }

  // Rule 10: Continuity between consecutive shots in the same scene
  for (const shotIds of sceneShotLists) {
    for (let i = 0; i + 1 < shotIds.length; i += 1) {
      const a = planShotMap.get(shotIds[i]);
      const b = planShotMap.get(shotIds[i + 1]);
      if (!a || !b) continue;
      for (const mA of a.validMarks) {
        const mB = b.validMarks.find((m) => m.name === mA.name);
        if (!mB) continue;
        const lastPos = mA.keys[mA.keys.length - 1].position;
        const firstPos = mB.keys[0].position;
        const dist = len3(sub3(firstPos, lastPos));
        if (dist >= 6) {
          add(b.id, mA.name, 'continuity', `${a.id} -> ${b.id}: ${mA.name} jumped ${dist.toFixed(2)} m between shots (must be < 6 m)`);
        }
      }
    }
  }

  return problems;
}
